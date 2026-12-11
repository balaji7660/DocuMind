# DocuMind — Chat With Your Documents

**DocuMind** is a full-stack, multi-tenant AI SaaS application built with Retrieval-Augmented Generation (RAG) that enables users to securely upload PDF documents, manage document versions, ask natural-language questions, and receive accurate AI-generated answers backed by verifiable page-level source citations.

Built as a production-grade full-stack engineering solution using **Next.js (App Router)**, **Express.js**, **TypeScript**, **PostgreSQL + pgvector**, **Prisma ORM**, and the official **Google Gemini (`@google/genai`) SDK**.

---

## Problem Statement

Critical operational knowledge is locked inside long PDF contracts, policies, compliance reports, and technical manuals. Manual keyword searching misses semantic context, while naive LLM uploads often hallucinate, lose page provenance, leak across users, or retrieve stale data from superseded document revisions.

DocuMind solves this by combining:
1. **Grounded RAG answers** strictly derived from retrieved document evidence.
2. **Strict per-user data privacy** enforced at authentication, API, storage, and database layers.
3. **Traceable page-level citations** with expandable supporting excerpts.
4. **Atomic document version management** so obsolete versions never pollute retrieval and failed uploads never break active versions.
5. **Reliable PDF ingestion** with magic-byte verification, layout/table-aware text extraction, and status tracking.
6. **Complete transactional deletion** erasing original files, chunks, embeddings, and metadata.

---

## Key Features

- **Modern SaaS Web Application**: Complete marketing landing page, legal pages, authentication, metrics dashboard, document manager, drag-and-drop upload queue, document version inspector, ChatGPT-style RAG workspace, and account settings.
- **Secure Authentication**: Email/password registration and login with `bcryptjs` (cost 12), signed HTTP-only `SameSite=Lax` JWT session cookies, double-submit CSRF protection (`X-CSRF-Token`), and per-endpoint rate limiting.
- **PDF Ingestion Pipeline**:
  - Extension, MIME type, `%PDF-` magic-byte, and structural PDF validation.
  - Private UUID-named file storage with canonical path-traversal defenses.
  - Page-by-page coordinate-aware text extraction (`pdfjs-dist`) preserving exact page numbers and readable table rows.
  - Configurable token-aware chunking (~800 tokens target, ~120 tokens overlap).
  - Gemini embeddings (`gemini-embedding-001`, 768 dimensions) stored in PostgreSQL `pgvector` with an HNSW cosine similarity index.
- **Grounded RAG & Citations**:
  - Cosine similarity search scoped to `user_id`, `is_active = true`, `status = 'COMPLETED'`, and optional user-selected documents.
  - Relevance threshold gating with honest fallback responses when no supporting evidence exists.
  - Prompt-injection defenses wrapping document chunks in untrusted `<DOCUMENT_EXCERPT>` delimiters.
  - Expandable citation cards displaying document name, version, page number, similarity match, and supporting excerpt.
- **Version Management & Atomic Replacement**:
  - Automatic duplicate-filename detection (`GET /api/documents/check-filename`) in the upload dropzone prompts users to **Replace Document (`vN+1`)** or upload a separate copy, alongside explicit **Replace Document** actions in the documents table and document detail view (`POST /api/documents/:id/replace`, `POST /api/documents/:id/versions`, or `POST /api/documents/upload` with `onConflict=replace`).
  - Serialized per-document transitions via PostgreSQL advisory locks (`pg_advisory_xact_lock`), a partial unique index (`WHERE is_active = true`), and monotonic version fencing prevent duplicate concurrent replacements (`409 REPLACEMENT_IN_PROGRESS`) and stale version rollbacks (`409 SUPERSEDED_VERSION`).
  - New versions process in an inactive state and activate atomically in a single PostgreSQL transaction that deactivates prior versions and deletes obsolete chunks and `pgvector` embeddings; if processing fails, the previous active version remains completely intact.
- **Complete Deletion**: Permanently deletes all versions, chunks, embeddings, metadata (in a PostgreSQL transaction), and stored PDF files on disk.

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, Lucide React |
| **Backend** | Node.js 22+, Express.js, TypeScript, Zod, Multer, Helmet, `express-rate-limit` |
| **Database** | PostgreSQL 14+ (tested on 14.19 & Docker `pg16`), `pgvector` (HNSW cosine index), Prisma ORM |
| **AI & RAG** | Google Gemini API via official `@google/genai` SDK (`gemini-3.5-flash-lite` + `gemini-embedding-001`) |
| **PDF Processing** | `pdfjs-dist` (legacy Node.js build with coordinate-based line & table reconstruction) |
| **Testing** | Vitest, Supertest, Playwright, `pdf-lib` (programmatic real PDF generation for integration tests) |
| **Deployment** | Docker, Docker Compose (`pgvector/pgvector:pg16` + multi-stage Node containers) |

