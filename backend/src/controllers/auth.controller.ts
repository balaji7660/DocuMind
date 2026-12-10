import type { NextFunction, Request, Response } from 'express';
import {
  clearSessionCookie,
  computePasswordVersion,
  setSessionCookie,
  signSessionToken,
} from '../middleware/auth.middleware.js';
import { ensureCsrfCookie } from '../middleware/csrf.middleware.js';
import type { AuthService } from '../services/auth.service.js';
import { UnauthorizedError } from '../utils/errors.js';
import {
  changePasswordSchema,
  loginSchema,
  registerSchema,
  updateProfileSchema,
} from '../validators/auth.validator.js';

export class AuthController {
  constructor(private readonly authService: AuthService) {}

  register = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const input = registerSchema.parse(req.body);
      const { user, passwordHash } = await this.authService.register(input);
      const token = signSessionToken({
        sub: user.id,
        email: user.email,
        pwdv: computePasswordVersion(passwordHash),
      });
      setSessionCookie(res, token);
      const csrfToken = ensureCsrfCookie(req, res);

      res.status(201).json({
        user,
        csrfToken,
      });
    } catch (error) {
      next(error);
    }
  };

  login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const input = loginSchema.parse(req.body);
      const { user, passwordHash } = await this.authService.login(input);
      const token = signSessionToken({
        sub: user.id,
        email: user.email,
        pwdv: computePasswordVersion(passwordHash),
      });
      setSessionCookie(res, token);
      const csrfToken = ensureCsrfCookie(req, res);

      res.status(200).json({
        user,
        csrfToken,
      });
    } catch (error) {
      next(error);
    }
  };

  logout = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      clearSessionCookie(res);
      res.status(200).json({ message: 'Signed out successfully.' });
    } catch (error) {
      next(error);
    }
  };

  me = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError();
      }
      const user = await this.authService.getCurrentUser(req.user.id);
      const csrfToken = ensureCsrfCookie(req, res);

      res.status(200).json({
        user,
        csrfToken,
      });
    } catch (error) {
      next(error);
    }
  };

  csrf = async (req: Request, res: Response): Promise<void> => {
    const csrfToken = ensureCsrfCookie(req, res);
    res.status(200).json({ csrfToken });
  };

  updateProfile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) throw new UnauthorizedError();
      const input = updateProfileSchema.parse(req.body);
      const user = await this.authService.updateProfile(req.user.id, input);
      res.status(200).json({ user });
    } catch (error) {
      next(error);
    }
  };

  changePassword = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) throw new UnauthorizedError();
      const input = changePasswordSchema.parse(req.body);
      const { newPasswordHash, email } = await this.authService.changePassword(req.user.id, input);
      // Issue a fresh session token bound to the new password hash (revokes all older tokens)
      const freshToken = signSessionToken({
        sub: req.user.id,
        email,
        pwdv: computePasswordVersion(newPasswordHash),
      });
      setSessionCookie(res, freshToken);
      res.status(200).json({ message: 'Password updated successfully.' });
    } catch (error) {
      next(error);
    }
  };
}
