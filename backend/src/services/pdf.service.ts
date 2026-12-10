import { BadRequestError } from '../utils/errors.js';
import { assertPdfMagicBytes } from '../utils/storage.js';

export interface ExtractedPdfPage {
  pageNumber: number;
  text: string;
  isEmpty: boolean;
  hasTable: boolean;
  headings: string[];
}

export interface PdfExtractionResult {
  pageCount: number;
  extractedPageCount: number;
  emptyPages: number[];
  pages: ExtractedPdfPage[];
  totalCharacters: number;
}

interface PositionedTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  hasEOL?: boolean;
}

interface ReconstructedPage {
  text: string;
  hasTable: boolean;
  headings: string[];
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 11;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function looksLikeSectionHeading(text: string, fontSize: number, medianFontSize: number): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 110 || trimmed.includes(' | ')) return false;
  // Avoid treating standalone page numbers or sentences ending in punctuation as headings
  if (/^\d+$/.test(trimmed)) return false;
  if (/[.!?;,]$/.test(trimmed)) return false;

  const isSignificantlyLarger = medianFontSize > 0 && fontSize >= medianFontSize * 1.22;
  const isNumberedHeading = /^(section\s+\d+|article\s+\d+|\d+(\.\d+)*\.?\s+[A-Z])/i.test(trimmed);
  const isAllCapsHeading =
    trimmed.length >= 4 &&
    trimmed.length <= 70 &&
    /[A-Z]/.test(trimmed) &&
    trimmed === trimmed.toUpperCase() &&
    !/^\$?\d[\d,.\s%-]*$/.test(trimmed);

  return isSignificantlyLarger || (isNumberedHeading && trimmed.length <= 80) || isAllCapsHeading;
}

/**
 * Reconstructs page text from positioned PDF text runs while:
 * - Grouping horizontal rows by Y-coordinate tolerance
 * - Preserving headings (using font-size and structural cues)
 * - Preserving paragraphs on vertical spacing gaps
 * - Preserving table column relationships with " | " separators
 */
function reconstructPage(items: PositionedTextItem[]): ReconstructedPage {
  if (items.length === 0) {
    return { text: '', hasTable: false, headings: [] };
  }

  const fontSizes = items.filter((i) => i.str.trim().length > 0 && i.fontSize > 0).map((i) => i.fontSize);
  const medianFontSize = computeMedian(fontSizes);

  const rows: Array<{ y: number; items: PositionedTextItem[] }> = [];
  const Y_TOLERANCE = 3.5;

  for (const item of items) {
    // Ignore whitespace-only spacer runs emitted by pdfjs-dist so column X-gaps remain accurate
    if (!item.str || item.str.trim().length === 0) continue;
    let targetRow = rows.find((r) => Math.abs(r.y - item.y) <= Y_TOLERANCE);
    if (!targetRow) {
      targetRow = { y: item.y, items: [] };
      rows.push(targetRow);
    }
    targetRow.items.push(item);
  }

  // PDF coordinates have Y increasing bottom-to-top; sort descending for reading order
  rows.sort((a, b) => b.y - a.y);

  const outputLines: string[] = [];
  const headings: string[] = [];
  let prevY: number | null = null;
  let prevWasTableRow = false;
  let tableRowCount = 0;

  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x);

    let line = '';
    let prevEndX: number | null = null;
    let columnGaps = 0;
    let maxRowFontSize = 0;

    for (const item of row.items) {
      const text = item.str;
      if (item.fontSize > maxRowFontSize) maxRowFontSize = item.fontSize;

      if (prevEndX !== null) {
        const gap = item.x - prevEndX;
        if (gap > 22) {
          // Significant horizontal column separation -> preserve tabular cell boundary
          line += ' | ';
          columnGaps++;
        } else if (gap > 2 && !line.endsWith(' ') && !text.startsWith(' ')) {
          line += ' ';
        }
      }
      line += text;
      prevEndX = item.x + Math.max(item.width, 0);
    }

    const cleanedLine = line.replace(/[ \t]+/g, ' ').replace(/\s*\|\s*/g, ' | ').trim();
    if (!cleanedLine) continue;

    const isTableRow = columnGaps > 0 || cleanedLine.includes(' | ');
    if (isTableRow) tableRowCount++;

    // Paragraph boundary on larger vertical gap (unless staying within a tightly spaced table)
    const verticalGap = prevY !== null ? prevY - row.y : 0;
    const paragraphBreakThreshold = Math.max(20, medianFontSize * 1.8);
    if (
      prevY !== null &&
      ((verticalGap > paragraphBreakThreshold && !(prevWasTableRow && isTableRow)) ||
        (prevWasTableRow && !isTableRow) ||
        (!prevWasTableRow && isTableRow))
    ) {
      outputLines.push('');
    }
    prevY = row.y;
    prevWasTableRow = isTableRow;

    if (!isTableRow && looksLikeSectionHeading(cleanedLine, maxRowFontSize, medianFontSize)) {
      headings.push(cleanedLine);
      if (outputLines.length > 0 && outputLines[outputLines.length - 1] !== '') {
        outputLines.push('');
      }
      outputLines.push(`## ${cleanedLine}`);
    } else {
      outputLines.push(cleanedLine);
    }
  }

  const text = outputLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return {
    text,
    hasTable: tableRowCount >= 2,
    headings,
  };
}

