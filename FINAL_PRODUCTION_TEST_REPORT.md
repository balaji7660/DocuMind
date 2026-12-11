# DocuMind — Final Production Integration Audit & Test Report

**Audit Date:** 2026-12-11  
**Frontend URL (Vercel):** https://docu-mind-eta-virid.vercel.app  
**Backend URL (Railway):** https://documind-production-e8dabfec.up.railway.app  
**Health Endpoint:** https://documind-production-e8dabfec.up.railway.app/api/health  
**GitHub Repository:** https://github.com/balaji7660/DocuMind.git  
**Production Database:** Railway PostgreSQL with `pgvector 0.8.7`  
**Verified Production Commit:** `7369b7f` (pushed to `origin/main` and verified live on Railway & Vercel)

> **Security Note:** No database credentials, JWT secrets, Gemini API keys, or session cookie values are logged or included in this report. Production user data was never modified or reset; all tests used dedicated temporary QA accounts and cleaned up their own test documents.

---

## Executive Summary

During the initial live production audit, **two critical cross-site integration defects** were caught in a real Chromium browser between `vercel.app` and `up.railway.app`:
1. Production session and CSRF cookies were issued with `SameSite=Lax`, causing browsers to drop cookies on cross-site `fetch`/`XHR` calls (resulting in immediate `401 Unauthorized` errors on `/dashboard` after registration/login and session loss on page reload).
2. Helmet emitted `Cross-Origin-Resource-Policy: same-site`, which blocks cross-site binary PDF preview responses between Vercel and Railway.

Both issues (plus XHR upload CSRF auto-retry hardening in `frontend/lib/api.ts`) were fixed, reviewed, verified across backend/frontend builds and 58 Vitest tests, deployed via commit `7369b7f`, and **re-verified live** across both direct API tests and a complete end-to-end Chromium Playwright browser run against the live production URLs.

| Audit Requirement | Initial Live Result | Post-Fix Live Result |
|---|---|---|
| 1. Frontend production API URL | **PASS** (`documind-production-e8dabfec.up.railway.app` in Vercel chunks, no `localhost:4000` fallback) | **PASS** |
| 2. Backend CORS origin restriction + credentials | **PASS** (`https://docu-mind-eta-virid.vercel.app` allowed with `credentials: true`; unauthorized origins rejected with `allowOrigin: null`) | **PASS** |
| 3. Cross-site auth cookie (`SameSite`, `Secure`, `HttpOnly`, `Partitioned`) | **FAIL** (`SameSite=Lax` rejected by Chromium cross-site; `cookiesStoredForRailway: []`) | **PASS** (`HttpOnly; Secure; Partitioned; SameSite=None` verified in Chromium & headers) |
| 4. CSRF token handling & `credentials: 'include'` | **FAIL in browser** (cross-site `documind_csrf` cookie dropped under `SameSite=Lax`) | **PASS** (`X-CSRF-Token` exposed header + `SameSite=None; Secure; Partitioned` cookie + fetch/XHR auto-retry) |
| 5. Production environment configuration (redacted) | **PASS** (`database: connected`, `pgvector: enabled`, `geminiConfigured: true`) | **PASS** |
| 6. Registration, login, reload session persistence, logout | **FAIL in browser** (`dashboardStayedAuthenticatedAfterReload: false`, redirected to `/login`) | **PASS** (Chromium persisted session across hard reload, logout cleared cookie, re-login persisted) |
| 7. PDF upload, processing, Gemini embeddings & vector search | **PASS (API)** / Blocked in browser by Bug #1 | **PASS (API + live Vercel browser)** (`Completed`, 2 pages, 2 chunks, `pgvector 0.8.7`) |
| 8. AI grounded answers & page citations | **PASS (API)** / Blocked in browser by Bug #1 | **PASS (API + live Vercel browser)** (`99.97%` & `15 days` with filename + page citations; honest abstention on unsupported question) |
| 9. Cross-user multi-tenant isolation | **PASS** (User B received `404` on GET, `/file`, DELETE, and `0` leaked facts/citations in chat) | **PASS** |
| 10. Permanent document deletion (file + embeddings) | **PASS (API)** | **PASS (API + live Vercel UI)** (`404` on GET & `/file` post-delete, `0` retrievable facts/citations) |
| 11. Browser console, CORP & network errors | **FAIL** (7× `401` errors post-register; `CORP: same-site`) | **PASS** (`0` post-auth API failures, `0` `pageErrors`, `GET /file` → `200`, `CORP: cross-origin`) |

---

## 1. Infrastructure, CORS & Header Verification

Verified live against `https://documind-production-e8dabfec.up.railway.app` and `https://docu-mind-eta-virid.vercel.app`:

