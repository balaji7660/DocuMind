import { BadRequestError } from '../utils/errors.js';
import { assertPdfMagicBytes } from '../utils/storage.js';

export interface ExtractedPdfPage {
  pageNumber: number;
  text: string;
}

export interface PdfExtractionResult {
  pageCount: number;
  pages: ExtractedPdfPage[];
  totalCharacters: number;
}

interface PositionedTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  hasEOL?: boolean;
}

/**
 * Groups PDF text items into horizontal lines by Y-coordinate and preserves
 * tabular spacing (using " | " separators when wide column gaps are detected).
 */
function reconstructPageText(items: PositionedTextItem[]): string {
  if (items.length === 0) return '';

  const rows: Array<{ y: number; items: PositionedTextItem[] }> = [];
  const Y_TOLERANCE = 3.5;

  for (const item of items) {
    if (!item.str) continue;
    let targetRow = rows.find((r) => Math.abs(r.y - item.y) <= Y_TOLERANCE);
    if (!targetRow) {
      targetRow = { y: item.y, items: [] };
      rows.push(targetRow);
    }
    targetRow.items.push(item);
  }

  // PDF coordinates have Y increasing bottom-to-top, so sort descending for reading order
  rows.sort((a, b) => b.y - a.y);

  const lines: string[] = [];
  let prevY: number | null = null;

  for (const row of rows) {
    // Insert a blank line on large vertical gaps (new paragraph/section)
    if (prevY !== null && prevY - row.y > 22) {
      lines.push('');
    }
    prevY = row.y;

    row.items.sort((a, b) => a.x - b.x);

    let line = '';
    let prevEndX: number | null = null;

    for (const item of row.items) {
      const text = item.str;
      if (prevEndX !== null) {
        const gap = item.x - prevEndX;
        if (gap > 24) {
          // Significant horizontal column gap — preserve tabular structure cleanly
          line += ' | ';
        } else if (gap > 2 && !line.endsWith(' ') && !text.startsWith(' ')) {
          line += ' ';
        }
      }
      line += text;
      prevEndX = item.x + Math.max(item.width, 0);
    }

    const cleanedLine = line.replace(/[ \t]+/g, ' ').trim();
    if (cleanedLine.length > 0) {
      lines.push(cleanedLine);
    }
  }

  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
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
      let totalCharacters = 0;

      for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
        const page = await doc.getPage(pageNumber);
        const textContent = await page.getTextContent();

        const positioned: PositionedTextItem[] = [];
        for (const rawItem of textContent.items) {
          if ('str' in rawItem && typeof rawItem.str === 'string') {
            const transform = rawItem.transform as number[] | undefined;
            const x = Array.isArray(transform) ? Number(transform[4] ?? 0) : 0;
            const y = Array.isArray(transform) ? Number(transform[5] ?? 0) : 0;
            positioned.push({
              str: rawItem.str,
              x,
              y,
              width: typeof rawItem.width === 'number' ? rawItem.width : 0,
              hasEOL: rawItem.hasEOL,
            });
          }
        }

        const pageText = reconstructPageText(positioned);
        totalCharacters += pageText.length;
        pages.push({ pageNumber, text: pageText });
      }

      if (totalCharacters === 0) {
        throw new BadRequestError(
          'No extractable text was found in this PDF. Note: Scanned/image-only PDFs are not supported because OCR is not enabled.',
          'EMPTY_PDF_TEXT'
        );
      }

      return {
        pageCount,
        pages,
        totalCharacters,
      };
    } finally {
      await doc.destroy().catch(() => undefined);
    }
  }
}
