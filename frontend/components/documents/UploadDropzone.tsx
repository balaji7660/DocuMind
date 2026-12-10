'use client';

import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Loader2,
  MessageSquare,
  RefreshCw,
  UploadCloud,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { api, ApiError } from '@/lib/api';
import { formatBytes } from '@/lib/format';
import type { DocumentItem } from '@/types';

const MAX_MB = 20;

interface TrackedUpload {
  localId: string;
  filename: string;
  fileSize: number;
  uploadProgress: number;
  uploading: boolean;
  document?: DocumentItem;
  error?: string;
}

interface UploadDropzoneProps {
  onUploaded?: (doc: DocumentItem) => void;
}

export function UploadDropzone({ onUploaded }: UploadDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploads, setUploads] = useState<TrackedUpload[]>([]);

  const handleFiles = useCallback(
    async (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) return;

      for (const file of Array.from(fileList)) {
        const localId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

        if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
          setUploads((prev) => [
            {
              localId,
              filename: file.name,
              fileSize: file.size,
              uploadProgress: 0,
              uploading: false,
              error: 'Only PDF files (.pdf) are supported.',
            },
            ...prev,
          ]);
          continue;
        }

        if (file.size > MAX_MB * 1024 * 1024) {
          setUploads((prev) => [
            {
              localId,
              filename: file.name,
              fileSize: file.size,
              uploadProgress: 0,
              uploading: false,
              error: `File exceeds the ${MAX_MB} MB size limit.`,
            },
            ...prev,
          ]);
          continue;
        }

        setUploads((prev) => [
          {
            localId,
            filename: file.name,
            fileSize: file.size,
            uploadProgress: 0,
            uploading: true,
          },
          ...prev,
        ]);

        try {
          const { document } = await api.documents.upload(file, (pct) => {
            setUploads((prev) =>
              prev.map((item) =>
                item.localId === localId ? { ...item, uploadProgress: pct } : item
              )
            );
          });

          setUploads((prev) =>
            prev.map((item) =>
              item.localId === localId
                ? { ...item, uploading: false, uploadProgress: 100, document }
                : item
            )
          );
          onUploaded?.(document);
        } catch (err) {
          const msg = err instanceof ApiError ? err.message : 'Upload failed. Please try again.';
          setUploads((prev) =>
            prev.map((item) =>
              item.localId === localId
                ? { ...item, uploading: false, error: msg }
                : item
            )
          );
        }
      }
    },
    [onUploaded]
  );

  // Poll processing status for any tracked uploads in UPLOADED or PROCESSING state
  useEffect(() => {
    const activeIds = uploads
      .filter(
        (u) =>
          u.document &&
          (u.document.status === 'UPLOADED' || u.document.status === 'PROCESSING')
      )
      .map((u) => u.document!.id);

    if (activeIds.length === 0) return;

    const timer = setInterval(async () => {
      for (const docId of activeIds) {
        try {
          const { document } = await api.documents.getById(docId);
          setUploads((prev) =>
            prev.map((item) =>
              item.document?.id === docId ? { ...item, document } : item
            )
          );
          if (document.status === 'COMPLETED' || document.status === 'FAILED') {
            onUploaded?.(document);
          }
        } catch {
          // Ignore transient poll errors
        }
      }
    }, 2000);

    return () => clearInterval(timer);
  }, [uploads, onUploaded]);

  const handleRetry = async (docId: string) => {
    try {
      const { document } = await api.documents.retry(docId);
      setUploads((prev) =>
        prev.map((item) =>
          item.document?.id === docId ? { ...item, document, error: undefined } : item
        )
      );
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Retry failed.';
      setUploads((prev) =>
        prev.map((item) =>
          item.document?.id === docId ? { ...item, error: msg } : item
        )
      );
    }
  };

  return (
    <div className="space-y-6">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void handleFiles(e.dataTransfer.files);
        }}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-colors ${
          dragging
            ? 'border-blue-500 bg-blue-50/70'
            : 'border-slate-300 bg-white hover:border-blue-400 hover:bg-slate-50/70'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,application/pdf"
          multiple
          className="hidden"
          onChange={(e) => {
            void handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
          <UploadCloud className="h-6 w-6" />
        </div>
        <h3 className="mt-4 text-base font-semibold text-slate-900">
          Drop PDF files here, or click to browse
        </h3>
        <p className="mt-1.5 max-w-md text-sm text-slate-500">
          Supports text-based PDFs up to {MAX_MB} MB. Files are validated, stored privately,
          extracted page-by-page, chunked, and embedded with Gemini.
        </p>
        <span className="mt-4 inline-flex rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white">
          Select PDF Files
        </span>
      </div>

      {uploads.length > 0 && (
        <div className="space-y-3">
          <h4 className="text-sm font-semibold text-slate-900">Upload &amp; Processing Queue</h4>
          {uploads.map((item) => (
            <div
              key={item.localId}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                    <FileText className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">{item.filename}</p>
                    <p className="text-xs text-slate-500">
                      {formatBytes(item.fileSize)}
                      {item.document?.pageCount ? ` · ${item.document.pageCount} pages` : ''}
                      {item.document?.chunkCount ? ` · ${item.document.chunkCount} chunks` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {item.uploading ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Uploading {item.uploadProgress}%
                    </span>
                  ) : item.document ? (
                    <StatusBadge status={item.document.status} />
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-600">
                      <AlertCircle className="h-3.5 w-3.5" />
                      Rejected
                    </span>
                  )}

                  {item.document?.status === 'FAILED' && (
                    <button
                      type="button"
                      onClick={() => handleRetry(item.document!.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Retry
                    </button>
                  )}

                  {item.document?.status === 'COMPLETED' && (
                    <Link
                      href={`/chat?doc=${item.document.id}`}
                      className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      Chat
                    </Link>
                  )}
                </div>
              </div>

              {item.uploading && (
                <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-blue-600 transition-all"
                    style={{ width: `${item.uploadProgress}%` }}
                  />
                </div>
              )}

              {(item.error || item.document?.errorMessage) && (
                <p className="mt-2.5 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {item.error || item.document?.errorMessage}
                </p>
              )}

              {item.document?.status === 'COMPLETED' && (
                <p className="mt-2.5 flex items-center gap-1.5 text-xs text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Indexed and ready for grounded AI Q&amp;A.
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
