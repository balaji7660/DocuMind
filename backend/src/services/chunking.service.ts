import { env } from '../config/env.js';

export interface ChunkablePage {
  pageNumber: number;
  text: string;
}

export interface TextChunk {
  pageNumber: number;
  chunkIndex: number;
  content: string;
  tokenCount: number;
  sectionHeading?: string;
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

function isTableBlock(block: string): boolean {
  const lines = block.split('\n').filter((l) => l.trim().length > 0);
  if (lines.length < 2) return false;
  const pipeLines = lines.filter((l) => l.includes(' | ')).length;
  return pipeLines >= Math.ceil(lines.length * 0.6);
}

/**
 * Splits a large table block into sub-tables that preserve the table's header row
 * so column-to-value relationships remain intact across chunks.
 */
function splitTableBlock(block: string, maxTokens: number): string[] {
  const rows = block
    .split('\n')
    .map((r) => r.trim())
    .filter(Boolean);

  if (rows.length <= 1) return rows;

  const headerRow = rows[0];
  const headerTokens = estimateTokenCount(headerRow);
  const subTables: string[] = [];
  let current = headerRow;

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const candidate = `${current}\n${row}`;
    if (current !== headerRow && estimateTokenCount(candidate) > maxTokens) {
      subTables.push(current);
      current = headerTokens + estimateTokenCount(row) <= maxTokens ? `${headerRow}\n${row}` : row;
    } else {
      current = candidate;
    }
  }

  if (current) subTables.push(current);
  return subTables;
}

function splitIntoSentences(text: string): string[] {
  // Split at sentence-ending punctuation followed by whitespace while avoiding common abbreviations
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Splits a page into semantic units (paragraphs -> tables -> lines -> sentences -> words)
 * avoiding mid-sentence splits wherever possible.
 */
function splitIntoSemanticUnits(text: string, maxTokens: number): string[] {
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

    if (isTableBlock(para)) {
      units.push(...splitTableBlock(para, maxTokens));
      continue;
    }

    const lines = para
      .split(/\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    for (const line of lines) {
      if (estimateTokenCount(line) <= maxTokens) {
        units.push(line);
        continue;
      }

      const sentences = splitIntoSentences(line);
      for (const sentence of sentences) {
        if (estimateTokenCount(sentence) <= maxTokens) {
          units.push(sentence);
          continue;
        }

        // Only split mid-sentence when a single sentence exceeds the entire chunk budget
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
        if (current) units.push(current);
      }
    }
  }

  return units;
}

/**
 * Extracts trailing complete sentences approximating overlapTokens so continuation chunks
 * start cleanly at sentence boundaries whenever possible.
 */
function extractSentenceAwareOverlap(text: string, overlapTokens: number): string {
  if (overlapTokens <= 0) return '';
  const trimmed = text.trim();
  if (!trimmed) return '';

  const sentences = splitIntoSentences(trimmed.replace(/\n+/g, ' '));
  if (sentences.length > 1) {
    const selected: string[] = [];
    let tokens = 0;
    for (let i = sentences.length - 1; i >= 0; i--) {
      const s = sentences[i];
      const sTokens = estimateTokenCount(s);
      if (selected.length > 0 && tokens + sTokens > overlapTokens * 1.15) {
        break;
      }
      if (selected.length === 0 && sTokens > overlapTokens * 1.3) {
        // Single trailing sentence is longer than overlap budget; fall back to word tail
        break;
      }
      selected.unshift(s);
      tokens += sTokens;
      if (tokens >= overlapTokens) break;
    }

    if (selected.length > 0) {
      return selected.join(' ');
    }
  }

  // Fallback word-based tail
  const words = trimmed.split(/\s+/).filter(Boolean);
  const approxWords = Math.max(1, Math.floor(overlapTokens / 1.3));
  return words.length <= approxWords
    ? words.join(' ')
    : words.slice(words.length - approxWords).join(' ');
}

function extractLastHeading(text: string): string | undefined {
  const matches = Array.from(text.matchAll(/^##\s+(.+)$/gm));
  if (matches.length === 0) return undefined;
  return matches[matches.length - 1][1]?.trim();
}

/**
 * Semantic-aware PDF page chunker:
 * - Strictly preserves exact page numbers (never merges text across pages)
 * - Avoids mid-sentence splits and uses sentence-boundary overlap
 * - Preserves Markdown headings & repeats section headings on continuation chunks
 * - Preserves table header rows if a large table spans multiple chunks
 */
export function chunkPdfPages(
  pages: ChunkablePage[],
  options: ChunkingOptions = {}
): TextChunk[] {
  const targetTokens = Math.max(50, options.targetTokens ?? env.CHUNK_TARGET_TOKENS);
  const overlapTokens = Math.max(
    0,
    Math.min(Math.floor(targetTokens * 0.5), options.overlapTokens ?? env.CHUNK_OVERLAP_TOKENS)
  );

  const chunks: TextChunk[] = [];
  let globalChunkIndex = 0;
  let activeHeading: string | undefined;

  for (const page of pages) {
    const cleanedPageText = page.text.trim();
    if (!cleanedPageText) continue;

    const units = splitIntoSemanticUnits(cleanedPageText, targetTokens);
    let currentBuffer = '';
    let chunkHeading = activeHeading;

    for (const unit of units) {
      const unitHeading = extractLastHeading(unit);
      if (unitHeading) {
        activeHeading = unitHeading;
        if (!currentBuffer) chunkHeading = activeHeading;
      }

      const candidate = currentBuffer ? `${currentBuffer}\n\n${unit}` : unit;

      if (currentBuffer && estimateTokenCount(candidate) > targetTokens) {
        chunks.push({
          pageNumber: page.pageNumber,
          chunkIndex: globalChunkIndex++,
          content: currentBuffer.trim(),
          tokenCount: estimateTokenCount(currentBuffer),
          ...(chunkHeading ? { sectionHeading: chunkHeading } : {}),
        });

        const overlap = extractSentenceAwareOverlap(currentBuffer, overlapTokens);
        const headingPrefix =
          activeHeading && !unit.startsWith(`## ${activeHeading}`) && !overlap.includes(activeHeading)
            ? `[Section: ${activeHeading}]\n`
            : '';

        const nextWithOverlap = overlap
          ? `${headingPrefix}${overlap}\n\n${unit}`
          : `${headingPrefix}${unit}`;

        if (estimateTokenCount(nextWithOverlap) <= targetTokens) {
          currentBuffer = nextWithOverlap;
        } else if (estimateTokenCount(`${headingPrefix}${unit}`) <= targetTokens) {
          currentBuffer = `${headingPrefix}${unit}`;
        } else {
          currentBuffer = unit;
        }
        chunkHeading = activeHeading;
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
        ...(chunkHeading ? { sectionHeading: chunkHeading } : {}),
      });
    }
  }

  return chunks;
}
