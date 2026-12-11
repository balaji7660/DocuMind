'use client';

import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  FileText,
  GitBranch,
  Layers,
  Loader2,
  MessageSquare,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { DeleteConfirmModal } from '@/components/documents/DeleteConfirmModal';
import { PdfPreviewModal, type PdfPreviewTarget } from '@/components/documents/PdfPreviewModal';
import { VersionUploadModal } from '@/components/documents/VersionUploadModal';
import { AppShell } from '@/components/layout/AppShell';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { api, ApiError } from '@/lib/api';
import { formatBytes, formatDateTime } from '@/lib/format';
import type { DocumentItem } from '@/types';

export default function DocumentDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const docId = params?.id;

  const [doc, setDoc] = useState<DocumentItem | null>(null);
  const [versions, setVersions] = useState<DocumentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showVersionModal, setShowVersionModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [previewTarget, setPreviewTarget] = useState<PdfPreviewTarget | null>(null);

  const loadDocument = useCallback(async () => {
    if (!docId) return;
    try {
      const res = await api.documents.getById(docId);
      setDoc(res.document);
      setVersions(res.versions);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load document details.');
    } finally {
      setLoading(false);
    }
  }, [docId]);

  useEffect(() => {
    void loadDocument();
  }, [loadDocument]);

  useEffect(() => {
    const hasPending = versions.some(
      (v) => v.status === 'UPLOADED' || v.status === 'PROCESSING'
    );
    if (!hasPending) return;
    const timer = setInterval(() => void loadDocument(), 2500);
    return () => clearInterval(timer);
  }, [versions, loadDocument]);

  const handleRetry = async (targetId: string) => {
    try {
      await api.documents.retry(targetId);
      void loadDocument();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Retry failed.');
    }
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <Link
          href="/documents"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to My Documents
        </Link>

        {loading ? (
          <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-600">
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
            Loading document details...
          </div>
        ) : error || !doc ? (
          <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <p className="font-semibold">Document unavailable</p>
              <p className="mt-1">{error || 'This document does not exist or access was denied.'}</p>
            </div>
          </div>
        ) : (
          <>
            {/* Header Card */}
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                <div className="flex items-start gap-3.5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                    <FileText className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h1 className="text-xl font-bold text-slate-900">{doc.filename}</h1>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                        v{doc.version}
                      </span>
                      <StatusBadge status={doc.status} />
                      {doc.isActive && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Active in RAG
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 text-xs text-slate-500">
                      Uploaded {formatDateTime(doc.createdAt)} &middot; {formatBytes(doc.fileSize)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewTarget({
                        documentId: doc.id,
                        filename: doc.filename,
                        version: doc.version,
                        initialPage: 1,
                      })
                    }
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <BookOpen className="h-4 w-4 text-indigo-600" />
                    Preview PDF
                  </button>
                  {doc.status === 'COMPLETED' && (
                    <Link
                      href={`/chat?doc=${doc.id}`}
                      className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                    >
                      <MessageSquare className="h-4 w-4" />
                      Chat With Document
                    </Link>
                  )}
                  {doc.status === 'FAILED' && (
                    <button
                      type="button"
                      onClick={() => handleRetry(doc.id)}
                      className="inline-flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-sm font-medium text-amber-800 hover:bg-amber-100"
                    >
                      <RefreshCw className="h-4 w-4" />
                      Retry Processing
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowVersionModal(true)}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <GitBranch className="h-4 w-4" />
                    Replace Document (v{doc.version + 1})
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDeleteModal(true)}
                    className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-white px-3.5 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-4 w-4" />
                    Delete
                  </button>
                </div>
              </div>

              {doc.errorMessage && (
                <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
                  <strong>Processing error:</strong> {doc.errorMessage}
                </div>
              )}

              <div className="mt-6 grid gap-4 border-t border-slate-100 pt-5 sm:grid-cols-4">
                <div>
                  <p className="text-xs font-medium text-slate-500">Pages Extracted</p>
                  <p className="mt-1 text-lg font-semibold text-slate-900">
                    {doc.pageCount ?? '—'}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-500">Indexed Chunks</p>
                  <p className="mt-1 text-lg font-semibold text-slate-900">{doc.chunkCount}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-500">Total Versions</p>
                  <p className="mt-1 text-lg font-semibold text-slate-900">{versions.length}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-500">File Size</p>
                  <p className="mt-1 text-lg font-semibold text-slate-900">
                    {formatBytes(doc.fileSize)}
                  </p>
                </div>
              </div>
            </div>

            {/* Version History */}
            <div className="rounded-2xl border border-slate-200 bg-white shadow-xs">
              <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-indigo-600" />
                  <h2 className="text-base font-semibold text-slate-900">Version History</h2>
                </div>
                <span className="text-xs text-slate-500">
                  Only the active completed version is queried by RAG
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {versions.map((ver) => (
                  <div
                    key={ver.id}
                    className="flex flex-wrap items-center justify-between gap-4 px-6 py-4"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-800">
                          v{ver.version}
                        </span>
                        <span className="text-sm font-medium text-slate-900">{ver.filename}</span>
                        <StatusBadge status={ver.status} />
                        {ver.isActive && (
                          <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {formatDateTime(ver.createdAt)} &middot; {formatBytes(ver.fileSize)}
                        {ver.pageCount ? ` · ${ver.pageCount} pages` : ''}
                        {ver.chunkCount ? ` · ${ver.chunkCount} chunks` : ''}
                      </p>
                      {ver.errorMessage && (
                        <p className="mt-1 text-xs text-rose-600">{ver.errorMessage}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {ver.status === 'FAILED' && (
                        <button
                          type="button"
                          onClick={() => handleRetry(ver.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Retry
                        </button>
                      )}
                      {ver.id !== doc.id && (
                        <Link
                          href={`/documents/${ver.id}`}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Inspect
                        </Link>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </div>

      <VersionUploadModal
        document={showVersionModal ? doc : null}
        onClose={() => setShowVersionModal(false)}
        onSuccess={(newDoc) => {
          router.push(`/documents/${newDoc.id}`);
          void loadDocument();
        }}
      />

      <DeleteConfirmModal
        document={showDeleteModal ? doc : null}
        onClose={() => setShowDeleteModal(false)}
        onDeleted={() => router.push('/documents')}
      />

      <PdfPreviewModal target={previewTarget} onClose={() => setPreviewTarget(null)} />
    </AppShell>
  );
}
