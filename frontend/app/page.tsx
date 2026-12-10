import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  FileCheck2,
  FileSearch,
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
    title: 'Smart Document Search',
    description:
      'Semantic vector retrieval with PostgreSQL pgvector locates exact clauses, tables, and policies across hundreds of pages in milliseconds.',
  },
  {
    icon: MessageSquareText,
    title: 'AI-Powered Conversations',
    description:
      'Ask complex natural-language questions and follow up across multi-turn chats grounded strictly in your private documents.',
  },
  {
    icon: Quote,
    title: 'Accurate Source Citations',
    description:
      'Every claim links directly back to the exact source document, version, page number, and supporting verbatim excerpt.',
  },
  {
    icon: Lock,
    title: 'Secure Document Storage',
    description:
      'User-isolated private file storage, HTTP-only session cookies, CSRF protection, and strict server-side authorization on every query.',
  },
  {
    icon: GitBranch,
    title: 'Document Version Management',
    description:
      'Upload updated contract or policy revisions safely. Active versions replace obsolete embeddings atomically without losing prior stability.',
  },
  {
    icon: Zap,
    title: 'Fast PDF Processing',
    description:
      'Page-by-page layout-aware text extraction, token-overlap chunking, and automatic Gemini embedding generation with live status tracking.',
  },
];

const STEPS = [
  {
    step: '01',
    icon: UploadCloud,
    title: 'Upload documents',
    description: 'Drag and drop PDF contracts, policies, manuals, or reports into your private workspace.',
  },
  {
    step: '02',
    icon: Sparkles,
    title: 'AI processes your documents',
    description: 'DocuMind extracts page-level text, chunks it with overlap, and indexes vector embeddings.',
  },
  {
    step: '03',
    icon: MessageSquareText,
    title: 'Ask questions',
    description: 'Query one document or your entire active library using natural language.',
  },
  {
    step: '04',
    icon: BookOpen,
    title: 'Get answers with citations',
    description: 'Review clear, honest answers backed by clickable page citations and source excerpts.',
  },
];

const TRUST_PILLARS = [
  {
    icon: Lock,
    title: 'Private User Documents',
    description:
      'Every document, chunk, embedding, and conversation is strictly partitioned by authenticated user ID at the database layer.',
  },
  {
    icon: ShieldCheck,
    title: 'Secure Authentication',
    description:
      'Passwords are hashed with bcrypt, sessions use signed HTTP-only cookies, and state-changing endpoints enforce CSRF validation.',
  },
  {
    icon: FileCheck2,
    title: 'Source-Based AI Answers',
    description:
      'Documents are treated as untrusted reference material with prompt-injection defenses. If evidence is missing, DocuMind tells you honestly.',
  },
  {
    icon: Trash2,
    title: 'Complete Deletion Controls',
    description:
      'Deleting a document permanently removes the original PDF file, text chunks, vector embeddings, and all version metadata in a transaction.',
  },
];

