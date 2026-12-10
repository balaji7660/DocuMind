import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env.js';
import { ExternalServiceError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export interface GenerateAnswerParams {
  systemInstruction: string;
  userPrompt: string;
  conversationHistory?: Array<{ role: 'user' | 'model'; text: string }>;
}

export interface TextGenerationProvider {
  generateGroundedAnswer(params: GenerateAnswerParams): Promise<string>;
}

function isRetryableGeminiError(error: unknown): boolean {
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
    message.includes('temporarily unavailable') ||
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

function isQuotaExceededError(error: unknown): boolean {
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

export class GeminiService implements TextGenerationProvider {
  private client: GoogleGenAI | null = null;
  private readonly model: string;
  private readonly timeoutMs: number;

  constructor(options?: { apiKey?: string; model?: string; timeoutMs?: number }) {
    const apiKey = options?.apiKey ?? env.GEMINI_API_KEY;
    this.model = options?.model ?? env.GEMINI_CHAT_MODEL;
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

  async generateGroundedAnswer(params: GenerateAnswerParams): Promise<string> {
    const client = this.getClient();
    const maxRetries = 3;

    const contents = [
      ...(params.conversationHistory ?? []).map((msg) => ({
        role: msg.role,
        parts: [{ text: msg.text }],
      })),
      {
        role: 'user' as const,
        parts: [{ text: params.userPrompt }],
      },
    ];

    let lastError: unknown;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const response = await withTimeout(
          client.models.generateContent({
            model: this.model,
            contents,
            config: {
              systemInstruction: params.systemInstruction,
              temperature: 0.15,
              topP: 0.9,
              maxOutputTokens: 2048,
            },
          }),
          this.timeoutMs,
          'Gemini text generation'
        );

        const text = response.text?.trim();
        if (!text) {
          throw new ExternalServiceError(
            'Gemini returned an empty response. Please try rephrasing your question.',
            502,
            'GEMINI_EMPTY_RESPONSE'
          );
        }

        return text;
      } catch (error) {
        lastError = error;
        if (error instanceof ExternalServiceError) {
          throw error;
        }

        if (attempt < maxRetries && isRetryableGeminiError(error)) {
          const backoffMs = Math.min(1000 * 2 ** (attempt - 1) + Math.random() * 250, 8000);
          logger.warn('Retrying Gemini text generation after transient error', {
            attempt,
            backoffMs: Math.round(backoffMs),
            error: error instanceof Error ? error.message : String(error),
          });
          await sleep(backoffMs);
          continue;
        }

        break;
      }
    }

    logger.error('Gemini text generation failed', {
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

    if (isQuotaExceededError(lastError)) {
      throw new ExternalServiceError(
        'Gemini API free-tier rate limit or quota has been exceeded. Please wait briefly or check your Google AI Studio quota.',
        429,
        'GEMINI_QUOTA_EXCEEDED'
      );
    }

    if (isTimeoutError(lastError)) {
      throw new ExternalServiceError(
        'The AI service timed out while generating an answer. Please try again.',
        504,
        'GEMINI_TIMEOUT'
      );
    }

    throw new ExternalServiceError(
      'Unable to generate an answer from the AI service right now. Please try again shortly.',
      502,
      'GEMINI_GENERATION_FAILED'
    );
  }
}