---

## Architecture & Database Design

See [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md), [RAG_ARCHITECTURE.md](./RAG_ARCHITECTURE.md), and [SECURITY_AUDIT.md](./SECURITY_AUDIT.md) for the full architecture diagram, RAG pipeline & citation design, security controls, and REST API reference.

### Relational & Vector Schema (`backend/prisma/schema.prisma`)

- **`users`**: `id`, `name`, `email` (unique), `password_hash`, `created_at`, `updated_at`
- **`documents`**: `id`, `user_id` (FK), `logical_document_id`, `filename`, `version`, `is_active`, `status` (`UPLOADED` | `PROCESSING` | `COMPLETED` | `FAILED`), `error_message`, `page_count`, `chunk_count`, `storage_path`, `file_size`, `mime_type`, `created_at`, `updated_at`
  - Unique constraint on `(logical_document_id, version)` and partial unique index `documents_logical_document_id_active_unique` on `(logical_document_id) WHERE (is_active = true)`
  - Indexes on `(user_id, is_active, status)`, `(user_id, logical_document_id)`, and `(user_id, LOWER(filename))`
- **`document_chunks`**: `id`, `user_id` (FK), `document_id` (FK), `document_version`, `page_number`, `chunk_index`, `content`, `token_count`, `embedding` (`vector(768)`), `created_at`
  - HNSW vector index: `USING hnsw ("embedding" vector_cosine_ops) WITH (m = 16, ef_construction = 64)`
- **`conversations`**: `id`, `user_id` (FK), `title`, `created_at`, `updated_at`
- **`chat_messages`**: `id`, `conversation_id` (FK), `user_id` (FK), `role` (`USER` | `ASSISTANT`), `content`, `citations` (JSONB), `created_at`

All child tables cascade delete cleanly and are indexed by `user_id` to enforce strict multi-tenant isolation.

---

## Quick Start with Docker Compose (Recommended)

### Prerequisites
- Docker & Docker Compose
- A free Google Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey)

### 1. Configure Environment Variables

```bash
cp .env.example .env
```

Edit `.env` and set your `GEMINI_API_KEY` and a strong `JWT_SECRET`:

```env
GEMINI_API_KEY=your_actual_gemini_api_key
JWT_SECRET=replace-with-a-random-64-character-hex-string
```

### 2. Build and Launch the Stack

```bash
docker compose up --build
```

This starts:
- **PostgreSQL 16 + pgvector** on `localhost:5432`
- **Backend API** on `http://localhost:4000` (automatically applies Prisma migrations including `CREATE EXTENSION vector` and the HNSW index)
- **Frontend SaaS App** on `http://localhost:3000`

Verify health: `curl http://localhost:4000/api/health`

---

## Local Development Setup (Without Docker)

### Prerequisites
- Node.js 20+ (tested on Node.js 24)
- PostgreSQL 14+ with the official `pgvector` extension installed

### 1. Environment Setup

```bash
cp .env.example backend/.env
```

Required environment variables (never commit real secrets):

| Variable | Description | Example / Default |
| --- | --- | --- |
| `DATABASE_URL` | PostgreSQL connection string (`documind` database with `pgvector`) | `postgresql://documind:<PASSWORD>@localhost:5432/documind?schema=public` |
| `JWT_SECRET` | Random secret (at least 32 chars) for signing HTTP-only JWT cookies | Generate with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `GEMINI_API_KEY` | Google Gemini API key (backend-only, never exposed to frontend) | Obtained from Google AI Studio |
| `GEMINI_CHAT_MODEL` | Gemini text generation model available on your account | `gemini-3.5-flash-lite` |
| `GEMINI_EMBEDDING_MODEL` | Gemini embedding model | `gemini-embedding-001` |
| `EMBEDDING_DIMENSIONS` | Vector dimensions stored in `pgvector` | `768` |
| `FRONTEND_URL` | Allowed CORS origin for the Next.js frontend | `http://localhost:3000` |
| `NEXT_PUBLIC_API_URL` | Frontend-to-backend API base URL (optional in `frontend/.env.local`) | `http://localhost:4000` |

