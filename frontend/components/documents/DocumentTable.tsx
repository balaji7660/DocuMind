'use client';

import {
  ArrowUpDown,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  GitBranch,
  MessageSquare,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import Link from 'next/link';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { formatBytes, formatDate } from '@/lib/format';
import type { DocumentItem, DocumentStatus } from '@/types';

interface DocumentTableProps {
  documents: DocumentItem[];
  loading: boolean;
  search: string;
  onSearchChange: (value: string) => void;
  statusFilter: DocumentStatus | '';
  onStatusFilterChange: (value: DocumentStatus | '') => void;
  sortBy: 'createdAt' | 'filename' | 'fileSize' | 'version';
  onSortByChange: (value: 'createdAt' | 'filename' | 'fileSize' | 'version') => void;
  sortOrder: 'asc' | 'desc';
  onToggleSortOrder: () => void;
  onUploadVersion: (doc: DocumentItem) => void;
  onDelete: (doc: DocumentItem) => void;
  onRetry: (doc: DocumentItem) => void;
  onPreview?: (doc: DocumentItem) => void;
  pagination?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  onPageChange?: (page: number) => void;
}

export function DocumentTable({
  documents,
  loading,
  search,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  sortBy,
  onSortByChange,
  sortOrder,
  onToggleSortOrder,
  onUploadVersion,
  onDelete,
  onRetry,
  onPreview,
  pagination,
  onPageChange,
}: DocumentTableProps) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-xs">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search documents..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value as DocumentStatus | '')}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-blue-500 focus:outline-none"
          >
            <option value="">All statuses</option>
            <option value="COMPLETED">Completed</option>
            <option value="PROCESSING">Processing</option>
            <option value="UPLOADED">Uploaded</option>
            <option value="FAILED">Failed</option>
          </select>

          <select
            aria-label="Sort documents"
            value={sortBy}
            onChange={(e) =>
              onSortByChange(e.target.value as 'createdAt' | 'filename' | 'fileSize' | 'version')
            }
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-blue-500 focus:outline-none"
          >
            <option value="createdAt">Sort by Date</option>
            <option value="filename">Sort by Name</option>
            <option value="fileSize">Sort by Size</option>
            <option value="version">Sort by Version</option>
          </select>

          <button
            type="button"
            onClick={onToggleSortOrder}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
            title={`Sort ${sortOrder === 'desc' ? 'ascending' : 'descending'}`}
          >
            <ArrowUpDown className="h-4 w-4 text-slate-400" />
            {sortOrder === 'desc' ? 'Desc' : 'Asc'}
          </button>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="p-12 text-center text-sm text-slate-500">Loading documents...</div>
      ) : documents.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
            <FileText className="h-6 w-6" />
          </div>
          <h3 className="mt-4 text-base font-semibold text-slate-900">
            {search || statusFilter ? 'No matching documents' : 'No documents uploaded yet'}
          </h3>
          <p className="mt-1.5 max-w-sm text-sm text-slate-500">
            {search || statusFilter
              ? 'Try clearing your search or status filters to see all documents.'
              : 'Upload your first PDF contract, policy, manual, or report to begin asking AI questions with citations.'}
          </p>
          {!search && !statusFilter && (
            <Link
              href="/documents/upload"
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
            >
              <Upload className="h-4 w-4" />
              Upload PDF Document
            </Link>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                <th className="px-5 py-3">Document</th>
                <th className="px-4 py-3">Size</th>
                <th className="px-4 py-3">Uploaded</th>
                <th className="px-4 py-3">Version</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {documents.map((doc) => (
                <tr key={doc.id} className="transition-colors hover:bg-slate-50/60">
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                        <FileText className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <Link
                          href={`/documents/${doc.id}`}
                          className="block max-w-[260px] truncate font-medium text-slate-900 hover:text-blue-600"
                        >
                          {doc.filename}
                        </Link>
                        {doc.errorMessage ? (
                          <p className="max-w-[260px] truncate text-xs text-rose-600">
                            {doc.errorMessage}
                          </p>
                        ) : (
                          <p className="text-xs text-slate-500">
                            {doc.pageCount ? `${doc.pageCount} pages` : 'Pending extraction'}
                            {doc.chunkCount > 0 ? ` · ${doc.chunkCount} chunks` : ''}
                          </p>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3.5 text-slate-600">{formatBytes(doc.fileSize)}</td>
                  <td className="px-4 py-3.5 text-slate-600">{formatDate(doc.createdAt)}</td>
                  <td className="px-4 py-3.5">
                    <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                      v{doc.version}
                    </span>
                  </td>
                  <td className="px-4 py-3.5">
                    <StatusBadge status={doc.status} />
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex items-center justify-end gap-1">
                      {onPreview && (
                        <button
                          type="button"
                          onClick={() => onPreview(doc)}
                          className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-indigo-50 hover:text-indigo-600"
                          title="Preview PDF"
                          aria-label={`Preview ${doc.filename}`}
                        >
                          <BookOpen className="h-4 w-4" />
                        </button>
                      )}
                      <Link
                        href={`/documents/${doc.id}`}
                        className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                        title="Open document details"
                        aria-label={`Inspect ${doc.filename}`}
                      >
                        <Eye className="h-4 w-4" />
                      </Link>
                      {doc.status === 'COMPLETED' && (
                        <Link
                          href={`/chat?doc=${doc.id}`}
                          className="rounded-lg p-1.5 text-blue-600 transition-colors hover:bg-blue-50"
                          title="Chat with this document"
                        >
                          <MessageSquare className="h-4 w-4" />
                        </Link>
                      )}
                      {doc.status === 'FAILED' && (
                        <button
                          type="button"
                          onClick={() => onRetry(doc)}
                          className="rounded-lg p-1.5 text-amber-600 transition-colors hover:bg-amber-50"
                          title="Retry processing"
                        >
                          <RefreshCw className="h-4 w-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onUploadVersion(doc)}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-indigo-50 hover:text-indigo-700"
                        title="Replace document with a newer version"
                        aria-label={`Replace ${doc.filename} with a newer version`}
                      >
                        <GitBranch className="h-3.5 w-3.5" />
                        <span className="hidden xl:inline">Replace</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(doc)}
                        className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-rose-50 hover:text-rose-600"
                        title="Delete document"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination Bar */}
      {pagination && pagination.total > 0 && onPageChange && pagination.totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-3 text-xs text-slate-600">
          <span>
            Showing {(pagination.page - 1) * pagination.limit + 1}&ndash;
            {Math.min(pagination.page * pagination.limit, pagination.total)} of {pagination.total}{' '}
            documents
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={pagination.page <= 1}
              onClick={() => onPageChange(pagination.page - 1)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Previous
            </button>
            <span className="px-2 font-medium text-slate-700">
              Page {pagination.page} of {pagination.totalPages}
            </span>
            <button
              type="button"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() => onPageChange(pagination.page + 1)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
