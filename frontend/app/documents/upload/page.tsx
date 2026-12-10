'use client';

import { ArrowLeft, Info, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { UploadDropzone } from '@/components/documents/UploadDropzone';
import { AppShell } from '@/components/layout/AppShell';

export default function UploadDocumentsPage() {
  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <Link
            href="/documents"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to My Documents
          </Link>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
            Upload Documents
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Upload PDF files to extract page-level text, generate Gemini embeddings, and index them
            in pgvector.
          </p>
        </div>

        <UploadDropzone />

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              Security &amp; Validation
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Uploads are validated by file extension, MIME type, PDF magic bytes, and structural
              parsing. Original PDFs are saved privately under randomized server-side names isolated
              to your account.
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Info className="h-4 w-4 text-blue-600" />
              Supported PDF Format
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Text-based PDFs (including multi-page reports and tables) are supported up to 20 MB.
              Scanned image-only PDFs without embedded text require OCR before uploading.
            </p>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