- **Backend Health (`GET /api/health`):** `200 OK`
  - `services.database`: `"connected"`
  - `services.pgvector`: `"enabled"`
  - `services.geminiConfigured`: `true`
  - `Cache-Control`: `private, no-store`
- **CORS Preflight (`OPTIONS /api/auth/login`):**
  - From `Origin: https://docu-mind-eta-virid.vercel.app`: `204 No Content`, `Access-Control-Allow-Origin: https://docu-mind-eta-virid.vercel.app`, `Access-Control-Allow-Credentials: true`, `Access-Control-Allow-Headers: Content-Type,X-CSRF-Token`, `Access-Control-Expose-Headers: X-CSRF-Token`.
  - From `Origin: https://evil-attacker.example`: `Access-Control-Allow-Origin: null`, `Access-Control-Allow-Credentials: null` (rejected).
- **Frontend Compiled Bundle Check (Vercel):**
  - Scanned 10 compiled Next.js JS chunks from `/` and `/login`.
  - Confirmed `https://documind-production-e8dabfec.up.railway.app` is baked into the production bundle (`foundLocalhostFallbackInBundle: false`).
- **Post-Fix Live Security Headers & Cookie Attributes (`commit 7369b7f`):**
  - `Cross-Origin-Resource-Policy`: `cross-origin` (protected by strict CORS origin allowlist + HttpOnly JWT + CSRF)
  - `documind_session`: `HttpOnly; Secure; Partitioned; SameSite=None; Path=/; Max-Age=604800`
  - `documind_csrf`: `Secure; Partitioned; SameSite=None; Path=/; Max-Age=604800`

---

## 2. Issues Discovered & Fixes Applied (`7369b7f`)

1. **Cross-Site Cookie Rejection (`SameSite=Lax` → `SameSite=None; Secure; Partitioned`)**:
   - **Root Cause:** `vercel.app` and `up.railway.app` are different sites. `backend/src/middleware/auth.middleware.ts` and `backend/src/middleware/csrf.middleware.ts` hardcoded `sameSite: 'lax'`, causing Chromium to reject both cookies during cross-site `fetch()` requests from Vercel to Railway.
   - **Fix:** Added `COOKIE_SAME_SITE` support to `backend/src/config/env.ts` (auto-defaulting to `'none'` with enforced `secure: true` and CHIPS `partitioned: true` when `NODE_ENV=production && cookieSecure`, while preserving `'lax'` for local HTTP dev/Docker). Applied identically to `setSessionCookie`, `clearSessionCookie`, and `ensureCsrfCookie`.
2. **Cross-Origin Resource Policy Blocking Cross-Site PDF Preview (`same-site` → `cross-origin`)**:
   - **Root Cause:** `helmet({ crossOriginResourcePolicy: { policy: 'same-site' } })` in `backend/src/app.ts` emitted `CORP: same-site` across Vercel and Railway.
   - **Fix:** Updated to `crossOriginResourcePolicy: { policy: 'cross-origin' }` while maintaining strict CORS origin allowlisting, `Cache-Control: private, no-store`, JWT authentication, and CSRF enforcement.
3. **Upload XHR CSRF Token Recovery**:
   - **Fix:** Updated `uploadWithProgress` in `frontend/lib/api.ts` to read `X-CSRF-Token` response headers and automatically refresh + retry once on `403 CSRF_INVALID`, matching `request()`.

### Pre-Redeploy Verification Results
- `npm --prefix backend run typecheck` (`tsc --noEmit`): **PASS**
- `npm --prefix backend run build` (`tsc -p tsconfig.json`): **PASS**
- `npm --prefix backend test` (`vitest run`): **PASS — 9/9 test files, 58/58 tests**
- `npm --prefix frontend run typecheck` (`tsc --noEmit`): **PASS**
- `npm --prefix frontend run build` (`next build`): **PASS — 13/13 routes built cleanly**

---

## 3. Live Production Test Results

### A. Live Railway Backend API E2E (Auth, RAG, Multi-Tenant Isolation, Permanent Deletion)
Executed against `https://documind-production-e8dabfec.up.railway.app` with dedicated QA accounts (`prod_qa_a_*` and `prod_qa_b_*`):

- **Register (`POST /api/auth/register`)**: `201 Created`, user created, `csrfToken` returned in body & header.
- **Session Persistence (`GET /api/auth/me`)**: `200 OK`, email matched.
- **Logout & Re-login**: `POST /api/auth/logout` → `200`, `GET /api/auth/me` → `401`, `POST /api/auth/login` → `200`, `GET /api/auth/me` → `200`.
- **PDF Upload & Pipeline (`prod-audit-policy-2026.pdf`, 2 pages)**: `POST /api/documents/upload` → `201`, processed to `status: "COMPLETED"`, `isActive: true`, `pageCount: 2`, `chunkCount: 2`.
- **Grounded RAG + Citations (`POST /api/chat`)**: `200 OK`
  - Answer accurately stated **`99.98 percent monthly uptime guaranteed`** and **`21-day payment grace period`**.
  - Returned **2 verified citations**: `prod-audit-policy-2026.pdf` Page 2 (similarity `0.711`) and Page 1 (similarity `0.679`).
