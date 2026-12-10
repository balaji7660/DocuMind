'use client';

import { MessageSquare, Upload } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { StatsCards } from '@/components/dashboard/StatsCards';
import { DeleteConfirmModal } from '@/components/documents/DeleteConfirmModal';
import { DocumentTable } from '@/components/documents/DocumentTable';
import { VersionUploadModal } from '@/components/documents/VersionUploadModal';
import { AppShell } from '@/components/layout/AppShell';
import { useAuth } from '@/hooks/useAuth';
import { api, ApiError } from '@/lib/api';
import type { DocumentItem, DocumentStats, DocumentStatus } from '@/types';

export default function DashboardPage() {
  const { user } = useAuth();

  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [stats, setStats] = useState<DocumentStats>({
    total: 0,
    completed: 0,
    processing: 0,
    failed: 0,
  });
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
      setStats(res.stats);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load documents.');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, sortBy, sortOrder]);

  useEffect(() => {
    const debounce = setTimeout(() => {
      void fetchDocuments();
    }, 180);
    return () => clearTimeout(debounce);
  }, [fetchDocuments]);

  // Auto-refresh while any document is still processing
  useEffect(() => {
    if (stats.processing === 0) return;
    const interval = setInterval(() => {
      void fetchDocuments();
    }, 3000);
    return () => clearInterval(interval);
  }, [stats.processing, fetchDocuments]);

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
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Welcome back{user?.name ? `, ${user.name.split(' ')[0]}` : ''}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Manage your private PDF library, monitor indexing status, and chat with verified citations.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/chat"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 shadow-xs transition-colors hover:bg-slate-50"
            >
              <MessageSquare className="h-4 w-4 text-blue-600" />
              Ask AI
            </Link>
            <Link
              href="/documents/upload"
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-blue-700"
            >
              <Upload className="h-4 w-4" />
              Upload PDF
            </Link>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}
          </div>
        )}

        <StatsCards stats={stats} />

        <div>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">Your Documents</h2>
            <span className="text-xs text-slate-500">
              Showing {documents.length} active document{documents.length === 1 ? '' : 's'}
            </span>
          </div>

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
