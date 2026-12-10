import Link from 'next/link';
import { Logo } from '@/components/ui/Logo';

export function Footer() {
  return (
    <footer className="border-t border-slate-200 bg-slate-50">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid gap-8 md:grid-cols-4">
          <div className="md:col-span-2">
            <Logo size="sm" />
            <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-600">
              DocuMind is a private AI document assistant built with Retrieval-Augmented Generation,
              PostgreSQL pgvector search, and verifiable page-level source citations.
            </p>
          </div>

          <div>
            <h3 className="text-xs font-semibold tracking-wider text-slate-900 uppercase">
              Product
            </h3>
            <ul className="mt-3 space-y-2.5 text-sm text-slate-600">
              <li>
                <Link href="/#features" className="transition-colors hover:text-slate-900">
                  Features
                </Link>
              </li>
              <li>
                <Link href="/#how-it-works" className="transition-colors hover:text-slate-900">
                  How It Works
                </Link>
              </li>
              <li>
                <Link href="/#about" className="transition-colors hover:text-slate-900">
                  Security &amp; Privacy
                </Link>
              </li>
              <li>
                <Link href="/register" className="transition-colors hover:text-slate-900">
                  Get Started Free
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold tracking-wider text-slate-900 uppercase">
              Legal &amp; Contact
            </h3>
            <ul className="mt-3 space-y-2.5 text-sm text-slate-600">
              <li>
                <Link href="/privacy" className="transition-colors hover:text-slate-900">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link href="/terms" className="transition-colors hover:text-slate-900">
                  Terms of Service
                </Link>
              </li>
              <li>
                <a
                  href="mailto:support@documind.app"
                  className="transition-colors hover:text-slate-900"
                >
                  support@documind.app
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-center justify-between gap-4 border-t border-slate-200 pt-6 text-xs text-slate-500 sm:flex-row">
          <p>&copy; {new Date().getFullYear()} DocuMind. All rights reserved.</p>
          <p>Private RAG Workspace &middot; Powered by Google Gemini &amp; pgvector</p>
        </div>
      </div>
    </footer>
  );
}
