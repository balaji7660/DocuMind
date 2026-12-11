import dotenv from 'dotenv';
import path from 'node:path';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '..', '.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  FRONTEND_URL: z.string().min(1).default('http://localhost:3000'),

  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgresql://documind:documind_dev_password@localhost:5432/documind?schema=public'),

  JWT_SECRET: z
    .string()
    .min(16, 'JWT_SECRET must be at least 16 characters')
    .default('dev-only-jwt-secret-change-in-production-32chars'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  COOKIE_SAME_SITE: z.enum(['lax', 'none', 'strict']).optional(),

  GEMINI_API_KEY: z.string().default(''),
  GEMINI_CHAT_MODEL: z.string().default('gemini-3.5-flash-lite'),
  GEMINI_EMBEDDING_MODEL: z.string().default('gemini-embedding-001'),
  EMBEDDING_DIMENSIONS: z.coerce.number().int().min(64).max(3072).default(768),
  GEMINI_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(3000).max(120000).default(30000),

  STORAGE_DIR: z.string().default('./storage'),
  MAX_FILE_SIZE_MB: z.coerce.number().min(1).max(100).default(20),
  CHUNK_TARGET_TOKENS: z.coerce.number().int().min(100).max(2000).default(800),
  CHUNK_OVERLAP_TOKENS: z.coerce.number().int().min(0).max(500).default(120),
  RAG_TOP_K: z.coerce.number().int().min(1).max(20).default(8),
  RAG_SIMILARITY_THRESHOLD: z.coerce.number().min(0).max(1).default(0.35),
  RAG_MAX_CONTEXT_TOKENS: z.coerce.number().int().min(500).max(32000).default(6000),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  throw new Error('Environment validation failed');
}

const allowedOrigins = parsed.data.FRONTEND_URL.split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);

if (
  parsed.data.NODE_ENV === 'production' &&
  parsed.data.JWT_SECRET === 'dev-only-jwt-secret-change-in-production-32chars'
) {
  console.warn(
    '[SECURITY WARNING] Running in production with the default JWT_SECRET. Set a strong random JWT_SECRET in your environment.'
  );
}

const resolvedCookieSecure =
  parsed.data.COOKIE_SECURE !== undefined
    ? parsed.data.COOKIE_SECURE
    : parsed.data.NODE_ENV === 'production';

// Retain SameSite=Lax by default for first-party / same-origin proxied deployments.
// Override with COOKIE_SAME_SITE=none only when deliberately calling cross-site without a proxy.
const cookieSameSite: 'lax' | 'none' | 'strict' = parsed.data.COOKIE_SAME_SITE ?? 'lax';

// Browsers reject SameSite=None without Secure; enforce Secure whenever SameSite=None
const cookieSecure = cookieSameSite === 'none' ? true : resolvedCookieSecure;
const cookiePartitioned = cookieSameSite === 'none';

export const env = {
  ...parsed.data,
  allowedOrigins,
  isProduction: parsed.data.NODE_ENV === 'production',
  isTest: parsed.data.NODE_ENV === 'test',
  cookieSecure,
  cookieSameSite,
  cookiePartitioned,
  maxFileSizeBytes: Math.round(parsed.data.MAX_FILE_SIZE_MB * 1024 * 1024),
  resolvedStorageDir: path.resolve(process.cwd(), parsed.data.STORAGE_DIR),
} as const;
