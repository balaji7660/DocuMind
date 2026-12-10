import { env } from '../config/env.js';
import type { ExtractedPdfPage } from './pdf.service.js';

export interface TextChunk {
  pageNumber: number;
  chunkIndex: number;
  content: string;
  tokenCount: number;
}

export interface ChunkingOptions {
  targetTokens?: number;
  overlapTokens?: number;
}

/**
 * Estimates token count using a practical English/technical text heuristic:
 * ~1.3 tokens per word (and ~4 chars per token floor for long unbroken strings).
 */
export function estimateTokenCount(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const words = trimmed.split(/\s+/).filter(Boolean).length;
  const charEstimate = Math.ceil(trimmed.length / 4);
  return Math.max(Math.ceil(words * 1.3), charEstimate);
}

/**
 * Splits a block into smaller units (paragraphs -> lines -> sentences -> words)
 * so every unit fits comfortably under maxTokens.
 */
function splitIntoUnits(text: string, maxTokens: number): string[] {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const units: string[] = [];

  for (const para of paragraphs) {
    if (estimateTokenCount(para) <= maxTokens) {
      units.push(para);
      continue;
    }

    // Try line breaks first (preserves table rows cleanly)
    const lines = para
      .split(/\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    for (const line of lines) {
      if (estimateTokenCount(line) <= maxTokens) {
        units.push(line);
        continue;
      }

      // Split long prose line by sentence boundaries
      const sentences = line
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter(Boolean);

      for (const sentence of sentences) {
        if (estimateTokenCount(sentence) <= maxTokens) {
          units.push(sentence);
          continue;
        }

        // Fallback: slice by words
        const words = sentence.split(/\s+/).filter(Boolean);
        let current = '';
        for (const word of words) {
          const candidate = current ? `${current} ${word}` : word;
          if (current && estimateTokenCount(candidate) > maxTokens) {
            units.push(current);
            current = word;
          } else {
            current = candidate;
          }
        }
        if (current) {
          units.push(current);
        }
      }
    }
  }

  return units;
}

/**
 * Extracts trailing words approximating overlapTokens from the end of a chunk.
 */
function extractOverlapSuffix(text: string, overlapTokens: number): string {
  if (overlapTokens <= 0) return '';
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';

  const approxWords = Math.max(1, Math.floor(overlapTokens / 1.3));
  if (words.length <= approxWords) {
    return words.join(' ');
  }
  return words.slice(words.length - approxWords).join(' ');
}

/**
 * Chunks extracted PDF pages while strictly preserving exact page numbers
 * for accurate source citations.
 *
 * Defaults: ~800 tokens per chunk with ~120 tokens overlap (configurable via env).
 */
export function chunkPdfPages(
  pages: ExtractedPdfPage[],
  options: ChunkingOptions = {}
): TextChunk[] {
  const targetTokens = Math.max(50, options.targetTokens ?? env.CHUNK_TARGET_TOKENS);
  const overlapTokens = Math.max(
    0,
    Math.min(Math.floor(targetTokens * 0.5), options.overlapTokens ?? env.CHUNK_OVERLAP_TOKENS)
  );

  const chunks: TextChunk[] = [];
  let globalChunkIndex = 0;

  for (const page of pages) {
    const cleanedPageText = page.text.trim();
    if (!cleanedPageText) continue;

    const units = splitIntoUnits(cleanedPageText, targetTokens);
    let currentBuffer = '';

    for (const unit of units) {
      const candidate = currentBuffer ? `${currentBuffer}\n\n${unit}` : unit;

      if (currentBuffer && estimateTokenCount(candidate) > targetTokens) {
        chunks.push({
          pageNumber: page.pageNumber,
          chunkIndex: globalChunkIndex++,
          content: currentBuffer.trim(),
          tokenCount: estimateTokenCount(currentBuffer),
        });

        const overlap = extractOverlapSuffix(currentBuffer, overlapTokens);
        const nextWithOverlap = overlap ? `${overlap}\n\n${unit}` : unit;

        if (estimateTokenCount(nextWithOverlap) <= targetTokens) {
          currentBuffer = nextWithOverlap;
        } else {
          currentBuffer = unit;
        }
      } else {
        currentBuffer = candidate;
      }
    }

    if (currentBuffer.trim().length > 0) {
      chunks.push({
        pageNumber: page.pageNumber,
        chunkIndex: globalChunkIndex++,
        content: currentBuffer.trim(),
        tokenCount: estimateTokenCount(currentBuffer),
      });
    }
  }

  return chunks;
}
