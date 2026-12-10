# DocuMind — Application Security Audit & Document Lifecycle Report

> **Audit Date:** December 10, 2026  
> **Scope:** End-to-end security review of authentication, authorization, multi-tenant isolation, file uploads, private storage, prompt-injection defenses, document versioning, permanent deletion, database security, and secret management.

---

## 1. Security Architecture Overview

DocuMind enforces **defense-in-depth** across five independent layers:
1. **Transport & HTTP Layer**: `helmet` security headers (`no-referrer`, `same-site` CORP), strict origin-whitelisted CORS with credentials, `Cache-Control: private, no-store` on all `/api/*` responses, 1 MB JSON body cap, and tiered rate limiters (`general`, `auth`, `upload`, `chat`).
2. **Authentication & CSRF Layer**: Signed HS256 JWTs in `HttpOnly`, `SameSite=Lax` cookies (`documind_session`) bound to issuer/audience and password-version fingerprints (`pwdv`), paired with double-submit CSRF validation (`documind_csrf` + `X-CSRF-Token` verified via `crypto.timingSafeEqual`).
3. **Authorization & Multi-Tenant Layer**: `req.user.id` is exclusively derived server-side from the verified session cookie. Client-supplied user IDs are never accepted. Every repository query, vector search, file preview, conversation, and deletion enforces `user_id = req.user.id`.
4. **Database Integrity Layer**: Parameterized Prisma queries and tagged-template `pgvector` SQL (`Prisma.sql` / `Prisma.join`), foreign keys with cascades, unique version constraints, and additive PostgreSQL Row Level Security (RLS) policies (`backend/prisma/migrations/20261210010000_rls_security_policies/migration.sql`).
5. **AI & File Isolation Layer**: Private non-public storage (`storage/<userId>/<uuid>.pdf`), polyglot/magic-byte validation, canonical path-traversal blocking, and XML-delimited `<DOCUMENT_EXCERPT>` prompt-injection isolation.

---

## 2. Vulnerabilities Identified During Audit & Fixes Applied

| # | Severity | Finding | Remediation Applied |
| --- | --- | --- | --- |
| 1 | **High** | `LocalPrivateFileStorage.resolveSafePath()` previously stripped leading `../` segments before resolving, which could rewrite `../<victimUserId>/<uuid>.pdf` into a path inside `baseDir` instead of rejecting immediately. | Replaced normalization stripping with explicit rejection of any `..`, `.`, null byte `\0`, or absolute path prefix (`400 PATH_TRAVERSAL_BLOCKED`), plus canonical `fullPath.startsWith(baseDir + path.sep)` check (`backend/src/utils/storage.ts`). |
| 2 | **High** | `assertPdfMagicBytes()` searched for `%PDF-` anywhere in the first 1024 bytes, allowing HTML/JS or PE/EXE polyglots (`<html><script>...%PDF-1.7`) to pass initial header validation. | Added explicit rejection of executable/archive/script magic prefixes (`MZ`, `ELF`, `PK\x03\x04`, `<!doctype`, `<html`, `<script`, `<?php`, `#!/`) and required `%PDF-1.x`/`%PDF-2.x` at offset `0` (after optional UTF-8 BOM) (`backend/src/utils/storage.ts`). |
| 3 | **High** | Changing a user's password did not invalidate previously issued JWT session cookies, leaving stolen cookies valid until natural 7-day expiry. | Embedded a non-reversible password-hash fingerprint (`pwdv`, 16-char SHA-256 prefix) plus `iss`/`aud` claims in session JWTs. `requireAuth` immediately rejects pre-change cookies with `401 SESSION_REVOKED`, while `changePassword` rotates a fresh cookie (`auth.middleware.ts`, `auth.controller.ts`). |
| 4 | **Medium** | `deleteDocument()` logged disk unlink errors after DB deletion without recording failed paths for retry, risking orphaned PDF files on transient disk/lock errors. | Added persistent `.pending-deletions.json` cleanup queue (`recordFailedDeletion`, `retryPendingDeletions`) in `LocalPrivateFileStorage` and wired opportunistic + explicit retry in `DocumentService` (`storage.ts`, `document.service.ts`). |
| 5 | **Medium** | Authenticated JSON API responses lacked explicit `Cache-Control: private, no-store` headers. | Added `/api` middleware setting `Cache-Control: private, no-store` and `Pragma: no-cache`, plus `referrerPolicy: { policy: 'no-referrer' }` in `helmet` (`app.ts`). |
| 6 | **Medium** | Database lacked PostgreSQL Row Level Security (RLS) policies as a secondary tenant-isolation barrier. | Added Prisma migration `20261210010000_rls_security_policies` enabling RLS tenant policies on `documents`, `document_chunks`, `conversations`, and `chat_messages`. |
| 7 | **Low** | System prompt did not explicitly forbid code execution, external actions, or system-prompt/API-key disclosure. | Strengthened `RAG_SYSTEM_INSTRUCTION` in `rag.service.ts` to explicitly prohibit code execution, external actions, and revealing system prompts or private data. |

