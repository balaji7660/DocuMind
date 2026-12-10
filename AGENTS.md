# AGENTS.md — AI Development Instructions for DocuMind

This repository uses strict engineering standards for AI-assisted and human development. Follow these rules whenever modifying or extending DocuMind.

## 1. Architecture & Layering Rules
- **Strict TypeScript** across both `frontend/` and `backend/` (`strict: true`). Never silence errors with `any` or `@ts-ignore`.
- **Separation of Concerns**:
  - `backend/src/routes/` — Express route wiring and middleware only.
  - `backend/src/controllers/` — HTTP request parsing (via Zod), status codes, and response formatting only.
  - `backend/src/services/` — Business logic. Keep AI provider logic strictly isolated in `gemini.service.ts` and `embedding.service.ts`.
  - `backend/src/repositories/` — All PostgreSQL / Prisma / `pgvector` SQL access.
- **No Mocked Production Fallbacks**: Never return fabricated AI responses or fake citations when Gemini is unconfigured, unavailable, or rate-limited. Surface explicit, actionable error responses.

## 2. Security & Multi-Tenant Invariants (Non-Negotiable)
- **Never trust frontend-supplied user IDs.** Always derive `userId` from `req.user.id` populated by the HTTP-only JWT cookie middleware.
- **Tenant Isolation**: Every document, chunk, conversation, and message query MUST include a `user_id = req.user.id` predicate.
- **Active-Version Isolation**: Vector retrieval MUST filter `d.is_active = true AND d.status = 'COMPLETED'`. Never retrieve chunks from superseded or failed document versions.
- **CSRF Protection**: All cookie-authenticated `POST`, `PUT`, `PATCH`, and `DELETE` requests must validate the double-submit `X-CSRF-Token` header against the `documind_csrf` cookie.
- **Upload Safety**: Validate PDF extension, MIME type, `%PDF-` magic bytes, and structural parseability. Store files outside static directories using randomized UUID filenames with canonical path traversal checks.
- **Prompt Injection Defense**: Wrap all retrieved document text inside `<DOCUMENT_EXCERPT>` tags and instruct the LLM to treat document text strictly as untrusted reference material.

## 3. Verification Checklist Before Committing
1. Run `npm --prefix backend run typecheck` and `npm --prefix backend run build`.
2. Run `npm --prefix backend test` and confirm all Vitest + Supertest suites pass.
3. Run `npm --prefix frontend run typecheck` and `npm --prefix frontend run build` (must succeed without build-time network dependencies).
4. Never commit `.env` files, API keys, or uploaded PDFs in `backend/storage/`.
