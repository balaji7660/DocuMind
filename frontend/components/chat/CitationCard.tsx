'use client';

import { BookOpen, ChevronDown, ChevronUp, ExternalLink, FileText } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import type { Citation } from '@/types';

export function CitationCard({ citation }: { citation: Citation }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50/70 transition-colors hover:border-blue-200">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left"
        aria-expanded={expanded}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-md bg-blue-600 px-1.5 text-[11px] font-semibold text-white">
            {citation.sourceIndex}
          </span>
          <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span className="truncate text-xs font-semibold text-slate-800">
            {citation.filename}
          </span>
          <span className="shrink-0 rounded bg-slate-200/70 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
            Page {citation.pageNumber}
          </span>
          <span className="hidden shrink-0 text-[11px] text-slate-500 sm:inline">
            v{citation.documentVersion}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2 text-xs text-slate-500">
          <span className="hidden text-[11px] text-slate-400 sm:inline">
            {Math.round(citation.similarity * 100)}% match
          </span>
          {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </div>
      </button>

      {expanded && (
        <div className="border-t border-slate-200 bg-white px-3.5 py-3">
          <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <BookOpen className="h-3.5 w-3.5 text-blue-600" />
              Supporting excerpt &middot; Page {citation.pageNumber} (v{citation.documentVersion})
            </span>
            <Link
              href={`/documents/${citation.documentId}`}
              className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-700"
            >
              Open document
              <ExternalLink className="h-3 w-3" />
            </Link>
          </div>
          <blockquote className="mt-2 rounded-lg border-l-2 border-blue-500 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-700">
            &ldquo;{citation.excerpt}&rdquo;
          </blockquote>
        </div>
      )}
    </div>
  );
}