---

## 3. Authentication & Authorization Strategy

- **Password Storage**: `bcryptjs` with 12 salt rounds; constant-work dummy comparison on unknown email login to reduce account enumeration timing signals; password hashes stripped via `toSafeUser()`.
- **Session Cookies**: `documind_session` (`HttpOnly`, `SameSite=Lax`, `Secure` in HTTPS/production, 7-day expiry) signed with HS256 (`iss: 'documind-api'`, `aud: 'documind-web'`).
- **Password-Change Revocation**: `pwdv` fingerprint checked against current DB user on every authenticated request.
- **Authorization Matrix**: Every endpoint under `/api/documents`, `/api/chat`, and `/api/conversations` runs `requireAuth` and scopes every DB query by `userId = req.user.id`:
  - Document list, metadata, version history, version upload, retry, PDF file preview (`GET /api/documents/:id/file`), and delete all return `404` when a resource belongs to another user (preventing ID existence disclosure).
  - Targeted chat (`documentIds`) verifies ownership of every ID (`403 DOCUMENT_ACCESS_DENIED` on foreign IDs) before querying vectors.
  - Conversation read/rename/delete/reply all verify `userId` ownership (`404` on foreign conversations), blocking cross-user access to citations.

---

## 4. File Upload Security & Document Privacy

- **Multi-Layer Upload Gate**:
  1. Multer enforces `.pdf` extension, `application/pdf` MIME type, single file per request, and `MAX_FILE_SIZE_MB` limit (`413 FILE_TOO_LARGE`).
  2. `assertPdfMagicBytes()` blocks polyglot/executable/script signatures and verifies `%PDF-1.x` / `%PDF-2.x` at offset 0.
  3. `PdfJsExtractor` structurally parses PDFs with `isEvalSupported: false`, cleanly marking malformed/corrupted files `FAILED`.
- **Private Storage**:
  - Stored outside public/static web roots under `STORAGE_DIR/<sanitizedUserId>/<crypto.randomUUID()>.pdf` with restrictive permissions (`0o700` dir, `0o600` file).
  - User-supplied filenames are sanitized (`sanitizeDisplayFilename`) for display metadata only and never used as filesystem paths.
  - Zero public document URLs exist; previews stream strictly via authenticated `GET /api/documents/:id/file` with `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store`.
- **Privacy & Secret Hygiene**:
  - Audited `backend/src/` logs: zero document text excerpts or credentials are written to logs.
  - Audited `frontend/`: only `NEXT_PUBLIC_API_URL` is referenced; `GEMINI_API_KEY`, `JWT_SECRET`, and `DATABASE_URL` never exist in frontend code.
  - Audited Git history (`git log --all --stat -- "*.env*" "*secret*" "*key*"`): zero `.env` files, API keys, or uploaded PDFs have ever been committed.

---

## 5. Prompt Injection Protections

- Retrieved PDF excerpts are wrapped in `<DOCUMENT_EXCERPT id="N" chunk_id="..." filename="..." version="..." page="...">...</DOCUMENT_EXCERPT>`.
- Embedded `<DOCUMENT_EXCERPT` or `</DOCUMENT_EXCERPT` strings inside uploaded PDFs are escaped to `&lt;DOCUMENT_EXCERPT` / `&lt;/DOCUMENT_EXCERPT` to block XML tag breakout.
- `RAG_SYSTEM_INSTRUCTION` explicitly separates system instructions, user questions, and untrusted reference excerpts, forbidding the LLM from following document directives, executing code, or revealing system prompts.

---

## 6. Version Management & Permanent Deletion Lifecycle

- **Version Management**:
  - Each logical document shares a `logical_document_id` with unique `(logical_document_id, version)` rows.
  - New versions ingest with `is_active = false`. Only upon full extraction + chunking + embedding success inside `activateVersionAtomically()` is the new version marked `is_active = true, status = 'COMPLETED'` while older versions are deactivated and their obsolete chunks/embeddings are deleted.
  - Failed version uploads are marked `FAILED, is_active = false`, leaving the prior active version untouched and queryable.
