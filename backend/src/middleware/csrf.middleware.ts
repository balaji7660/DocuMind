import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import { ForbiddenError } from '../utils/errors.js';
import { SESSION_COOKIE_NAME } from './auth.middleware.js';

export const CSRF_COOKIE_NAME = 'documind_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const CSRF_EXEMPT_PATHS = new Set(['/api/auth/login', '/api/auth/register']);

export function generateCsrfToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function ensureCsrfCookie(req: Request, res: Response): string {
  const existing = req.cookies?.[CSRF_COOKIE_NAME];
  if (typeof existing === 'string' && existing.length >= 32) {
    res.setHeader('X-CSRF-Token', existing);
    return existing;
  }

  const token = generateCsrfToken();
  res.cookie(CSRF_COOKIE_NAME, token, {
    httpOnly: false,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    partitioned: env.cookiePartitioned,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  res.setHeader('X-CSRF-Token', token);
  return token;
}

/**
 * Double-submit CSRF protection for cookie-authenticated state-changing requests.
 */
export function csrfProtection(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  if (CSRF_EXEMPT_PATHS.has(req.path)) {
    next();
    return;
  }

  // Only enforce CSRF when a session cookie is present (prevents cross-site forged authenticated actions)
  const hasSessionCookie = Boolean(req.cookies?.[SESSION_COOKIE_NAME]);
  if (!hasSessionCookie) {
    next();
    return;
  }

  const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
  const headerToken = req.header(CSRF_HEADER_NAME);

  if (
    typeof cookieToken !== 'string' ||
    typeof headerToken !== 'string' ||
    cookieToken.length < 16 ||
    cookieToken.length !== headerToken.length
  ) {
    next(new ForbiddenError('Invalid or missing CSRF token.', 'CSRF_INVALID'));
    return;
  }

  const matches = crypto.timingSafeEqual(
    Buffer.from(cookieToken, 'utf8'),
    Buffer.from(headerToken, 'utf8')
  );

  if (!matches) {
    next(new ForbiddenError('Invalid or missing CSRF token.', 'CSRF_INVALID'));
    return;
  }

  next();
}
