# DocuMind — Document Version Replacement Report

**Date:** 2026-12-11  
**Database Verified:** PostgreSQL `14.19` + `pgvector 0.8.7` (`documind`)  
**AI Models Verified:** Google Gemini `gemini-embedding-001` (`768` dims) + `gemini-3.5-flash-lite`

---

## 1. Requirement & Guarantee

> *"I often upload a newer version of a document. I can't have answers coming from the old one."*

DocuMind enforces a **strict single-active-version invariant** per logical document (`logical_document_id`), combining automatic filename detection, explicit replacement workflows, serialized transactional activation, immediate pruning of superseded chunks/embeddings, active-only `pgvector` filtering, and failure-safe rollback preservation.

---

## 2. Architecture & Implementation Details

### A. Schema & Database-Engine Constraints
- **Logical Identity (`documents` table)**:
  - `id` (UUID physical version ID), `user_id` (tenant owner), `logical_document_id` (shared across v1, v2, …), `filename`, `version` (monotonic integer), `is_active` (boolean), `status` (`UPLOADED | PROCESSING | COMPLETED | FAILED`).
  - `@@unique([logicalDocumentId, version])` prevents duplicate version numbers.
- **Additive Migration (`20261211020000_single_active_version_constraint`)**:
  - `CREATE UNIQUE INDEX "documents_logical_document_id_active_unique" ON "documents" ("logical_document_id") WHERE ("is_active" = true)` — guarantees at the PostgreSQL storage engine layer that **two versions of a logical document can never be active simultaneously**.
  - `CREATE INDEX "documents_user_id_lower_filename_idx" ON "documents" ("user_id", LOWER("filename"))` — accelerates per-tenant case-insensitive filename detection.

### B. Filename Detection & Replacement Workflows (Backend + Frontend)
1. **Preflight Filename Detection (`GET /api/documents/check-filename?filename=...`)**:
   - Scoped strictly to `req.user.id` (`PrismaDocumentRepository.findExistingByFilenameForUser`). Never leaks whether another tenant owns a file with the same name.
   - Returns `{ exists, sanitizedFilename, existingDocument }` (preferring the currently active version).
2. **Dropzone Conflict Prompt (`frontend/components/documents/UploadDropzone.tsx`)**:
   - Dropping/selecting a PDF whose filename matches an existing document in the user's library pauses automatic upload and presents an **Existing Document Detected** decision card:
     - **Primary CTA:** `Replace Document (v{N+1})` → calls `POST /api/documents/:id/replace`.
     - **Secondary CTA:** `Keep Both (Upload Separate Copy)` → creates an independent logical document.
3. **Explicit Table, Detail & Upload APIs**:
   - **UI:** `Replace` action on every row in `DocumentTable.tsx`, `Replace Document (v{N+1})` on `app/documents/[id]/page.tsx`, and `VersionUploadModal.tsx`.
   - **REST Endpoints:**
     - `POST /api/documents/:id/replace` and `POST /api/documents/:id/versions` — replace an existing document by ID.
     - `POST /api/documents/upload` — supports optional `onConflict=replace | reject | create_new` and `replaceDocumentId=<uuid>`. When `onConflict=reject` matches an existing filename, returns `409 DUPLICATE_DOCUMENT_FILENAME` with `existingDocument` metadata without storing an orphan file.

### C. Concurrency Serialization, Atomic Activation & Failure Preservation
1. **Duplicate Simultaneous Replacement Prevention (`createNextVersionAtomically`)**:
   - Acquires a PostgreSQL transaction-scoped advisory lock: `SELECT pg_advisory_xact_lock(hashtext('documind_ver:' || logicalDocumentId))`.
   - Checks for any sibling version in `UPLOADED` or `PROCESSING` status; if found, rejects concurrent duplicate replacements with **`409 Conflict` (`REPLACEMENT_IN_PROGRESS`)** and unlinks the temporary upload buffer from disk.
   - Allocates `MAX(version) + 1` inside the locked transaction with `is_active = false, status = 'UPLOADED'`.
2. **Atomic Version Swap & Old-Chunk Pruning (`activateVersionAtomically`)**:
   - Acquires the same per-logical-document `pg_advisory_xact_lock` inside `prisma.$transaction`.
   - **Monotonic Version Fence:** Verifies no higher version (`version > target.version`) is already `is_active = true AND status = 'COMPLETED'` (`409 STALE_VERSION_ACTIVATION`), and `retryProcessing` similarly blocks retrying superseded failed versions (`409 SUPERSEDED_VERSION`).
   - Inserts all freshly extracted chunks and `768`-dim `pgvector` embeddings tagged with `document_version = target.version`.
   - Sets `is_active = false, chunk_count = 0` on all prior versions **before** setting `is_active = true, status = 'COMPLETED'` on the new version, and **deletes all `document_chunks` rows (content + embeddings) belonging to prior versions** inside the same transaction.
   - **Failure Isolation:** If PDF extraction or Gemini embedding fails at any step before `activateVersionAtomically` commits, the `catch` block marks only the candidate version `status = 'FAILED', is_active = false`, leaving the prior active version and all its chunks/embeddings completely untouched.

### D. Retrieval, Caching & Citation Guarantees
- **SQL Active-Version & Version-Match Predicates (`PrismaChunkRepository.searchSimilarChunks`)**:
  - Enforces `dc.user_id = $userId AND d.user_id = $userId AND d.is_active = true AND d.status = 'COMPLETED' AND dc.document_version = d.version AND dc.embedding IS NOT NULL`.