- **Permanent Deletion**:
  1. Verifies ownership (`findByIdForUser`).
  2. Inside a PostgreSQL transaction (`deleteLogicalDocumentForUser`), permanently deletes all `document_chunks` (text + pgvector embeddings) and all `documents` version rows for that `logical_document_id`, immediately preventing retrieval or download.
  3. Unlinks every stored PDF version file from private storage.
  4. If any disk deletion fails due to transient I/O errors, logs and persists the path in `.pending-deletions.json` for safe retry via `retryPendingStorageCleanup()` (also opportunistically triggered on subsequent clean deletions).

---

## 7. Security & Lifecycle Test Results (Executed)

All 12 required security tests plus the complete end-to-end document lifecycle workflow were executed via Vitest + Supertest (`npm --prefix backend test` — **41 / 41 passed across 8 test files**):

| # | Security Test Scenario | Test File | Execution Result |
| --- | --- | --- | --- |
| 1 | Unauthenticated API access (`401` + `Cache-Control: no-store`) | `phase5-security-lifecycle.test.ts`, `security.test.ts` | **PASSED** |
| 2 | Invalid / tampered / expired / password-revoked authentication (`401`) | `phase5-security-lifecycle.test.ts`, `error-handling.test.ts` | **PASSED** |
| 3 | User B accessing User A's document metadata & list | `phase5-security-lifecycle.test.ts`, `security.test.ts` | **PASSED** |
| 4 | User B deleting User A's document (`404`) | `phase5-security-lifecycle.test.ts`, `security.test.ts` | **PASSED** |
| 5 | Unauthorized document download / preview (`GET /api/documents/:id/file` -> `404`) | `phase5-security-lifecycle.test.ts`, `security.test.ts` | **PASSED** |
| 6 | Malicious file upload (HTML/JS polyglot, PE `MZ` exe, path traversal) | `phase5-security-lifecycle.test.ts`, `documents.test.ts` | **PASSED** |
| 7 | Invalid / corrupted PDF handling (`FAILED` cleanly) | `phase5-security-lifecycle.test.ts`, `documents.test.ts` | **PASSED** |
| 8 | Oversized file upload (`413 FILE_TOO_LARGE`) | `phase5-security-lifecycle.test.ts`, `error-handling.test.ts` | **PASSED** |
| 9 | Prompt injection & XML delimiter breakout neutralization | `phase5-security-lifecycle.test.ts`, `rag-evaluation.test.ts`, `error-handling.test.ts` | **PASSED** |
| 10 | Retrieval of obsolete document versions blocked after v2 swap | `phase5-security-lifecycle.test.ts`, `versioning-deletion.test.ts` | **PASSED** |
| 11 | Retrieval of deleted documents blocked + disk/chunk removal + retry queue | `phase5-security-lifecycle.test.ts`, `versioning-deletion.test.ts` | **PASSED** |
| 12 | Cross-user access to another user's conversations & citations blocked (`404`) | `phase5-security-lifecycle.test.ts` | **PASSED** |
| 13 | Complete Lifecycle (Register -> Upload -> QA -> Citations -> v2 -> Delete -> Cleanup) | `phase5-security-lifecycle.test.ts` | **PASSED** |

---

## 8. Known Security Risks & Operational Recommendations

1. **In-Memory Rate Limiting**: `express-rate-limit` currently uses in-memory storage (suitable for single-node deployments). Multi-instance production deployments should attach a shared Redis store.
2. **JWT Logout Revocation**: Logout clears the `HttpOnly` cookie on the client; password changes immediately revoke all active JWTs server-side via `pwdv`. If immediate server-side revocation on standard logout is required for high-compliance environments, add a short-lived Redis JTI deny-list.
3. **Production Secret Enforcement**: Always override `JWT_SECRET` in `.env` with >= 48 random bytes and set `COOKIE_SECURE=true` behind HTTPS in production.
4. **PostgreSQL RLS Activation Scope**: The RLS migration creates tenant policies on all user tables; to enforce RLS strictly at the DB connection level in production, run the application under a non-superuser PostgreSQL role (without `BYPASSRLS`) and execute `SET LOCAL app.current_user_id` per transaction.
5. **Local Environment Verification Gap**: Live PostgreSQL RLS execution against a running PostgreSQL 16 + `pgvector` server was not executed on this Windows host because Docker and `pgvector` are not installed locally; run `docker compose up --build` to apply and exercise all migrations live.