export default function LandingPage() {
  return (
    <div id="home" className="flex min-h-screen flex-col bg-white text-slate-900">
      <Navbar />

      <main className="flex-1">
        {/* Hero Section */}
        <section className="relative overflow-hidden border-b border-slate-200/80 bg-slate-50/70">
          <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
            <div className="grid items-center gap-12 lg:grid-cols-12">
              <div className="lg:col-span-6">
                <div className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3.5 py-1 text-xs font-medium text-blue-700">
                  <Sparkles className="h-3.5 w-3.5" />
                  Retrieval-Augmented Generation &middot; Verified Citations
                </div>

                <h1 className="mt-6 text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl lg:text-[3.25rem] lg:leading-[1.12]">
                  Your Documents. Your Answers. Instantly.
                </h1>

                <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
                  Upload your documents and have intelligent conversations with your information.
                  Find answers faster with AI-powered document understanding.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-3.5">
                  <Link
                    href="/register"
                    className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-700"
                  >
                    Start for Free
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                  <Link
                    href="/#features"
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-800 shadow-sm transition-colors hover:bg-slate-50"
                  >
                    Explore Features
                  </Link>
                </div>

                <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-medium text-slate-500">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    Page-level citations
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    Private user isolation
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    Version-aware retrieval
                  </span>
                </div>
              </div>

              {/* Product Architecture Illustration */}
              <div className="lg:col-span-6">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-lg shadow-slate-900/5 sm:p-6">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
                      <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
                      <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
                      <span className="ml-2 text-xs font-medium text-slate-500">
                        DocuMind Workspace
                      </span>
                    </div>
                    <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
                      3 Active PDFs Indexed
                    </span>
                  </div>

                  {/* Connected Documents -> Vector Search -> Cited Answer */}
                  <div className="mt-5 grid gap-4 sm:grid-cols-12">
                    <div className="space-y-2.5 sm:col-span-5">
                      <p className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                        Your Documents
                      </p>
                      {[
                        { name: 'Master_Services_Agreement.pdf', meta: 'v2 · 28 pages · Active' },
                        { name: 'Security_Policy_2026.pdf', meta: 'v1 · 14 pages · Active' },
                        { name: 'Q4_Compliance_Report.pdf', meta: 'v3 · 42 pages · Active' },
                      ].map((doc, idx) => (
                        <div
                          key={doc.name}
                          className={`rounded-xl border p-3 transition-colors ${
                            idx === 0
                              ? 'border-blue-200 bg-blue-50/60'
                              : 'border-slate-200 bg-slate-50/70'
                          }`}
                        >
                          <p className="truncate text-xs font-semibold text-slate-800">{doc.name}</p>
                          <p className="mt-0.5 text-[11px] text-slate-500">{doc.meta}</p>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-4 sm:col-span-7">
                      <div>
                        <div className="ml-auto max-w-[90%] rounded-xl bg-slate-900 px-3.5 py-2.5 text-xs text-white">
                          What is the termination notice period and data retention window?
                        </div>

                        <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-indigo-600">
                            <Sparkles className="h-3.5 w-3.5" />
                            DocuMind Assistant
                          </div>
                          <p className="mt-2 text-xs leading-relaxed text-slate-700">
                            Either party may terminate with <strong>30 days written notice</strong>{' '}
                            <span className="rounded bg-blue-50 px-1 py-0.5 font-medium text-blue-700">
                              [Source 1]
                            </span>
                            . Upon termination, customer files are permanently purged within{' '}
                            <strong>14 business days</strong>{' '}
                            <span className="rounded bg-indigo-50 px-1 py-0.5 font-medium text-indigo-700">
                              [Source 2]
                            </span>
                            .
                          </p>
                        </div>
                      </div>

                      <div className="mt-3 space-y-1.5">
                        <div className="flex items-center justify-between rounded-lg border border-blue-200/80 bg-white px-2.5 py-1.5 text-[11px]">
                          <span className="truncate font-medium text-slate-700">
                            [1] Master_Services_Agreement.pdf
                          </span>
                          <span className="shrink-0 font-semibold text-blue-700">Page 12</span>
                        </div>
                        <div className="flex items-center justify-between rounded-lg border border-indigo-200/80 bg-white px-2.5 py-1.5 text-[11px]">
                          <span className="truncate font-medium text-slate-700">
                            [2] Security_Policy_2026.pdf
                          </span>
                          <span className="shrink-0 font-semibold text-indigo-700">Page 6</span>
                        </div>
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
                  <div
                    key={feature.title}
                    className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition-all hover:border-slate-300 hover:shadow-md"
                  >
                    <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                      <Icon className="h-5 w-5" />
                    </div>
                    <h3 className="mt-4 text-base font-semibold text-slate-900">{feature.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">
                      {feature.description}
                    </p>
                  </div>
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
                Workflow
              </p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
                From PDF upload to cited answer in four steps
              </h2>
            </div>

            <div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.step}
                    className="relative rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
                        <Icon className="h-5 w-5 text-blue-400" />
                      </span>
                      <span className="text-xs font-semibold tracking-wider text-slate-400">
                        STEP {item.step}
                      </span>
                    </div>
                    <h3 className="mt-5 text-base font-semibold text-slate-900">{item.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">
                      {item.description}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Trust & About Section */}
        <section id="about" className="py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid items-start gap-12 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <p className="text-xs font-semibold tracking-wider text-blue-600 uppercase">
                  Trust &amp; Architecture
                </p>
                <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">
                  Privacy-first RAG engineered for reliability
                </h2>
                <p className="mt-4 text-base leading-relaxed text-slate-600">
                  DocuMind is designed around verifiable evidence rather than opaque guesses. Every
                  retrieval query enforces tenant isolation, active document versioning, and strict
                  relevance thresholds before invoking Gemini.
                </p>
                <div className="mt-8">
                  <Link
                    href="/register"
                    className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800"
                  >
                    Create Your Free Account
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </div>

              <div className="grid gap-5 sm:grid-cols-2 lg:col-span-7">
                {TRUST_PILLARS.map((pillar) => {
                  const Icon = pillar.icon;
                  return (
                    <div
                      key={pillar.title}
                      className="rounded-2xl border border-slate-200 bg-slate-50/70 p-6"
                    >
                      <Icon className="h-5 w-5 text-indigo-600" />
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
