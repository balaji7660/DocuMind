import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env.js';
import { ExternalServiceError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export type EmbeddingTaskType = 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY';

export interface EmbeddingProvider {
  embedText(text: string, taskType: EmbeddingTaskType): Promise<number[]>;
  embedBatch(texts: string[], taskType: EmbeddingTaskType): Promise<number[][]>;
}

function normalizeVector(values: number[]): number[] {
  let normSq = 0;
  for (const v of values) {
    normSq += v * v;
  }
  const norm = Math.sqrt(normSq);
  if (norm === 0 || !Number.isFinite(norm)) return values;
  return values.map((v) => v / norm);
}

function isRetryableError(error: unknown): boolean {
  const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  const status = (error as { status?: number })?.status;
  return (
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    message.includes('rate limit') ||
    message.includes('resource_exhausted') ||
    message.includes('timeout')
  );
}

function isInvalidApiKeyError(error: unknown): boolean {
  const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  const status = (error as { status?: number })?.status;
  return (
    status === 401 ||
    status === 403 ||
    message.includes('api_key_invalid') ||
    message.includes('api key not valid') ||
    message.includes('permission_denied')
  );
}

function isTimeoutError(error: unknown): boolean {
  const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return message.includes('timed out') || message.includes('timeout');
}

function isQuotaError(error: unknown): boolean {
  const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  const status = (error as { status?: number })?.status;
  return (
    status === 429 ||
    message.includes('quota') ||
    message.includes('resource_exhausted') ||
    message.includes('rate limit')
  );
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class GeminiEmbeddingService implements EmbeddingProvider {
  private client: GoogleGenAI | null = null;
  private readonly model: string;
  private readonly dimensions: number;
  private readonly timeoutMs: number;
  // Short-lived bounded cache for repeated RETRIEVAL_QUERY strings to avoid duplicate API calls
  private readonly queryCache = new Map<string, { vector: number[]; expiresAt: number }>();
  private readonly queryCacheTtlMs = 60_000;
  private readonly queryCacheMaxEntries = 100;

  constructor(options?: {
    apiKey?: string;
    model?: string;
    dimensions?: number;
    timeoutMs?: number;
  }) {
    const apiKey = options?.apiKey ?? env.GEMINI_API_KEY;
    this.model = options?.model ?? env.GEMINI_EMBEDDING_MODEL;
    this.dimensions = options?.dimensions ?? env.EMBEDDING_DIMENSIONS;
    this.timeoutMs = options?.timeoutMs ?? env.GEMINI_REQUEST_TIMEOUT_MS;

    if (apiKey && apiKey !== 'your_gemini_api_key') {
      this.client = new GoogleGenAI({ apiKey });
    }
  }

  private getClient(): GoogleGenAI {
    if (!this.client) {
      throw new ExternalServiceError(
        'Google Gemini API key is not configured. Please set GEMINI_API_KEY in your environment variables.',
        503,
        'GEMINI_NOT_CONFIGURED'
      );
    }
    return this.client;
  }

  async embedText(text: string, taskType: EmbeddingTaskType): Promise<number[]> {
    const normalized = text.trim();
    if (taskType === 'RETRIEVAL_QUERY') {
      const cached = this.queryCache.get(normalized);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.vector;
      }
      if (cached) this.queryCache.delete(normalized);
    }

    const [vector] = await this.embedBatch([normalized], taskType);

    if (taskType === 'RETRIEVAL_QUERY') {
      if (this.queryCache.size >= this.queryCacheMaxEntries) {
        const oldestKey = this.queryCache.keys().next().value;
        if (oldestKey !== undefined) this.queryCache.delete(oldestKey);
      }
      this.queryCache.set(normalized, {
        vector,
        expiresAt: Date.now() + this.queryCacheTtlMs,
      });
    }

    return vector;
  }

  async embedBatch(texts: string[], taskType: EmbeddingTaskType): Promise<number[][]> {
    if (texts.length === 0) return [];

    // Deduplicate identical text entries to avoid redundant Gemini API calls
    const uniqueTexts: string[] = [];
    const indexByText = new Map<string, number>();
    const mapping: number[] = [];

    for (const raw of texts) {
      const normalized = raw.trim();
      let idx = indexByText.get(normalized);
      if (idx === undefined) {
        idx = uniqueTexts.length;
        indexByText.set(normalized, idx);
        uniqueTexts.push(normalized);
      }
      mapping.push(idx);
    }

    const client = this.getClient();
    const BATCH_SIZE = 20;
    const uniqueVectors: number[][] = [];

    for (let i = 0; i < uniqueTexts.length; i += BATCH_SIZE) {
      const batch = uniqueTexts.slice(i, i + BATCH_SIZE);
      const vectors = await this.embedSingleBatch(client, batch, taskType);
      uniqueVectors.push(...vectors);
    }

    return mapping.map((idx) => uniqueVectors[idx]);
  }

  private async embedSingleBatch(
    client: GoogleGenAI,
    batch: string[],
    taskType: EmbeddingTaskType
  ): Promise<number[][]> {
    const maxRetries = 3;
    let lastError: unknown;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const response = await withTimeout(
          client.models.embedContent({
            model: this.model,
            contents: batch,
            config: {
              taskType,
              outputDimensionality: this.dimensions,
            },
          }),
          this.timeoutMs,
          'Gemini embedding generation'
        );

        const embeddings = response.embeddings;
        if (!embeddings || embeddings.length !== batch.length) {
          throw new ExternalServiceError(
            'Gemini returned an incomplete set of embeddings.',
            502,
            'GEMINI_EMBEDDING_INCOMPLETE'
          );
        }

        return embeddings.map((e) => {
          const values = e.values;
          if (!values || values.length !== this.dimensions) {
            throw new ExternalServiceError(
              `Unexpected embedding vector dimension: expected ${this.dimensions}, received ${values?.length ?? 0}.`,
              502,
              'GEMINI_EMBEDDING_DIMENSION_MISMATCH'
            );
          }
          for (const v of values) {
            if (!Number.isFinite(v)) {
              throw new ExternalServiceError(
                'Gemini returned an embedding containing non-finite numeric values.',
                502,
                'GEMINI_EMBEDDING_INVALID'
              );
            }
          }
          return normalizeVector(values);
        });
      } catch (error) {
        lastError = error;
        if (error instanceof ExternalServiceError) {
          throw error;
        }

        if (attempt < maxRetries && isRetryableError(error)) {
          const backoffMs = Math.min(1000 * 2 ** (attempt - 1) + Math.random() * 250, 8000);
          logger.warn('Retrying Gemini embedding generation after transient error', {
            attempt,
            batchSize: batch.length,
            backoffMs: Math.round(backoffMs),
          });
          await sleep(backoffMs);
          continue;
        }

        break;
      }
    }

    logger.error('Gemini embedding generation failed', {
      model: this.model,
      error: lastError instanceof Error ? lastError.message : String(lastError),
    });

    if (isInvalidApiKeyError(lastError)) {
      throw new ExternalServiceError(
        'Google Gemini API key is invalid or unauthorized. Please verify GEMINI_API_KEY in your .env file.',
        502,
        'GEMINI_INVALID_API_KEY'
      );
    }

    if (isQuotaError(lastError)) {
      throw new ExternalServiceError(
        'Gemini API embedding quota or rate limit exceeded. Please wait briefly or verify your API key quota.',
        429,
        'GEMINI_QUOTA_EXCEEDED'
      );
    }

    if (isTimeoutError(lastError)) {
      throw new ExternalServiceError(
        'Embedding generation timed out while contacting Google Gemini. Please try again.',
        504,
        'GEMINI_TIMEOUT'
      );
    }

    throw new ExternalServiceError(
      'Failed to generate document embeddings using Gemini API.',
      502,
      'GEMINI_EMBEDDING_FAILED'
    );
  }
}
