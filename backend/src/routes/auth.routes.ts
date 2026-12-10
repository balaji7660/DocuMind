import { Router, type RequestHandler } from 'express';
import type { AuthController } from '../controllers/auth.controller.js';
import { authRateLimiter } from '../middleware/rateLimit.middleware.js';

export function createAuthRoutes(
  controller: AuthController,
  requireAuth: RequestHandler
): Router {
  const router = Router();

  router.get('/csrf', controller.csrf);
  router.post('/register', authRateLimiter, controller.register);
  router.post('/login', authRateLimiter, controller.login);
  router.post('/logout', controller.logout);
  router.get('/me', requireAuth, controller.me);
  router.patch('/me', requireAuth, controller.updateProfile);
  router.post('/change-password', requireAuth, authRateLimiter, controller.changePassword);

  return router;
}
