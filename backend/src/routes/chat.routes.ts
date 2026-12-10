import { Router, type RequestHandler } from 'express';
import type { ChatController } from '../controllers/chat.controller.js';
import { chatRateLimiter } from '../middleware/rateLimit.middleware.js';

export function createChatRoutes(
  controller: ChatController,
  requireAuth: RequestHandler
): Router {
  const router = Router();

  router.use(requireAuth);
  router.post('/', chatRateLimiter, controller.ask);

  return router;
}
