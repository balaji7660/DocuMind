import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import type { UserRepository } from '../repositories/interfaces.js';
import { UnauthorizedError } from '../utils/errors.js';

export const SESSION_COOKIE_NAME = 'documind_session';
const JWT_ISSUER = 'documind-api';
const JWT_AUDIENCE = 'documind-web';

export interface SessionPayload {
  sub: string;
  email: string;
  pwdv?: string;
}

/**
 * Derives a non-reversible fingerprint from the user's password hash.
 * Embedding this in the JWT ensures changing a password immediately revokes
 * all previously issued session cookies across devices.
 */
export function computePasswordVersion(passwordHash: string): string {
  return crypto.createHash('sha256').update(passwordHash).digest('hex').slice(0, 16);
}

export function signSessionToken(payload: SessionPayload): string {
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
    algorithm: 'HS256',
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  });
}

export function verifySessionToken(token: string): SessionPayload {
  const decoded = jwt.verify(token, env.JWT_SECRET, {
    algorithms: ['HS256'],
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  });
  if (typeof decoded !== 'object' || decoded === null || typeof decoded.sub !== 'string') {
    throw new UnauthorizedError('Invalid session token', 'INVALID_SESSION');
  }
  return {
    sub: decoded.sub,
    email: String(decoded.email ?? ''),
    pwdv: typeof decoded.pwdv === 'string' ? decoded.pwdv : undefined,
  };
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    partitioned: env.cookiePartitioned,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    partitioned: env.cookiePartitioned,
    path: '/',
  });
}

export function createAuthMiddleware(userRepo: UserRepository) {
  return async function requireAuth(
    req: Request,
    _res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const token = req.cookies?.[SESSION_COOKIE_NAME];
      if (!token || typeof token !== 'string') {
        throw new UnauthorizedError('Authentication required. Please sign in.');
      }

      let payload: SessionPayload;
      try {
        payload = verifySessionToken(token);
      } catch {
        throw new UnauthorizedError(
          'Your session has expired. Please sign in again.',
          'SESSION_EXPIRED'
        );
      }

      const user = await userRepo.findById(payload.sub);
      if (!user) {
        throw new UnauthorizedError('Session user no longer exists.', 'USER_NOT_FOUND');
      }

      // Immediately revoke sessions issued before a password change
      if (payload.pwdv) {
        const expectedPwdv = computePasswordVersion(user.passwordHash);
        if (payload.pwdv !== expectedPwdv) {
          throw new UnauthorizedError(
            'Your session is no longer valid because your password was changed. Please sign in again.',
            'SESSION_REVOKED'
          );
        }
      }

      req.user = {
        id: user.id,
        email: user.email,
        name: user.name,
      };
      next();
    } catch (error) {
      next(error);
    }
  };
}