- **Unsupported Question (`POST /api/chat`)**: `200 OK`, honest abstention (*"The information regarding the office Wi-Fi password could not be found in the uploaded documents."*), `0` citations.
- **Multi-Tenant Isolation (User B targeting User A's document)**:
  - `GET /api/documents/:id` → `404`
  - `GET /api/documents/:id/file` → `404`
  - `DELETE /api/documents/:id` → `404`
  - `POST /api/chat` asking about User A's SLA → `0` leaked facts (`mentions9998: false`), `0` citations.
- **Permanent Document Deletion (Owner User A)**:
  - `DELETE /api/documents/:id` → `200`
  - Subsequent `GET /api/documents/:id` → `404`
  - Subsequent `GET /api/documents/:id/file` → `404`
  - Subsequent `POST /api/chat` → `0` leaked facts, `0` citations (embeddings removed).

### B. Post-Fix Live Browser E2E on Vercel ↔ Railway (Playwright Chromium)
Executed live in real headless Chromium on `https://docu-mind-eta-virid.vercel.app` after commit `7369b7f` deployed to Railway:

| Live Browser Step | Result | Observed Evidence |
|---|---|---|
| Landing page (`/`) | **PASS** | Rendered `"Your Documents"` hero |
| Registration (`/register`) → `/dashboard` | **PASS** | Redirected to `/dashboard`; Chromium stored `documind_session` (`HttpOnly`, `Secure`, `SameSite=None`) and `documind_csrf` (`Secure`, `SameSite=None`) for Railway |
| Hard Reload `/dashboard` | **PASS** | Stayed authenticated on `/dashboard` (`0` `401` errors) |
| PDF Upload (`/documents`, 2-page `prod-browser-sla-*.pdf`) | **PASS** | XHR upload with `withCredentials` + `X-CSRF-Token` succeeded; status reached `Completed` |
| Cross-Origin PDF Preview (`GET /api/documents/:id/file`) | **PASS** | Returned `200 OK` across Vercel ↔ Railway without CORP errors |
| AI Chat & Citations (`/chat`) | **PASS** | Grounded answer displayed `99.97%` uptime & `15` calendar days refund window with visible `prod-browser-sla-*.pdf` + Page 1/2 citations |
| Document Deletion via UI (`/documents` modal) | **PASS** | Document removed cleanly from document table and backend |
| Logout & Session Revocation | **PASS** | Redirected out of dashboard; revisiting `/dashboard` redirected to `/login` |
| Re-Login & Hard Reload (`/login` → `/dashboard`) | **PASS** | Re-authenticated and stayed logged in across full reload |
| Post-Auth API Failures / Runtime `pageErrors` | **PASS** | `0` post-auth API errors, `0` unhandled page errors |

---

## 4. Remaining Operational Notes & Recommendations

1. **Safari ITP (Intelligent Tracking Prevention) Cross-Site Cookie Behavior**:
   - Setting `SameSite=None; Secure; Partitioned` (CHIPS) resolves cross-site cookie blocking across Chrome, Edge, Firefox, and Chrome Incognito.
   - Safari with strict "Prevent Cross-Site Tracking" enabled may still block third-party cookies between `vercel.app` and `up.railway.app`. For 100% first-party cookie compatibility in Safari as well, the recommended production topology is either:
     - Mounting both frontend and API under subdomains of one custom root domain (e.g. `app.yourdomain.com` + `api.yourdomain.com`), **or**
     - Proxying `/api/:path*` through Next.js `rewrites()` on Vercel so the browser talks strictly same-origin.
2. **Railway Persistent Storage Volume**:
   - Ensure a persistent Railway volume is mounted to `STORAGE_DIR` (e.g. `/app/storage`) so uploaded PDF originals used for the PDF preview viewer persist across container restarts/redeploys (database metadata and `pgvector` embeddings already persist in Railway PostgreSQL).
3. **Temporary QA Accounts**:
   - The 4 dedicated QA test accounts (`prod_qa_*@documind-audit.test`, `prod_pw_*@documind-audit.test`, `prod_e2e_final_*@documind-audit.test`) have zero remaining documents (all uploaded QA PDFs were permanently deleted via `DELETE /api/documents/:id`). No production user accounts or data were modified.
