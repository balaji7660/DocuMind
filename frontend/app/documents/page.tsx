'use client';

import { Upload } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { DeleteConfirmModal } from '@/components/documents/DeleteConfirmModal';
import { DocumentTable } from '@/components/documents/DocumentTable';
import { VersionUploadModal } from '@/components/documents/VersionUploadModal';
import { AppShell } from '@/components/layout/AppShell';
import { api, ApiError } from '@/lib/api';
import type { DocumentItem, DocumentStatus } from '@/types';

export default function DocumentsPage() {
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<DocumentStatus | ''>('');
  const [sortBy, setSortBy] = useState<'createdAt' | 'filename' | 'fileSize' | 'version'>('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

  const [versionTarget, setVersionTarget] = useState<DocumentItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DocumentItem | null>(null);

  const fetchDocuments = useCallback(async () => {
    try {
      const res = await api.documents.list({
        search: search.trim() || undefined,
        status: statusFilter,
        sortBy,
        sortOrder,
      });
      setDocuments(res.documents);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load documents.');
    } finally {
      setLoading(false);
    }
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
    const timer = setInterval(() => void fetchDocuments(), 3000);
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
              All uploaded PDFs, version management, and vector indexing status.
            </p>
          </div>
          <Link
            href="/documents/upload"
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-blue-700"
          >
            <Upload className="h-4 w-4" />
            Upload New PDF
          </Link>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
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
    </AppShell>
  );
}
