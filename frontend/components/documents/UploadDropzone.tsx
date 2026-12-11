'use client';

import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileText,
  GitBranch,
  Loader2,
  MessageSquare,
  RefreshCw,
  UploadCloud,
  X,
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
  pendingFile?: File;
  conflictTarget?: DocumentItem;
  replacedFromVersion?: number;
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

  const executeUpload = useCallback(
    async (
      localId: string,
      file: File,
      replaceTarget?: DocumentItem
    ) => {
      setUploads((prev) =>
        prev.map((item) =>
          item.localId === localId
            ? {
                ...item,
                uploading: true,
                uploadProgress: 0,
                pendingFile: undefined,
                conflictTarget: undefined,
                replacedFromVersion: replaceTarget?.version,
                error: undefined,
              }
            : item
        )
      );

      try {
        const onProgress = (pct: number) => {
          setUploads((prev) =>
            prev.map((item) =>
              item.localId === localId ? { ...item, uploadProgress: pct } : item
            )
          );
        };

        const { document } = replaceTarget
          ? await api.documents.replace(replaceTarget.id, file, onProgress)
          : await api.documents.upload(file, onProgress);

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
            item.localId === localId ? { ...item, uploading: false, error: msg } : item
          )
        );
      }
    },
    [onUploaded]
  );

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

        // Detect whether an active/existing logical document with the same filename already exists
        let existingDocument: DocumentItem | null = null;
        try {
          const check = await api.documents.checkFilename(file.name);
          if (check.exists && check.existingDocument) {
            existingDocument = check.existingDocument;
          }
        } catch {
          // Proceed normally if preflight check is unavailable
        }

        if (existingDocument) {
          setUploads((prev) => [
            {
              localId,
              filename: file.name,
              fileSize: file.size,
              uploadProgress: 0,
              uploading: false,
              pendingFile: file,
              conflictTarget: existingDocument,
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

        await executeUpload(localId, file);
      }
    },
    [executeUpload]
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

  const dismissPending = (localId: string) => {
    setUploads((prev) => prev.filter((item) => item.localId !== localId));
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
          Supports text-based PDFs up to {MAX_MB} MB. Uploading a file with an existing name lets
          you atomically replace the old version so outdated answers never appear.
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
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-medium text-slate-900">{item.filename}</p>
                      {item.document && (
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                          v{item.document.version}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      {formatBytes(item.fileSize)}
                      {item.document?.pageCount ? ` · ${item.document.pageCount} pages` : ''}
                      {item.document?.chunkCount ? ` · ${item.document.chunkCount} chunks` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {item.conflictTarget && item.pendingFile ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Existing v{item.conflictTarget.version} found
                    </span>
                  ) : item.uploading ? (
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

              {item.conflictTarget && item.pendingFile && (
                <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                  <p className="text-xs font-medium text-amber-950">
                    &ldquo;{item.conflictTarget.filename}&rdquo; already exists in your library
                    (currently v{item.conflictTarget.version}). Replace it so all future AI answers
                    use only the new version?
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void executeUpload(item.localId, item.pendingFile!, item.conflictTarget)
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-blue-700"
                    >
                      <GitBranch className="h-3.5 w-3.5" />
                      Replace Document (v{item.conflictTarget.version + 1})
                    </button>
                    <button
                      type="button"
                      onClick={() => void executeUpload(item.localId, item.pendingFile!)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Keep Both (Upload Separate Copy)
                    </button>
                    <button
                      type="button"
                      onClick={() => dismissPending(item.localId)}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-800"
                    >
                      <X className="h-3.5 w-3.5" />
                      Cancel
                    </button>
                  </div>
                </div>
              )}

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
                  {item.replacedFromVersion
                    ? `Version v${item.document.version} is now active — previous v${item.replacedFromVersion} chunks and embeddings were removed from RAG.`
                    : 'Indexed and ready for grounded AI Q&A.'}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
