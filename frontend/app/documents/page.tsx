'use client';

import { ChevronDown, ChevronUp, Upload } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { DeleteConfirmModal } from '@/components/documents/DeleteConfirmModal';
import { DocumentTable } from '@/components/documents/DocumentTable';
import { PdfPreviewModal, type PdfPreviewTarget } from '@/components/documents/PdfPreviewModal';
import { UploadDropzone } from '@/components/documents/UploadDropzone';
import { VersionUploadModal } from '@/components/documents/VersionUploadModal';
import { AppShell } from '@/components/layout/AppShell';
import { api, ApiError } from '@/lib/api';
import type { DocumentItem, DocumentStatus } from '@/types';

export default function DocumentsPage() {
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showUploader, setShowUploader] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<DocumentStatus | ''>('');
  const [sortBy, setSortBy] = useState<'createdAt' | 'filename' | 'fileSize' | 'version'>('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });

  const [versionTarget, setVersionTarget] = useState<DocumentItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DocumentItem | null>(null);
  const [previewTarget, setPreviewTarget] = useState<PdfPreviewTarget | null>(null);

  const fetchDocuments = useCallback(async () => {
    try {
      const res = await api.documents.list({
        search: search.trim() || undefined,
        status: statusFilter,
        sortBy,
        sortOrder,
        page,
        limit: 10,
      });
      setDocuments(res.documents);
      setPagination(res.pagination);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load documents.');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, sortBy, sortOrder, page]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, sortBy, sortOrder]);

  useEffect(() => {
    const t = setTimeout(() => void fetchDocuments(), 180);
    return () => clearTimeout(t);
  }, [fetchDocuments]);

  useEffect(() => {
    const hasPending = documents.some(
      (d) => d.status === 'UPLOADED' || d.status === 'PROCESSING'
    );
    if (!hasPending) return;
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void fetchDocuments();
    }, 3000);
    return () => clearInterval(timer);
  }, [documents, fetchDocuments]);

  const handleRetry = async (doc: DocumentItem) => {
    try {
      await api.documents.retry(doc.id);
      void fetchDocuments();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to retry processing.');
    }
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">My Documents</h1>
            <p className="mt-1 text-sm text-slate-600">
              Upload PDFs, preview pages, track vector indexing, and manage document versions.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowUploader((prev) => !prev)}
            aria-expanded={showUploader}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-2xs transition-colors hover:bg-blue-700"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            {showUploader ? 'Hide Uploader' : 'Upload PDF'}
            {showUploader ? (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {showUploader && (
          <div className="rounded-2xl border border-blue-200/80 bg-blue-50/30 p-5">
            <UploadDropzone onUploaded={() => void fetchDocuments()} />
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
          >
            {error}
          </div>
        )}

        <DocumentTable
          documents={documents}
          loading={loading}
          search={search}
          onSearchChange={setSearch}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          sortBy={sortBy}
          onSortByChange={setSortBy}
          sortOrder={sortOrder}
          onToggleSortOrder={() => setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
          onUploadVersion={(doc) => setVersionTarget(doc)}
          onDelete={(doc) => setDeleteTarget(doc)}
          onRetry={handleRetry}
          onPreview={(doc) =>
            setPreviewTarget({
              documentId: doc.id,
              filename: doc.filename,
              version: doc.version,
              initialPage: 1,
            })
          }
          pagination={pagination}
          onPageChange={setPage}
        />
      </div>

      <VersionUploadModal
        document={versionTarget}
        onClose={() => setVersionTarget(null)}
        onSuccess={() => void fetchDocuments()}
      />

      <DeleteConfirmModal
        document={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={() => void fetchDocuments()}
      />

      <PdfPreviewModal target={previewTarget} onClose={() => setPreviewTarget(null)} />
    </AppShell>
  );
}