- **No Stale Retrieval Cache**:
  - `GeminiEmbeddingService.queryCache` caches only the deterministic vector of the *query string* (60s TTL), never retrieved chunks or answers; every chat request executes a live `pgvector` query against PostgreSQL.
- **Logical ID Resolution & Versioned Citations**:
  - Passing an older version's `documentId` in `POST /api/chat` (`documentIds`) resolves via `logicalDocumentId` to the currently active version (`RagService.askQuestion`).
  - Every `Citation` object and `CitationCard.tsx` badge displays `v{documentVersion}` alongside `Page {pageNumber}`.

---

## 3. Real Defect Caught & Fixed During Real PostgreSQL Testing

When running `backend/tests/document-version-replacement.pgvector.test.ts` against live PostgreSQL `14.19`, the initial test run failed with:
> `Invalid prisma.$queryRaw() invocation: Raw query failed. Message: Failed to deserialize column of type 'void'.`

- **Cause:** `pg_advisory_xact_lock(int4)` returns PostgreSQL type `void`, which Prisma's `$queryRaw` result deserializer rejects. (An in-memory mock repository would not catch this.)
- **Fix:** Switched both advisory lock statements in `PrismaDocumentRepository` from `tx.$queryRaw` to `tx.$executeRaw`, after which all real PostgreSQL + `pgvector` + live Gemini tests passed immediately.

---

## 4. Actual Automated Test Results

### A. Real PostgreSQL 14.19 + `pgvector 0.8.7` + Live Google Gemini Suite
**File:** `backend/tests/document-version-replacement.pgvector.test.ts`  
**Execution:** `vitest run tests/document-version-replacement.pgvector.test.ts` (verified both with live Gemini API `gemini-embedding-001` + `gemini-3.5-flash-lite` and offline deterministic 768-dim vectors against real PostgreSQL `pgvector`; zero production or pre-existing user rows modified).

| # | Required Scenario | Result | Verified Assertion |
|---|---|---|---|
| 1 | Upload v1 containing `"Annual leave: 12 days."` | **PASS** | `version: 1`, `status: COMPLETED`, `isActive: true`, `768`-dim vector stored in PostgreSQL `document_chunks` |
| 2 | Ask question on v1 | **PASS** | Answer matched `12 days`; citation referenced `v1`, `Page 1` |
| — | Filename detection (`GET /api/documents/check-filename` & `onConflict=reject`) | **PASS** | Detected User A's `hr-leave-policy.pdf` (`v1`), returned `409 DUPLICATE_DOCUMENT_FILENAME` on `reject`, returned `exists: false` for User B |
| 3 | Upload v2 containing `"Annual leave: 18 days."` (`POST /api/documents/:id/replace`) | **PASS** | `version: 2`, same `logicalDocumentId`, `status: COMPLETED`, `isActive: true` |
| 4–5 | Ask the exact same question again | **PASS** | Answer matched `18 days` and did **not** contain `12 days` (also verified when passing superseded `v1` ID in `documentIds`) |
| 6 | Verify citations refer only to version 2 | **PASS** | Every citation had `documentId === v2.id`, `documentVersion === 2`, `pageNumber === 1` |
| 7 | Verify no retrieval result contains v1 chunks | **PASS** | Direct `PrismaChunkRepository.searchSimilarChunks` (`threshold: 0.0, topK: 20`) returned only `documentVersion === 2`; PostgreSQL `COUNT(*)` on `document_chunks` for `v1` = `0`; `v1.isActive === false` |
| 8 | Simulate replacement failure & concurrent duplicate replacements | **PASS** | Corrupted `v2` (`onConflict=replace`) marked `FAILED` (`isActive: false`, `0` chunks) while `v1` stayed `COMPLETED`/`isActive: true` and still answered `12 days` citing `v1`; concurrent `Promise.all` replacements returned `[201, 409 REPLACEMENT_IN_PROGRESS]` with exactly `1` active row; retrying superseded `v2` after `v3` activated returned `409 SUPERSEDED_VERSION` |
| 9 | Verify document deletion removes all files, chunks & embeddings | **PASS** | `DELETE /api/documents/:id` (`deletedVersions: 2`) left `0` rows in `documents`, `0` rows in `document_chunks`, and unlinked both stored PDFs from disk |
| 10 | Verify tenant isolation (User B vs User A) | **PASS** | User B received `404` on `GET` (`v1` & `v2`), `/file`, `/versions`, `/replace`, and `DELETE`, and `403` on `/api/chat` with User A's `documentIds`; User B uploading `hr-leave-policy.pdf` with `onConflict=replace` created User B's independent `v1` without affecting User A's active `v2` |

### B. Full Workspace Regression & Production Build Verification
- `npm --prefix backend run typecheck` (`tsc --noEmit`): **PASS**
- `npm --prefix backend run build` (`tsc -p tsconfig.json`): **PASS**
- `npm --prefix backend test` (`vitest run`): **PASS — 10/10 test suites, 60/60 tests passed**
- `npm --prefix frontend run typecheck` (`tsc --noEmit`): **PASS**
- `npm --prefix frontend run build` (`next build`): **PASS — 13/13 routes built cleanly**
