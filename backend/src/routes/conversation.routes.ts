import { Router, type RequestHandler } from 'express';
import type { ChatController } from '../controllers/chat.controller.js';

export function createConversationRoutes(
  controller: ChatController,
  requireAuth: RequestHandler
): Router {
  const router = Router();

  router.use(requireAuth);

  router.get('/', controller.listConversations);
  router.post('/', controller.createConversation);
  router.get('/:id', controller.getConversation);
  router.patch('/:id', controller.renameConversation);
  router.delete('/:id', controller.deleteConversation);

  return router;
}