### 2. Install Dependencies

```bash
npm --prefix backend install
npm --prefix frontend install
```

### 3. Database Setup & Migrations

Ensure the `documind` PostgreSQL database exists and enable `pgvector` as an administrator (`CREATE EXTENSION IF NOT EXISTS vector;`), then run:

```bash
npm --prefix backend run prisma:generate
npm --prefix backend run prisma:migrate:deploy
```

### 4. Run Backend and Frontend

In terminal 1 (Backend on port `4000`):
```bash
npm run dev:backend
```

In terminal 2 (Frontend on port `3000`):
```bash
npm run dev:frontend
```

---

## Document Version Replacement Workflow

When you upload an updated revision of an existing PDF, DocuMind guarantees that future answers and citations come **exclusively** from the newly activated version:

1. **Automatic Filename Detection (UI & API)**:
   - Dropping a PDF into **Upload Documents** calls `GET /api/documents/check-filename?filename=<name>` (scoped strictly to the authenticated user).
   - If a matching document already exists (e.g., `v1`), the upload queue displays an **Existing Document Detected** prompt offering **Replace Document (`v2`)** (recommended) or **Keep Both (Upload Separate Copy)**.
   - You can also trigger replacement directly from **My Documents** or a document's detail page via **Replace Document (`vN+1`)** (`POST /api/documents/:id/replace` or `POST /api/documents/:id/versions`), or programmatically via `POST /api/documents/upload` with form/query field `onConflict=replace` (or `onConflict=reject` to enforce a `409 DUPLICATE_DOCUMENT_FILENAME` confirmation gate).
2. **Inactive Ingestion & Fresh Embeddings**:
   - The candidate version is created with `is_active = false` and `status = 'UPLOADED'` under a PostgreSQL transaction-scoped advisory lock (`pg_advisory_xact_lock`). Duplicate simultaneous replacements on the same logical document are rejected cleanly with `409 REPLACEMENT_IN_PROGRESS`.
   - Page-level text is extracted fresh and embedded using `gemini-embedding-001` (`768` dimensions), tagging every chunk with `document_version = N+1`.
3. **Atomic Transactional Cutover & Old-Chunk Pruning**:
   - Inside a single PostgreSQL transaction (`activateVersionAtomically`), DocuMind inserts the new `vN+1` chunks/vectors, marks prior versions `is_active = false` (`chunk_count = 0`), **deletes all obsolete chunks and `pgvector` embeddings from prior versions**, and marks `vN+1` `is_active = true, status = 'COMPLETED'`.
   - If extraction or embedding fails, `vN+1` is marked `FAILED` (`is_active = false`) with `0` active chunks, while `vN` stays active and queryable without interruption.
4. **Strict Active-Version Retrieval & Citations**:
   - Every `pgvector` similarity query filters `d.user_id = $userId AND d.is_active = true AND d.status = 'COMPLETED' AND dc.document_version = d.version`. Even if a client passes a superseded `documentId` in `documentIds`, `RagService` resolves its `logicalDocumentId` to the active version, and every citation badge displays both `v{version}` and `Page {pageNumber}`.

See [DOCUMENT_VERSIONING_REPORT.md](./DOCUMENT_VERSIONING_REPORT.md) for full implementation and verification details.

---

## Running Tests & Verification

The automated test suite (`Vitest` + `Supertest` + real PostgreSQL/`pgvector` + real `pdf-lib` PDFs) covers authentication, CSRF protection, PDF validation & extraction, chunking overlap, RAG retrieval & citations, prompt-injection wrapping, multi-user isolation (User A vs User B), real PostgreSQL + `pgvector` version replacement & concurrency, and complete deletion:

```bash
# Run all 60 backend tests across 10 Vitest + Supertest suites
npm --prefix backend test

# Typecheck both workspaces
npm run typecheck

# Production builds
npm run build
```

---

## Security Decisions

