import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  FileCheck2,
  FileSearch,
  FileText,
  GitBranch,
  Lock,
  MessageSquareText,
  Quote,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
  Zap,
} from 'lucide-react';
import Link from 'next/link';
import { Footer } from '@/components/layout/Footer';
import { Navbar } from '@/components/layout/Navbar';

const FEATURES = [
  {
    icon: FileSearch,
    title: 'Intelligent document search',
    description:
      'Semantic vector retrieval with PostgreSQL pgvector locates exact clauses, tables, and policies across hundreds of pages in milliseconds.',
  },
  {
    icon: MessageSquareText,
    title: 'AI-powered conversations',
    description:
      'Ask complex natural-language questions and continue multi-turn threads grounded strictly in your private document library.',
  },
  {
    icon: Quote,
    title: 'Source citations',
    description:
      'Every answer links directly back to the exact source PDF, version, page number, and clickable supporting excerpt in the PDF previewer.',
  },
  {
    icon: Lock,
    title: 'Secure document storage',
    description:
      'User-isolated private file storage, HTTP-only session cookies, CSRF protection, and strict server-side authorization on every query.',
  },
  {
    icon: GitBranch,
    title: 'Document version control',
    description:
      'Upload updated contract or policy revisions safely. Active versions replace obsolete embeddings atomically without disrupting live search.',
  },
  {
    icon: Zap,
    title: 'Fast document processing',
    description:
      'Page-by-page layout-aware text extraction, token-overlap chunking, and automatic Gemini embedding indexing with real-time progress.',
  },
];

const STEPS = [
  {
    step: '01',
    icon: UploadCloud,
    title: 'Upload documents',
    description:
      'Drag and drop PDF contracts, policies, manuals, or reports into your private DocuMind workspace.',
  },
  {
    step: '02',
    icon: Sparkles,
    title: 'Process documents',
    description:
      'DocuMind extracts page-level text, splits it into overlapping chunks, and indexes Gemini vector embeddings.',
  },
  {
    step: '03',
    icon: MessageSquareText,
    title: 'Ask questions',
    description:
      'Query a single PDF or your entire active library in natural language through the AI Chat workspace.',
  },
  {
    step: '04',
    icon: BookOpen,
    title: 'Get answers with sources',
    description:
      'Review grounded answers paired with clickable page citations that jump straight to the exact PDF page.',
  },
];

const TRUST_PILLARS = [
  {
    icon: Lock,
    title: 'Private User Isolation',
    description:
      'Every document, chunk, embedding, and conversation is strictly partitioned by authenticated user ID at the database layer.',
  },
  {
    icon: ShieldCheck,
    title: 'Hardened Authentication',
    description:
      'Bcrypt password hashing, signed HTTP-only cookies, double-submit CSRF validation, and per-route rate limiting.',
  },
  {
    icon: FileCheck2,
    title: 'Prompt-Injection Defenses',
    description:
      'Documents are isolated as untrusted reference excerpts. When evidence is absent, DocuMind responds honestly with zero invented citations.',
  },
  {
    icon: Trash2,
    title: 'Permanent Deletion Controls',
    description:
      'Deleting a document transactionally removes the original PDF file, extracted text chunks, pgvector embeddings, and all version records.',
  },
];

