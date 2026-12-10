# AI-Assisted Development Notes & Real Defect Log

## Real Example of Incorrect AI-Generated Code Caught & Fixed

### Defect: Build-Time Network Dependency in `frontend/app/layout.tsx` (`next/font/google`)

**What was generated initially:**
When scaffolding the Next.js App Router root layout (`frontend/app/layout.tsx`), the generated code imported the `Inter` font using `next/font/google`:

```tsx
import { Inter } from 'next/font/google';
const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });
```

**How the issue was identified:**
After completing the frontend pages and passing `tsc --noEmit`, running the production build verification (`npm --prefix frontend run build`) inside our network-restricted sandbox environment failed during Webpack compilation:

```text
Failed to fetch font `Inter`: https://fonts.googleapis.com/css2?family=Inter:wght@100..900&display=swap
Please check your network connection.
Retrying 1/3... Retrying 2/3... Retrying 3/3...
`next/font` error: Failed to fetch `Inter` from Google Fonts.
```

**Why this mattered for production:**
Even though `next/font/google` works on a developer laptop with unrestricted internet, it breaks deterministic production Docker builds in restricted CI/CD pipelines, corporate proxies, or offline evaluation environments.

**How it was corrected:**
We removed the `next/font/google` build-time network fetch from `frontend/app/layout.tsx` and configured a clean, deterministic system geometric sans-serif font stack in `frontend/app/globals.css`. Re-running `npm --prefix frontend run build` immediately compiled all 12 static and dynamic routes cleanly in 24.5s with zero network calls required.

---

### Secondary Catch: Package Manifest Type & Module Alignment (`backend/package.json`)

**What was generated initially:**
The initial `backend/package.json` combined `"type": "commonjs"` and `"@types/express": "^5.0.1"` while installing `"express": "^4.21.2"` and `"pdfjs-dist": "^4.10.38"` alongside `"module": "NodeNext"` in `tsconfig.json`.

**How it was identified & corrected:**
Reviewing `backend/package.json` immediately after authoring it revealed two latent incompatibilities:
1. `@types/express@5` defines stricter return-type signatures that break compatibility with Express 4 middleware/routers.
2. `pdfjs-dist@4` distributes its Node-compatible legacy build as native ESM (`pdfjs-dist/legacy/build/pdf.mjs`), which integrates cleanly when the package uses `"type": "module"` with `NodeNext`.

We updated `backend/package.json` to `"type": "module"` and `"@types/express": "^4.17.21"` before running `npm install`, resulting in zero TypeScript errors across the entire backend codebase.
