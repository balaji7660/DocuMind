import Link from 'next/link';
import { Footer } from '@/components/layout/Footer';
import { Navbar } from '@/components/layout/Navbar';

export default function PrivacyPage() {
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <Navbar />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6">
        <p className="text-xs font-semibold tracking-wider text-blue-600 uppercase">Legal</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">Privacy Policy</h1>
        <p className="mt-3 text-sm text-slate-500">Last updated: December 2026</p>

        <div className="mt-8 space-y-6 text-sm leading-relaxed text-slate-600">
          <section>
            <h2 className="text-base font-semibold text-slate-900">1. Private Document Isolation</h2>
            <p className="mt-2">
              Every PDF uploaded to DocuMind is stored in private server storage and indexed in
              PostgreSQL under your authenticated account ID. Other users cannot view, search,
              retrieve, or delete your documents or conversation history.
            </p>
          </section>
          <section>
            <h2 className="text-base font-semibold text-slate-900">2. AI Processing</h2>
            <p className="mt-2">
              Extracted document chunks and questions are sent to the Google Gemini API solely to
              generate embeddings and answer your questions with citations. Uploaded content is
              treated strictly as untrusted reference text.
            </p>
          </section>
          <section>
            <h2 className="text-base font-semibold text-slate-900">3. Complete Deletion</h2>
            <p className="mt-2">
              When you delete a document from your dashboard, DocuMind permanently removes the
              original stored PDF file, all extracted text chunks, all vector embeddings, and all
              version metadata inside a database transaction.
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