export default function LandingPage() {
  return (
    <div id="home" className="flex min-h-screen flex-col overflow-x-hidden bg-white text-slate-900">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-slate-900 focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to main content
      </a>

      <Navbar />

      <main id="main-content" className="flex-1">
        {/* Hero Section */}
        <section className="border-b border-slate-200/80 bg-slate-50/60">
          <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
            <div className="mx-auto max-w-3xl text-center">
              <div className="inline-flex items-center gap-2 rounded-full border border-blue-200/80 bg-white px-3.5 py-1 text-xs font-medium text-blue-700 shadow-2xs">
                <Sparkles className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
                Private RAG Workspace &middot; Powered by Gemini &amp; pgvector
              </div>

              <h1 className="mt-6 text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl lg:text-[3.5rem] lg:leading-[1.1]">
                Your Documents. Your Answers. Instantly.
              </h1>

              <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg">
                Transform your documents into intelligent conversations. Upload, ask questions and
                discover insights with AI-powered document understanding.
              </p>

              <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
                <Link
                  href="/register"
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-700"
                >
                  Start for Free
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/#how-it-works"
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-800 shadow-2xs transition-colors hover:bg-slate-50"
                >
                  See How It Works
                </Link>
              </div>

              <div className="mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs font-medium text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                  Clickable page citations
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                  Built-in PDF previewer
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                  Version-aware vector search
                </span>
              </div>
            </div>

            {/* Product Application Preview (mirrors real DocuMind 3-pane workspace) */}
            <div className="mx-auto mt-14 max-w-5xl">
              <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xl shadow-slate-900/5">
                {/* Window Chrome */}
                <div className="flex items-center justify-between border-b border-slate-200/80 bg-slate-50/80 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
                    <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
                    <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
                    <span className="ml-2 text-xs font-medium text-slate-500">
                      app.documind.ai / chat
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    3 Active PDFs Indexed
                  </span>
                </div>

                {/* 3-Column App Preview */}
                <div className="grid divide-y divide-slate-200/80 md:grid-cols-12 md:divide-x md:divide-y-0">
                  {/* Left: Sidebar & Documents */}
                  <div className="bg-slate-50/50 p-4 md:col-span-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                        Selected PDFs
                      </span>
                      <span className="text-[11px] font-medium text-blue-600">All active</span>
                    </div>
                    <div className="mt-3 space-y-2">
                      {[
                        { name: 'Master_Services_Agreement.pdf', meta: 'v2 · 28p', active: true },
                        { name: 'Security_Policy_2026.pdf', meta: 'v1 · 14p', active: true },
                        { name: 'Q4_Compliance_Report.pdf', meta: 'v3 · 42p', active: false },
                      ].map((doc) => (
                        <div
                          key={doc.name}
                          className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-xs ${
                            doc.active
                              ? 'border-blue-200 bg-blue-50/70 text-slate-900'
                              : 'border-slate-200 bg-white text-slate-600'
                          }`}
                        >
                          <FileText
                            className={`h-3.5 w-3.5 shrink-0 ${
                              doc.active ? 'text-blue-600' : 'text-slate-400'
                            }`}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium">{doc.name}</p>
                            <p className="text-[10px] text-slate-500">{doc.meta}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Center: Grounded AI Conversation */}
                  <div className="flex flex-col justify-between bg-white p-5 md:col-span-5">
                    <div className="space-y-3.5">
                      <div className="ml-auto max-w-[90%] rounded-2xl bg-slate-900 px-3.5 py-2.5 text-xs leading-relaxed text-white">
                        What is the termination notice period and post-termination data deletion SLA?
                      </div>

                      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-blue-600">
                            <Sparkles className="h-3.5 w-3.5" />
                            DocuMind AI
                          </span>
                          <span className="text-slate-400">2:14 PM</span>
                        </div>
                        <p className="mt-2 text-xs leading-relaxed text-slate-700">
                          Either party may terminate the agreement with{' '}
                          <strong>30 days written notice</strong>{' '}
                          <span className="rounded bg-blue-50 px-1 py-0.5 font-semibold text-blue-700">
                            [Source 1]
                          </span>
                          . Following termination, all customer PDFs and vector indexes are
                          permanently purged within <strong>14 business days</strong>{' '}
                          <span className="rounded bg-indigo-50 px-1 py-0.5 font-semibold text-indigo-700">
                            [Source 2]
                          </span>
                          .
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-400">
                      <span>Ask a follow-up question...</span>
                      <span className="rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white">
                        Send
                      </span>
                    </div>
                  </div>

                  {/* Right: Verifiable Sources Panel */}
                  <div className="bg-slate-50/50 p-4 md:col-span-4">
                    <p className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                      Cited Sources (2)
                    </p>
                    <div className="mt-3 space-y-2.5">
                      <div className="rounded-xl border border-blue-200/80 bg-white p-3 shadow-2xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-slate-900">
                            [1] Master_Services_Agreement.pdf
                          </span>
                          <span className="shrink-0 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                            Page 12
                          </span>
                        </div>
                        <p className="mt-1.5 border-l-2 border-blue-500 pl-2 text-[11px] leading-relaxed text-slate-600">
                          &ldquo;Section 9.2: Either party may terminate for convenience upon thirty
                          (30) calendar days prior written notice...&rdquo;
                        </p>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-white p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-slate-900">
                            [2] Security_Policy_2026.pdf
                          </span>
                          <span className="shrink-0 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                            Page 6
                          </span>
                        </div>
                        <p className="mt-1.5 border-l-2 border-indigo-400 pl-2 text-[11px] leading-relaxed text-slate-600">
                          &ldquo;Customer documents, chunks, and embeddings are permanently deleted
                          within 14 business days of account closure...&rdquo;
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Features Section */}
        <section id="features" className="py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-xs font-semibold tracking-wider text-blue-600 uppercase">
                Capabilities
              </p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
                Built for accurate, traceable document intelligence
              </h2>
              <p className="mt-3 text-base text-slate-600">
                Everything you need to turn static contracts, manuals, and reports into a secure,
                searchable knowledge workspace.
              </p>
            </div>

            <div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((feature) => {
                const Icon = feature.icon;
                return (
                  <article
                    key={feature.title}
                    className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-2xs transition-all hover:border-slate-300 hover:shadow-md"
                  >
                    <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <h3 className="mt-4 text-base font-semibold text-slate-900">{feature.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">
                      {feature.description}
                    </p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="border-y border-slate-200/80 bg-slate-50/70 py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-xs font-semibold tracking-wider text-indigo-600 uppercase">
                How It Works
              </p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
                From PDF upload to cited answer in four steps
              </h2>
            </div>

            <ol className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((item) => {
                const Icon = item.icon;
                return (
                  <li
                    key={item.step}
                    className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-2xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
                        <Icon className="h-5 w-5 text-blue-400" aria-hidden="true" />
                      </span>
                      <span className="text-xs font-semibold tracking-wider text-slate-400">
                        STEP {item.step}
                      </span>
                    </div>
                    <h3 className="mt-5 text-base font-semibold text-slate-900">{item.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">
                      {item.description}
                    </p>
                  </li>
                );
              })}
            </ol>
          </div>
        </section>

        {/* Trust & About Section */}
        <section id="about" className="py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid items-start gap-12 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <p className="text-xs font-semibold tracking-wider text-blue-600 uppercase">
                  About &amp; Trust
                </p>
                <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">
                  Privacy-first RAG engineered for reliability
                </h2>
                <p className="mt-4 text-base leading-relaxed text-slate-600">
                  DocuMind is built around verifiable evidence rather than opaque guesses. Every
                  retrieval query enforces tenant isolation, active document versioning, and strict
                  relevance thresholds before invoking Gemini.
                </p>
                <div className="mt-8 flex flex-wrap gap-3">
                  <Link
                    href="/register"
                    className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800"
                  >
                    Create Free Account
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <Link
                    href="/login"
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                  >
                    Sign In
                  </Link>
                </div>
              </div>

              <div className="grid gap-5 sm:grid-cols-2 lg:col-span-7">
                {TRUST_PILLARS.map((pillar) => {
                  const Icon = pillar.icon;
                  return (
                    <div
                      key={pillar.title}
                      className="rounded-2xl border border-slate-200/90 bg-slate-50/70 p-6"
                    >
                      <Icon className="h-5 w-5 text-indigo-600" aria-hidden="true" />
                      <h3 className="mt-3 text-base font-semibold text-slate-900">
                        {pillar.title}
                      </h3>
                      <p className="mt-2 text-sm leading-relaxed text-slate-600">
                        {pillar.description}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
