import type { NextFunction, Request, Response } from 'express';
import type { ConversationRepository } from '../repositories/interfaces.js';
import type { RagService } from '../services/rag.service.js';
import { NotFoundError, UnauthorizedError } from '../utils/errors.js';
import {
  chatRequestSchema,
  createConversationSchema,
  renameConversationSchema,
} from '../validators/chat.validator.js';
import { uuidParamSchema } from '../validators/document.validator.js';

export class ChatController {
  constructor(
    private readonly ragService: RagService,
    private readonly conversationRepo: ConversationRepository
  ) {}

  ask = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) throw new UnauthorizedError();
      const input = chatRequestSchema.parse(req.body);
      const result = await this.ragService.askQuestion({
        userId: req.user.id,
        question: input.question,
        conversationId: input.conversationId,
        documentIds: input.documentIds,
      });

      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  listConversations = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) throw new UnauthorizedError();
      const conversations = await this.conversationRepo.listForUser(req.user.id);
      res.status(200).json({ conversations });
    } catch (error) {
      next(error);
    }
  };

  createConversation = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) throw new UnauthorizedError();
      const input = createConversationSchema.parse(req.body ?? {});
      const conversation = await this.conversationRepo.create(req.user.id, input.title);
      res.status(201).json({ conversation });
    } catch (error) {
      next(error);
    }
  };

  getConversation = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) throw new UnauthorizedError();
      const { id } = uuidParamSchema.parse(req.params);
      const conversation = await this.conversationRepo.findByIdForUser(id, req.user.id);
      if (!conversation) {
        throw new NotFoundError('Conversation not found.');
      }

      const messages = await this.conversationRepo.getMessages(conversation.id, req.user.id);
      res.status(200).json({ conversation, messages });
    } catch (error) {
      next(error);
    }
  };

  renameConversation = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) throw new UnauthorizedError();
      const { id } = uuidParamSchema.parse(req.params);
      const input = renameConversationSchema.parse(req.body);
      const conversation = await this.conversationRepo.updateTitle(id, req.user.id, input.title);
      if (!conversation) {
        throw new NotFoundError('Conversation not found.');
      }
      res.status(200).json({ conversation });
    } catch (error) {
      next(error);
    }
  };

  deleteConversation = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) throw new UnauthorizedError();
      const { id } = uuidParamSchema.parse(req.params);
      const deleted = await this.conversationRepo.deleteForUser(id, req.user.id);
      if (!deleted) {
        throw new NotFoundError('Conversation not found.');
      }

      res.status(200).json({ message: 'Conversation deleted successfully.' });
    } catch (error) {
      next(error);
    }
  };
}
