import Link from 'next/link';
import { Footer } from '@/components/layout/Footer';
import { Navbar } from '@/components/layout/Navbar';

export default function TermsPage() {
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <Navbar />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6">
        <p className="text-xs font-semibold tracking-wider text-blue-600 uppercase">Legal</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">Terms of Service</h1>
        <p className="mt-3 text-sm text-slate-500">Last updated: December 2026</p>

        <div className="mt-8 space-y-6 text-sm leading-relaxed text-slate-600">
          <section>
            <h2 className="text-base font-semibold text-slate-900">1. Acceptable Use</h2>
            <p className="mt-2">
              You retain ownership of all documents you upload to DocuMind. You agree to upload only
              PDF documents you are authorized to process and store.
            </p>
          </section>
          <section>
            <h2 className="text-base font-semibold text-slate-900">2. Grounded AI Outputs</h2>
            <p className="mt-2">
              DocuMind uses Retrieval-Augmented Generation to provide cited answers from your
              uploaded PDFs. Always verify critical legal, financial, or medical decisions against
              the cited pages of your source documents.
            </p>
          </section>
          <section>
            <h2 className="text-base font-semibold text-slate-900">3. Document Formats</h2>
            <p className="mt-2">
              DocuMind currently supports text-based PDF documents. Image-only scanned PDFs require
              OCR preprocessing before upload.
            </p>
          </section>
        </div>

        <div className="mt-10">
          <Link href="/" className="text-sm font-medium text-blue-600 hover:text-blue-700">
            &larr; Back to Home
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
