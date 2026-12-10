import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import type { UserRepository } from '../repositories/interfaces.js';
import { UnauthorizedError } from '../utils/errors.js';

export const SESSION_COOKIE_NAME = 'documind_session';

export interface SessionPayload {
  sub: string;
  email: string;
}

export function signSessionToken(payload: SessionPayload): string {
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
    algorithm: 'HS256',
  });
}

export function verifySessionToken(token: string): SessionPayload {
  const decoded = jwt.verify(token, env.JWT_SECRET, {
    algorithms: ['HS256'],
  });
  if (typeof decoded !== 'object' || decoded === null || typeof decoded.sub !== 'string') {
    throw new UnauthorizedError('Invalid session token', 'INVALID_SESSION');
  }
  return {
    sub: decoded.sub,
    email: String(decoded.email ?? ''),
  };
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: 'lax',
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
        throw new UnauthorizedError('Your session has expired. Please sign in again.', 'SESSION_EXPIRED');
      }

      const user = await userRepo.findById(payload.sub);
      if (!user) {
        throw new UnauthorizedError('Session user no longer exists.', 'USER_NOT_FOUND');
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
