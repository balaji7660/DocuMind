'use client';

import { ArrowRight, MessageSquare, Plus, Upload } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { StatsCards } from '@/components/dashboard/StatsCards';
import { DeleteConfirmModal } from '@/components/documents/DeleteConfirmModal';
import { DocumentTable } from '@/components/documents/DocumentTable';
import { PdfPreviewModal, type PdfPreviewTarget } from '@/components/documents/PdfPreviewModal';
import { VersionUploadModal } from '@/components/documents/VersionUploadModal';
import { AppShell } from '@/components/layout/AppShell';
import { useAuth } from '@/hooks/useAuth';
import { api, ApiError } from '@/lib/api';
import { formatRelativeTime } from '@/lib/format';
import type { Conversation, DocumentItem, DocumentStats, DocumentStatus } from '@/types';

export default function DashboardPage() {
  const { user } = useAuth();

  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [stats, setStats] = useState<DocumentStats>({
    total: 0,
    completed: 0,
    processing: 0,
    failed: 0,
  });
  const [loading, setLoading] = useState(true);
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<DocumentStatus | ''>('');
  const [sortBy, setSortBy] = useState<'createdAt' | 'filename' | 'fileSize' | 'version'>('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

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

  const fetchConversations = useCallback(async () => {
    try {
      const res = await api.chat.listConversations();
      setConversations(res.conversations.slice(0, 6));
    } catch {
      // Keep dashboard usable even if conversations fail transiently
    } finally {
      setLoadingConversations(false);
    }
  }, []);

  useEffect(() => {
    const debounce = setTimeout(() => {
      void fetchDocuments();
    }, 180);
    return () => clearTimeout(debounce);
  }, [fetchDocuments]);

  useEffect(() => {
    void fetchConversations();
  }, [fetchConversations]);

  // Auto-refresh while any document is still processing (pauses in hidden tabs)
  useEffect(() => {
    if (stats.processing === 0) return;
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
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
        {/* Header */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Welcome back{user?.name ? `, ${user.name.split(' ')[0]}` : ''}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Monitor your PDF library, inspect processing status, and continue your AI conversations.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/chat"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 shadow-2xs transition-colors hover:bg-slate-50"
            >
              <MessageSquare className="h-4 w-4 text-blue-600" aria-hidden="true" />
              Open AI Chat
            </Link>
            <Link
              href="/documents/upload"
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-2xs transition-colors hover:bg-blue-700"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              Upload PDF
            </Link>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
          >
            {error}
          </div>
        )}

        {/* Live Backend Metrics */}
        <StatsCards stats={stats} />

        {/* Recent Documents + Recent Conversations */}
        <div className="grid gap-6 xl:grid-cols-12">
          <section className="space-y-3 xl:col-span-8" aria-labelledby="recent-docs-heading">
            <div className="flex items-center justify-between">
              <h2 id="recent-docs-heading" className="text-base font-semibold text-slate-900">
                Recent Documents
              </h2>
              <Link
                href="/documents"
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
              >
                Manage all
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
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
              onPreview={(doc) =>
                setPreviewTarget({
                  documentId: doc.id,
                  filename: doc.filename,
                  version: doc.version,
                  initialPage: 1,
                })
              }
            />
          </section>

          <section className="space-y-3 xl:col-span-4" aria-labelledby="recent-chats-heading">
            <div className="flex items-center justify-between">
              <h2 id="recent-chats-heading" className="text-base font-semibold text-slate-900">
                Recent Conversations
              </h2>
              <Link
                href="/chat"
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                New chat
              </Link>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
              {loadingConversations ? (
                <p className="py-8 text-center text-xs text-slate-500">Loading conversations...</p>
              ) : conversations.length === 0 ? (
                <div className="py-10 text-center">
                  <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
                    <MessageSquare className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <p className="mt-3 text-sm font-semibold text-slate-900">No conversations yet</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Start an AI chat to ask questions across your indexed PDFs.
                  </p>
                  <Link
                    href="/chat"
                    className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    Start AI Chat
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {conversations.map((conv) => (
                    <li key={conv.id}>
                      <Link
                        href={`/chat?conversation=${conv.id}`}
                        className="group flex items-start justify-between gap-3 rounded-xl px-2.5 py-3 transition-colors hover:bg-slate-50"
                      >
                        <div className="flex min-w-0 items-start gap-2.5">
                          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-slate-900 group-hover:text-blue-600">
                              {conv.title}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              Updated {formatRelativeTime(conv.updatedAt)}
                            </p>
                          </div>
                        </div>
                        <ArrowRight
                          className="mt-1.5 h-3.5 w-3.5 shrink-0 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-blue-600"
                          aria-hidden="true"
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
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

      <PdfPreviewModal target={previewTarget} onClose={() => setPreviewTarget(null)} />
    </AppShell>
  );
}
