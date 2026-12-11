# DocuMind — Production Authentication Fix Report

**Date:** 2026-12-11
**Frontend (Vercel):** https://docu-mind-eta-virid.vercel.app
**Backend (Railway):** https://documind-production-e8dabfec.up.railway.app
**Repository:** https://github.com/balaji7660/DocuMind (branch `main`)
**Fix commit:** `9572c94` — *feat(auth): route browser API calls through Next.js same-origin /api proxy with BACKEND_ORIGIN and first-party SameSite=Lax cookies*

> No passwords, cookie values, JWTs, or API keys appear in this report. Every `Set-Cookie` value was redacted before it was logged. Production data was not reset or deleted. The only data created was one temporary QA account, and its test document was permanently deleted afterwards.

---

## 1. Root Cause

The frontend (`*.vercel.app`) and backend (`*.up.railway.app`) are on **different sites**. Both domains are on the Public Suffix List, so they never count as same-site.

- `frontend/lib/api.ts` sent requests straight from the browser to Railway via `NEXT_PUBLIC_API_URL`, which was baked into the client bundle. That made `documind_session` and `documind_csrf` third-party cookies, scoped to the Railway host.
- With `SameSite=Lax`, the browser does not send those cookies on cross-site `fetch`/`XHR`. Registration and login returned success, but every later protected call (`/api/auth/me`, `/api/documents`, `/api/conversations`) arrived without a session cookie. The backend then returned `401 Authentication required. Please sign in.`
- Confirmed in a real Chromium session before this fix: register returned `201`, the browser stored **zero** DocuMind cookies, the dashboard showed seven `401` responses, and a reload redirected to `/login`.
- An earlier interim fix (`7369b7f`) switched to `SameSite=None; Secure; Partitioned`. That worked in Chromium, but it relies on third-party cookies. Safari ITP, and browsers that block third-party cookies, can still drop them. It also needed `Cross-Origin-Resource-Policy: cross-origin`. **This fix replaces that approach.**

## 2. Implementation (Same-Origin Proxy)

| File | Change |
|---|---|
| `frontend/next.config.ts` | Added `rewrites()` to proxy `/api/:path*` to `${BACKEND_ORIGIN}/api/:path*` on the server side. Added `Cache-Control: private, no-store` and `Pragma: no-cache` headers for `/api/:path*`. The destination comes from `BACKEND_ORIGIN`, with a fallback to the existing `NEXT_PUBLIC_API_URL` and then `http://localhost:4000`. |
| `frontend/lib/api.ts` | `API_BASE = ''`, so every browser call uses a relative same-origin `/api/...` path (fetch, XHR upload, PDF preview, health, CSRF). Added `cache: 'no-store'` to API fetches. CSRF double-submit logic is unchanged. |
| `backend/src/config/env.ts` | The cookie `SameSite` default is back to **`lax`** (it can still be overridden with `COOKIE_SAME_SITE`). `Partitioned` now applies only if `none` is chosen explicitly. |
| `backend/src/app.ts` | Restored `Cross-Origin-Resource-Policy: same-site`. Cross-origin CORP is no longer needed because the browser only talks to Vercel. |
| `frontend/Dockerfile`, `docker-compose.yml` | Docker builds now set server-side `BACKEND_ORIGIN=http://backend:4000` instead of a public browser URL. |
| `.env.example` | Documents `BACKEND_ORIGIN` and `COOKIE_SAME_SITE=lax`. |

**What the proxy preserves:** Next.js rewrites forward the HTTP method, path, query string, request headers (including `Cookie` and `X-CSRF-Token`), body, status code, response body, and all `Set-Cookie` headers. The backend never sets a `Domain` attribute, so the browser stores the forwarded cookies as host-only cookies on the Vercel domain (verified below).

### Environment variables

| Where | Variable | Value / note |
|---|---|---|
| Vercel (server-side, **not** `NEXT_PUBLIC`) | `BACKEND_ORIGIN` | `https://documind-production-e8dabfec.up.railway.app` |
| Vercel | `NEXT_PUBLIC_API_URL` | No longer used by the browser bundle. Kept only as a build-time fallback for the rewrite destination, and can be removed once `BACKEND_ORIGIN` is set. |
| Railway | `NODE_ENV=production`, `COOKIE_SECURE=true` (or default), `COOKIE_SAME_SITE` unset or `lax`, `FRONTEND_URL=https://docu-mind-eta-virid.vercel.app` | The live cookie attributes confirm `Secure; SameSite=Lax`. |

> I don't have access to the Vercel or Railway dashboards, so I could not read those environment variables directly. What the live deployment shows: the rewrite destination resolves to Railway correctly (proxied `/api/health` returns the backend's JSON), and the Railway URL no longer appears in any browser JS chunk. If `BACKEND_ORIGIN` is not yet set in Vercel, the build is using the `NEXT_PUBLIC_API_URL` fallback. Set `BACKEND_ORIGIN` in Vercel so the configuration is explicit.

## 3. Pre-Deployment Verification (local)