1. **Password Storage**: `bcryptjs` with 12 salt rounds; hashes are stripped by `toSafeUser()` before any API response.
2. **Session Cookies + CSRF**: Signed HS256 JWT stored in an `HttpOnly`, `SameSite=Lax` cookie paired with a double-submit `documind_csrf` cookie + `X-CSRF-Token` header verified using `crypto.timingSafeEqual`.
3. **Server-Derived Identity**: `req.user.id` is derived exclusively from the verified session cookie; client-supplied user IDs are never accepted.
4. **Multi-Tenant Isolation**: Every repository method and pgvector SQL query explicitly filters by `user_id = req.user.id`.
5. **Upload Hardening**: Enforces `.pdf` extension, `application/pdf` MIME type, `MAX_FILE_SIZE_MB` limit, `%PDF-` magic header check, structural PDF parsing, randomized UUID filenames, canonical path checks against traversal, and private non-public storage.
6. **Prompt Injection Defense**: Untrusted document chunks are isolated inside `<DOCUMENT_EXCERPT>` XML tags with strict system instructions prohibiting document text from overriding assistant behavior.
7. **Rate Limiting & Headers**: `helmet` security headers, strict origin-restricted CORS with credentials, and dedicated rate limiters for auth, upload, and chat routes.

---

## Technical Trade-Offs, Scope & Risks

### Technical Trade-Offs
- **In-Process Async Processing vs. External Queue**: Document processing runs asynchronously inside the Node.js API process with database status tracking (`UPLOADED -> PROCESSING -> COMPLETED | FAILED`) and a retry endpoint. This keeps local deployment simple (zero Redis dependency), while a multi-instance cloud scale-out should move ingestion to BullMQ/SQS workers.
- **Local Private Volume vs. Object Storage (S3/GCS)**: Original PDFs are stored on a private Docker volume via an abstracted `FileStorage` interface (`backend/src/utils/storage.ts`), making a drop-in swap to S3/GCS straightforward without changing service code.
- **Heuristic Token Estimator vs. Model Tokenizer**: Chunking estimates tokens via `max(words * 1.3, chars / 4)` to avoid shipping heavy native tokenizer binaries while keeping chunk sizes close to the configurable 800-token target.

### Features Intentionally Excluded
- **OCR for Scanned/Image PDFs**: Intentionally omitted rather than faked; image-only PDFs fail fast with a clear message stating OCR is not enabled.
- **SSO / OAuth / Email Verification**: Excluded to keep local reviewer testing frictionless via instant email/password registration.
- **Multi-Format Ingestion (DOCX/XLSX/HTML)**: Scoped strictly to reliable PDF processing per assignment focus.
- **Streaming SSE Responses**: Standard JSON responses were chosen so citations and persisted message IDs return atomically with clean error handling.

### Biggest Risks & Known Limitations
- **Gemini Free-Tier Quotas**: Free-tier requests per minute/day on Google AI Studio can trigger HTTP `429` during rapid bulk uploads of very large PDFs. DocuMind implements batching and exponential backoff retries and clearly reports quota exhaustion rather than returning simulated answers.
- **Complex Multi-Column PDFs**: Coordinate-based line reconstruction preserves standard tables well, but intricate multi-column magazine layouts may occasionally interleave columns.
- **Cross-Origin Cookie Deployment**: Deploying frontend and backend on completely different root domains (e.g., `vercel.app` + `render.com`) requires HTTPS, `COOKIE_SECURE=true`, and `SameSite=None` cookies (or reverse-proxying `/api/*` under the frontend domain).

---

## Production Deployment Guide

Because cloud hosting credentials are not included in this repository, use the following production deployment setup:

1. **Database**: Provision PostgreSQL 16 with `pgvector` enabled (e.g., Neon, Supabase, or Railway Postgres).
2. **Backend (`backend/Dockerfile`)**: Deploy on Render, Railway, or Fly.io with a persistent volume mounted at `/app/storage` (or swap `LocalPrivateFileStorage` for S3/R2). Set `NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET`, `GEMINI_API_KEY`, `FRONTEND_URL`, and `COOKIE_SECURE=true`. Container startup automatically runs `npx prisma migrate deploy`.
3. **Frontend (`frontend/Dockerfile` or Vercel)**: Deploy `frontend/` with `NEXT_PUBLIC_API_URL` pointing to your deployed backend URL (ideally via a shared domain or Next.js rewrite proxy so cookies stay first-party).

---

## AI Development Instructions & Real Defect Log

- Engineering guidelines for AI agents working in this repo are documented in [AGENTS.md](./AGENTS.md).
- Real AI-generated defects encountered and resolved during development are documented in [docs/AI_DEVELOPMENT_NOTES.md](./docs/AI_DEVELOPMENT_NOTES.md).