export interface PdfExtractor {
  extract(buffer: Buffer): Promise<PdfExtractionResult>;
}

export class PdfJsExtractor implements PdfExtractor {
  async extract(buffer: Buffer): Promise<PdfExtractionResult> {
    assertPdfMagicBytes(buffer);

    let pdfjs: typeof import('pdfjs-dist/legacy/build/pdf.mjs');
    try {
      pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    } catch (err) {
      throw new Error(
        `Failed to load PDF parser runtime: ${err instanceof Error ? err.message : String(err)}`
      );
    }

    let doc: Awaited<ReturnType<typeof pdfjs.getDocument>['promise']>;
    try {
      const loadingTask = pdfjs.getDocument({
        data: new Uint8Array(buffer),
        useSystemFonts: true,
        isEvalSupported: false,
        disableFontFace: true,
        verbosity: 0,
      });
      doc = await loadingTask.promise;
    } catch {
      throw new BadRequestError(
        'The uploaded PDF appears to be corrupted, encrypted, or unreadable.',
        'CORRUPTED_PDF'
      );
    }

    try {
      const pageCount = doc.numPages;
      if (pageCount === 0) {
        throw new BadRequestError('The uploaded PDF contains no pages.', 'EMPTY_PDF');
      }

      const pages: ExtractedPdfPage[] = [];
      const emptyPages: number[] = [];
      let totalCharacters = 0;

      for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
        const page = await doc.getPage(pageNumber);
        try {
          const textContent = await page.getTextContent();

          const positioned: PositionedTextItem[] = [];
          for (const rawItem of textContent.items) {
            if ('str' in rawItem && typeof rawItem.str === 'string') {
              const transform = rawItem.transform as number[] | undefined;
              const x = Array.isArray(transform) ? Number(transform[4] ?? 0) : 0;
              const y = Array.isArray(transform) ? Number(transform[5] ?? 0) : 0;
              const fontSize = Array.isArray(transform)
                ? Math.hypot(Number(transform[0] ?? 0), Number(transform[1] ?? 0)) ||
                  Math.hypot(Number(transform[2] ?? 0), Number(transform[3] ?? 0))
                : 11;

              positioned.push({
                str: rawItem.str,
                x,
                y,
                width: typeof rawItem.width === 'number' ? rawItem.width : 0,
                fontSize,
                hasEOL: rawItem.hasEOL,
              });
            }
          }

          const reconstructed = reconstructPage(positioned);
          const isEmpty = reconstructed.text.length === 0;
          if (isEmpty) {
            emptyPages.push(pageNumber);
          }

          totalCharacters += reconstructed.text.length;
          pages.push({
            pageNumber,
            text: reconstructed.text,
            isEmpty,
            hasTable: reconstructed.hasTable,
            headings: reconstructed.headings,
          });
        } finally {
          // Release PDF.js internal page buffers immediately for large-document memory efficiency
          page.cleanup();
        }
      }

      if (totalCharacters === 0) {
        throw new BadRequestError(
          'No extractable text was found in this PDF. Note: Scanned/image-only PDFs are not supported because OCR is not enabled.',
          'EMPTY_PDF_TEXT'
        );
      }

      return {
        pageCount,
        extractedPageCount: pageCount - emptyPages.length,
        emptyPages,
        pages,
        totalCharacters,
      };
    } finally {
      await doc.destroy().catch(() => undefined);
    }
  }
}