| Check | Result |
|---|---|
| `npm --prefix backend run typecheck` | PASS |
| `npm --prefix backend run build` | PASS |
| `npm --prefix backend test` | PASS — 9/9 files, 58/58 tests (including the auth, CSRF, and cookie tests) |
| `npm --prefix frontend run typecheck` | PASS |
| `npm --prefix frontend run build` | PASS — 13/13 routes |

## 4. Deployment

- Pushed `81709f6..9572c94` to `origin/main` as a normal fast-forward push (no force push).
- Vercel and Railway auto-deployed from `main`. Live probes confirmed the new build on both (see section 5A).

## 5. Live Production Test Results

### A. Infrastructure probes
| Check | Result |
|---|---|
| `GET https://docu-mind-eta-virid.vercel.app/api/health` (through the proxy) | `200`, `{"status":"ok", "database":"connected", "pgvector":"enabled", "geminiConfigured":true}`, `Cache-Control: private, no-store` |
| `GET /api/auth/csrf` through the proxy | `200`, `X-CSRF-Token` header present, `Set-Cookie: documind_csrf=[REDACTED]; Path=/; Secure; SameSite=Lax` (no `Domain`) |
| Railway direct | `CORP: same-site`, cookies `Secure; SameSite=Lax` |
| Browser JS bundle | Railway URL **not present** in any of the 8 compiled chunks scanned |

### B. Live Chromium E2E (Playwright) with a dedicated QA account
| # | Step | Result | Evidence |
|---|---|---|---|
| 1 | Register | **PASS** | `POST /api/auth/register` returned `201` and redirected to `/dashboard` |
| 2 | Server issues auth cookie | **PASS** | `Set-Cookie: documind_session=[REDACTED]; Path=/; HttpOnly; Secure; SameSite=Lax` |
| 3 | Browser stores cookie for the Vercel domain | **PASS** | `documind_session` (domain `docu-mind-eta-virid.vercel.app`, HttpOnly, Secure, Lax) and `documind_csrf` (same domain, not HttpOnly, Secure, Lax) |
| 4–5 | `GET /api/auth/me` | **PASS** | `200`, email matches, no `passwordHash` field in the response |
| 6–7 | Hard refresh of `/dashboard` | **PASS** | Stayed on `/dashboard` with no "Authentication required" message |
| — | Upload + RAG through the proxy | **PASS** | PDF reached `Completed`. The answer included "48,500" and a citation to the uploaded file was visible. |
| — | QA document cleanup | **PASS** | `DELETE` returned `200`; a later `GET` returned `404` |
| 8 | Logout | **PASS** | `POST /api/auth/logout` returned `200`; `documind_session` was removed from the browser |
| 9 | Protected endpoints after logout | **PASS** | `/api/auth/me` `401`, `/api/documents` `401`, `/api/conversations` `401` |
| 10 | Login again and refresh | **PASS** | `POST /api/auth/login` `200`; still on `/dashboard` after refresh; `/api/auth/me` `200` |
| — | Invalid password | **PASS** | `401` |
| 11 | CSRF protection | **PASS** | Mutation with no `X-CSRF-Token`: `403 CSRF_INVALID`. Mutation with a wrong token: `403 CSRF_INVALID`. Mutation with a valid token: `201`. The session cookie can't be read from JS; the CSRF cookie can, as the double-submit design requires. |

### C. Network log review
- **Direct browser-to-Railway requests: 0.** All traffic went to `docu-mind-eta-virid.vercel.app/api/*`.
- Unhandled page errors: **0**.
- Every 4xx response seen was expected:
  - `401` on `/api/auth/me` before registering and after logout.
  - The two deliberate CSRF-negative `403`s.
  - The deliberate `404` after deletion.
  - The deliberate invalid-password `401`.
- **Railway server logs:** I don't have access to the Railway dashboard or CLI, so I could not read server logs. Server-side behaviour was checked through HTTP status codes and response bodies only.

## 6. Security Notes
- Auth cookies are now **first-party, HttpOnly, Secure, SameSite=Lax**, with no third-party cookie dependency. This works with Safari ITP and with browsers that block third-party cookies.
- CSRF double-submit validation is unchanged and was confirmed live.
- Backend CORS still allows only the configured frontend origin. The proxy makes server-to-server requests, so the browser never makes a cross-origin call.
- `BACKEND_ORIGIN` is server-side only and is not exposed to the client bundle.
- Authenticated API responses carry `Cache-Control: private, no-store` from both the backend and the Next.js header rule.

## 7. Remaining Items
1. **Set `BACKEND_ORIGIN` explicitly in Vercel** (Production environment) and redeploy. After that, `NEXT_PUBLIC_API_URL` can be removed from Vercel.
2. **Railway persistent volume:** make sure a volume is mounted at `STORAGE_DIR` so original PDFs (used by the preview) survive redeploys.
3. **QA account:** one temporary account `prod_authfix_*@documind-audit.test` remains, with no documents. It can be removed by an admin if wanted.
4. `FINAL_PRODUCTION_TEST_REPORT.md` describes the earlier `SameSite=None` interim fix. That fix is superseded by this report.
