'use client';

import {
  AlertCircle,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileText,
  Loader2,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';

export interface PdfPreviewTarget {
  documentId: string;
  filename: string;
  version?: number;
  initialPage?: number;
  highlightedExcerpt?: string;
}

interface PdfPreviewModalProps {
  target: PdfPreviewTarget | null;
  onClose: () => void;
}

interface HighlightBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

type PdfDocProxy = {
  numPages: number;
  getPage: (pageNumber: number) => Promise<{
    getViewport: (params: { scale: number }) => {
      width: number;
      height: number;
      transform: number[];
    };
    render: (params: {
      canvasContext: CanvasRenderingContext2D;
      viewport: { width: number; height: number; transform: number[] };
    }) => { promise: Promise<void>; cancel: () => void };
    getTextContent: () => Promise<{
      items: Array<{
        str?: string;
        transform?: number[];
        width?: number;
        height?: number;
      }>;
    }>;
  }>;
  destroy: () => Promise<void>;
};

function tokenizeForMatch(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4);
}

export function PdfPreviewModal({ target, onClose }: PdfPreviewModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDocRef = useRef<PdfDocProxy | null>(null);

  const [loadingPdf, setLoadingPdf] = useState(false);
  const [renderingPage, setRenderingPage] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [zoom, setZoom] = useState(1.1);
  const [canvasDims, setCanvasDims] = useState({ width: 0, height: 0 });
  const [highlights, setHighlights] = useState<HighlightBox[]>([]);

  // Load PDF binary securely when target changes
  useEffect(() => {
    if (!target) return;

    let cancelled = false;
    setLoadingPdf(true);
    setError(null);
    setNumPages(0);
    setHighlights([]);
    const startPage = Math.max(1, target.initialPage ?? 1);
    setPageNumber(startPage);
    setPageInput(String(startPage));
    setZoom(1.1);

    async function loadDocument() {
      try {
        const buffer = await api.documents.fetchFileBuffer(target!.documentId);
        if (cancelled) return;

        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

        const loadingTask = pdfjs.getDocument({
          data: new Uint8Array(buffer),
          isEvalSupported: false,
        });

        const doc = (await loadingTask.promise) as unknown as PdfDocProxy;
        if (cancelled) {
          await doc.destroy().catch(() => undefined);
          return;
        }

        if (pdfDocRef.current) {
          await pdfDocRef.current.destroy().catch(() => undefined);
        }

        pdfDocRef.current = doc;
        setNumPages(doc.numPages);
        const clamped = Math.min(Math.max(1, target!.initialPage ?? 1), doc.numPages);
        setPageNumber(clamped);
        setPageInput(String(clamped));
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : 'Unable to render this PDF preview. You may not have access or the file may be corrupted.'
          );
        }
      } finally {
        if (!cancelled) {
          setLoadingPdf(false);
        }
      }
    }

    void loadDocument();

    return () => {
      cancelled = true;
      if (pdfDocRef.current) {
        void pdfDocRef.current.destroy().catch(() => undefined);
        pdfDocRef.current = null;
      }
    };
  }, [target]);

  // Render active page + compute citation highlight overlays
  useEffect(() => {
    const doc = pdfDocRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas || loadingPdf || numPages === 0) return;

    let cancelled = false;
    let renderTask: { promise: Promise<void>; cancel: () => void } | null = null;

    async function renderPage() {
      setRenderingPage(true);
      setHighlights([]);
      try {
        const page = await doc!.getPage(pageNumber);
        if (cancelled) return;

        const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
        const viewport = page.getViewport({ scale: zoom });
        const hiDpiViewport = page.getViewport({ scale: zoom * dpr });

        canvas!.width = Math.floor(hiDpiViewport.width);
        canvas!.height = Math.floor(hiDpiViewport.height);
        canvas!.style.width = `${Math.floor(viewport.width)}px`;
        canvas!.style.height = `${Math.floor(viewport.height)}px`;
        setCanvasDims({
          width: Math.floor(viewport.width),
          height: Math.floor(viewport.height),
        });

        const ctx = canvas!.getContext('2d');
        if (!ctx) return;

        renderTask = page.render({ canvasContext: ctx, viewport: hiDpiViewport });
        await renderTask.promise;
        if (cancelled) return;

        // If on the cited page with an excerpt, locate matching text runs to highlight
        if (
          target?.highlightedExcerpt &&
          (!target.initialPage || target.initialPage === pageNumber)
        ) {
          const excerptWords = new Set(tokenizeForMatch(target.highlightedExcerpt));
          if (excerptWords.size > 0) {
            const textContent = await page.getTextContent();
            if (cancelled) return;

            const boxes: HighlightBox[] = [];
            const [a, b, c, d, e, f] = viewport.transform;

            for (const item of textContent.items) {
              if (!item.str || !item.transform) continue;
              const itemWords = tokenizeForMatch(item.str);
              const overlap = itemWords.filter((w) => excerptWords.has(w)).length;
              if (overlap === 0) continue;
              if (itemWords.length >= 2 && overlap < Math.ceil(itemWords.length * 0.4)) continue;

              const tx = item.transform[4] ?? 0;
              const ty = item.transform[5] ?? 0;
              const fontHeight = Math.hypot(item.transform[2] ?? 0, item.transform[3] ?? 12) || 12;

              // Transform PDF user-space point to viewport CSS pixels
              const vx = a * tx + c * ty + e;
              const vy = b * tx + d * ty + f;
              const boxHeight = Math.max(fontHeight * zoom * 1.15, 12);
              const boxWidth = Math.max((item.width ?? item.str.length * 6) * zoom, 18);

              boxes.push({
                left: Math.max(0, vx - 2),
                top: Math.max(0, vy - boxHeight * 0.85),
                width: Math.min(viewport.width - Math.max(0, vx - 2), boxWidth + 4),
                height: boxHeight,
              });
            }

            setHighlights(boxes.slice(0, 60));
          }
        }
      } catch (err) {
        if (!cancelled && (err as { name?: string })?.name !== 'RenderingCancelledException') {
          setError('Failed to render this PDF page.');
        }
      } finally {
        if (!cancelled) {
          setRenderingPage(false);
        }
      }
    }

    void renderPage();

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pageNumber, zoom, loadingPdf, numPages, target]);

  const goToPage = useCallback(
    (next: number) => {
      if (numPages <= 0) return;
      const clamped = Math.min(Math.max(1, next), numPages);
      setPageNumber(clamped);
      setPageInput(String(clamped));
    },
    [numPages]
  );

  // Keyboard shortcuts: Escape, ArrowLeft, ArrowRight
  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && document.activeElement?.tagName !== 'INPUT') {
        goToPage(pageNumber - 1);
      } else if (e.key === 'ArrowRight' && document.activeElement?.tagName !== 'INPUT') {
        goToPage(pageNumber + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [target, onClose, goToPage, pageNumber]);

  if (!target) return null;

  const isOnCitedPage = Boolean(
    target.highlightedExcerpt && (!target.initialPage || target.initialPage === pageNumber)
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-2 backdrop-blur-[2px] sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-preview-title"
      onClick={onClose}
    >
      <div
        className="flex h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
              <FileText className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="pdf-preview-title"
                className="truncate text-sm font-semibold text-slate-900"
              >
                {target.filename}
              </h2>
              <p className="text-[11px] text-slate-500">
                {target.version ? `Version ${target.version} · ` : ''}
                {numPages > 0 ? `Page ${pageNumber} of ${numPages}` : 'Loading PDF...'}
              </p>
            </div>
          </div>

          {/* Page & Zoom Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Page Navigation */}
            <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
              <button
                type="button"
                disabled={pageNumber <= 1 || loadingPdf}
                onClick={() => goToPage(pageNumber - 1)}
                className="rounded-lg p-1.5 text-slate-700 transition-colors hover:bg-white disabled:opacity-40"
                aria-label="Previous page"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const parsed = Number.parseInt(pageInput, 10);
                  if (!Number.isNaN(parsed)) goToPage(parsed);
                }}
                className="flex items-center gap-1 px-1 text-xs font-medium text-slate-700"
              >
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="Page number"
                  value={pageInput}
                  onChange={(e) => setPageInput(e.target.value)}
                  onBlur={() => {
                    const parsed = Number.parseInt(pageInput, 10);
                    if (!Number.isNaN(parsed)) goToPage(parsed);
                    else setPageInput(String(pageNumber));
                  }}
                  className="w-10 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-center text-xs text-slate-900"
                />
                <span className="text-slate-400">/ {numPages || '—'}</span>
              </form>

              <button
                type="button"
                disabled={pageNumber >= numPages || loadingPdf}
                onClick={() => goToPage(pageNumber + 1)}
                className="rounded-lg p-1.5 text-slate-700 transition-colors hover:bg-white disabled:opacity-40"
                aria-label="Next page"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* Zoom Controls */}
            <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
              <button
                type="button"
                disabled={zoom <= 0.6 || loadingPdf}
                onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.15) * 100) / 100))}
                className="rounded-lg p-1.5 text-slate-700 transition-colors hover:bg-white disabled:opacity-40"
                aria-label="Zoom out"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <span className="min-w-[44px] text-center text-xs font-medium text-slate-700">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                disabled={zoom >= 2.2 || loadingPdf}
                onClick={() => setZoom((z) => Math.min(2.2, Math.round((z + 0.15) * 100) / 100))}
                className="rounded-lg p-1.5 text-slate-700 transition-colors hover:bg-white disabled:opacity-40"
                aria-label="Zoom in"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={loadingPdf}
                onClick={() => setZoom(1.1)}
                className="rounded-lg p-1.5 text-slate-600 transition-colors hover:bg-white"
                aria-label="Reset zoom"
                title="Reset zoom"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>

            {target.initialPage && pageNumber !== target.initialPage && (
              <button
                type="button"
                onClick={() => goToPage(target.initialPage!)}
                className="rounded-xl bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
              >
                Jump to Cited Page {target.initialPage}
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
              aria-label="Close PDF preview"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Cited Excerpt Callout Banner */}
        {target.highlightedExcerpt && (
          <div className="border-b border-amber-200/80 bg-amber-50/80 px-4 py-2.5">
            <div className="flex items-start gap-2.5">
              <BookOpen
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1 text-xs">
                <span className="font-semibold text-amber-950">
                  Cited Passage{target.initialPage ? ` (Page ${target.initialPage})` : ''}:
                </span>{' '}
                <span className="text-amber-900">&ldquo;{target.highlightedExcerpt}&rdquo;</span>
                {isOnCitedPage && highlights.length > 0 && (
                  <span className="ml-2 inline-flex rounded bg-amber-200/80 px-1.5 py-0.5 text-[10px] font-semibold text-amber-950">
                    Highlighted below
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Canvas Viewport */}
        <div className="relative flex-1 overflow-auto bg-slate-100/90 p-4 sm:p-6">
          {loadingPdf ? (
            <div
              className="flex h-full flex-col items-center justify-center gap-3 text-sm text-slate-600"
              role="status"
              aria-live="polite"
            >
              <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
              <span>Loading authorized PDF preview...</span>
            </div>
          ) : error ? (
            <div className="mx-auto mt-12 max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm">
              <AlertCircle className="mx-auto h-8 w-8 text-rose-600" />
              <h3 className="mt-3 text-sm font-semibold text-slate-900">
                Preview Unavailable
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{error}</p>
            </div>
          ) : (
            <div className="mx-auto flex justify-center">
              <div
                className="relative inline-block overflow-hidden rounded-lg bg-white shadow-lg ring-1 ring-slate-900/10"
                style={{
                  width: canvasDims.width || undefined,
                  height: canvasDims.height || undefined,
                }}
              >
                <canvas ref={canvasRef} className="block" />

                {/* Highlight Overlay Boxes on Cited Page */}
                {highlights.length > 0 && (
                  <div className="pointer-events-none absolute inset-0" aria-hidden="true">
                    {highlights.map((box, idx) => (
                      <div
                        key={idx}
                        className="absolute rounded-xs bg-amber-300/45 ring-1 ring-amber-400/50"
                        style={{
                          left: `${box.left}px`,
                          top: `${box.top}px`,
                          width: `${box.width}px`,
                          height: `${box.height}px`,
                        }}
                      />
                    ))}
                  </div>
                )}

                {renderingPage && (
                  <div className="absolute inset-0 flex items-center justify-center bg-white/60">
                    <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
