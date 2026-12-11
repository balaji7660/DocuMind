'use client';

import { BookOpen, ChevronDown, ChevronUp, ExternalLink, FileText } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import type { Citation } from '@/types';

interface CitationCardProps {
  citation: Citation;
  onOpenPreview?: (citation: Citation) => void;
  compact?: boolean;
}

export function CitationCard({ citation, onOpenPreview, compact = false }: CitationCardProps) {
  const [expanded, setExpanded] = useState(compact);

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-slate-50/70 transition-colors hover:border-blue-300">
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <button
          type="button"
          onClick={() => {
            if (onOpenPreview) {
              onOpenPreview(citation);
            } else {
              setExpanded((prev) => !prev);
            }
          }}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
          title={`Open ${citation.filename} at page ${citation.pageNumber}`}
        >
          <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-md bg-blue-600 px-1.5 text-[11px] font-semibold text-white">
            {citation.sourceIndex}
          </span>
          <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
          <span className="truncate text-xs font-semibold text-slate-900 hover:text-blue-700">
            {citation.filename}
          </span>
          <span className="shrink-0 rounded-md bg-slate-200/70 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
            v{citation.documentVersion}
          </span>
          <span className="shrink-0 rounded-md bg-blue-50 px-1.5 py-0.5 text-[11px] font-semibold text-blue-700">
            Page {citation.pageNumber}
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          <span className="hidden text-[11px] text-slate-400 sm:inline">
            {Math.round(citation.similarity * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="rounded-lg p-1 text-slate-500 transition-colors hover:bg-white hover:text-slate-800"
            aria-expanded={expanded}
            aria-label={expanded ? 'Collapse excerpt' : 'Expand excerpt'}
          >
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-slate-200/80 bg-white px-3.5 py-3">
          <blockquote className="rounded-lg border-l-2 border-blue-500 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-700">
            &ldquo;{citation.excerpt}&rdquo;
          </blockquote>
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-500">
              v{citation.documentVersion} &middot; Page {citation.pageNumber}
            </span>
            <div className="flex items-center gap-3">
              {onOpenPreview && (
                <button
                  type="button"
                  onClick={() => onOpenPreview(citation)}
                  className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:text-blue-700"
                >
                  <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  Preview Page {citation.pageNumber}
                </button>
              )}
              <Link
                href={`/documents/${citation.documentId}`}
                className="inline-flex items-center gap-1 font-medium text-slate-500 hover:text-slate-800"
              >
                Details
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
