# DocuMind Architecture & API Reference

## System Architecture

```
┌───────────────────────────┐        HTTPS / Cookies + CSRF        ┌───────────────────────────────┐
│   Next.js App Router UI   │ ◄──────────────────────────────────► │   Express REST API (Node/TS)  │
│  React 19 · Tailwind CSS  │                                      │  Helmet · CORS · Rate Limit   │
└───────────────────────────┘                                      └───────────────┬───────────────┘
                                                                                   │
                    ┌──────────────────────────────────────────────────────────────┼─────────────────────────────┐
                    ▼                                                              ▼                             ▼
     ┌─────────────────────────────┐                                ┌─────────────────────────────┐   ┌─────────────────────┐
     │  Private Local File Storage │                                │   PostgreSQL 16 + pgvector  │   │  Google Gemini API  │
     │  storage/<userId>/<uuid>.pdf│                                │  Prisma ORM + HNSW Index    │   │  @google/genai SDK  │
     │  (Non-public, UUID-named)   │                                │  users, documents, chunks,  │   │  gemini-2.5-flash   │
     └─────────────────────────────┘                                │  conversations, messages    │   │  gemini-embedding-  │
                                                                    └─────────────────────────────┘   │  001 (768 dims)     │
                                                                                                      └─────────────────────┘
```

## RAG Pipeline Flow

### Ingestion Pipeline (`DocumentService.processDocument`)
1. **Receive & Validate**: Multer checks `.pdf` extension, `application/pdf` MIME type, and file size limit (`20 MB`). `assertPdfMagicBytes` verifies the `%PDF-` magic header.
2. **Private Storage**: File is saved under `STORAGE_DIR/<sanitizedUserId>/<uuid>.pdf` with canonical path checks blocking traversal.
3. **Page-by-Page Extraction (`PdfJsExtractor`)**: Uses `pdfjs-dist` to parse every page, grouping text items by Y-coordinate tolerance and sorting by X-coordinate so tables remain readable with ` | ` column separators while exact page numbers (`1..N`) are preserved.
4. **Configurable Token-Aware Chunking (`chunkPdfPages`)**: Splits text into ~800-token chunks with ~120-token overlap (configurable via `CHUNK_TARGET_TOKENS` and `CHUNK_OVERLAP_TOKENS`), respecting paragraph, line, and sentence boundaries without losing `pageNumber`.
5. **Gemini Embeddings (`GeminiEmbeddingService`)**: Calls `@google/genai` (`gemini-embedding-001`, `outputDimensionality: 768`, `taskType: 'RETRIEVAL_DOCUMENT'`) in batches with exponential backoff retries and request timeouts.
6. **Atomic Activation (`activateVersionAtomically`)**: Inside a PostgreSQL transaction, inserts all chunks & vectors, marks the new version `is_active = true` and `status = 'COMPLETED'`, deactivates prior versions of the same `logical_document_id`, and deletes obsolete chunks from superseded versions.

### Query Pipeline (`RagService.askQuestion`)
1. Authenticate user from signed HTTP-only session cookie (`req.user.id`).
2. Verify ownership of any requested `conversationId` or `documentIds`.
3. Generate query embedding via `GeminiEmbeddingService` (`taskType: 'RETRIEVAL_QUERY'`).
4. Execute parameterized pgvector cosine similarity query (`1 - (embedding <=> $query::vector)`) filtered strictly by:
   - `dc.user_id = $userId`
   - `d.user_id = $userId`
   - `d.is_active = true`
   - `d.status = 'COMPLETED'`
   - optional `d.id = ANY($documentIds)`
   - similarity `>= RAG_SIMILARITY_THRESHOLD`
5. If zero chunks pass the threshold, return an honest "not found in your documents" answer with `citations: []`.
6. Otherwise, wrap retrieved chunks inside `<DOCUMENT_EXCERPT id="N" filename="..." version="..." page="...">` XML blocks with anti-prompt-injection system instructions and call `GeminiService`.
7. Parse inline `[Source N]` references, construct verifiable `Citation` objects, and persist both user and assistant messages in `chat_messages`.

## REST API Endpoints

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Database, pgvector, and Gemini config status |
| `GET` | `/api/auth/csrf` | Public | Issues/returns double-submit CSRF token |
| `POST` | `/api/auth/register` | Public | Registers account, hashes password, sets HTTP-only session cookie |
| `POST` | `/api/auth/login` | Public | Authenticates user, sets HTTP-only session cookie |
| `POST` | `/api/auth/logout` | Cookie + CSRF | Clears HTTP-only session cookie |
| `GET` | `/api/auth/me` | Required | Returns authenticated user profile & CSRF token |
| `POST` | `/api/documents/upload` | Required + CSRF | Uploads and processes a new PDF (`multipart/form-data`, field `file`) |
| `GET` | `/api/documents` | Required | Lists active documents (supports `search`, `status`, `sortBy`, `sortOrder`, `page`, `limit`) + dashboard stats |
| `GET` | `/api/documents/:id` | Required | Returns document metadata and full version history |
| `DELETE` | `/api/documents/:id` | Required + CSRF | Atomically deletes logical document, all versions, chunks, embeddings, and PDF files on disk |
| `POST` | `/api/documents/:id/versions` | Required + CSRF | Uploads a new version of an existing logical document |
| `GET` | `/api/documents/:id/versions` | Required | Lists all versions of a logical document |
| `POST` | `/api/documents/:id/retry` | Required + CSRF | Retries processing for a `FAILED` or `UPLOADED` document |
| `POST` | `/api/chat` | Required + CSRF | Runs RAG retrieval + Gemini generation and persists conversation messages |
| `GET` | `/api/conversations` | Required | Lists authenticated user's conversations |
| `POST` | `/api/conversations` | Required + CSRF | Creates an empty conversation |
| `GET` | `/api/conversations/:id` | Required | Returns a conversation and its chronological messages with citations |
| `DELETE` | `/api/conversations/:id` | Required + CSRF | Permanently deletes a conversation and its messages |
