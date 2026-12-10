import { z } from 'zod';

export const createConversationSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Title cannot be empty')
    .max(200, 'Title must be 200 characters or fewer')
    .optional(),
});

export const renameConversationSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Conversation title cannot be empty')
    .max(200, 'Conversation title must be 200 characters or fewer'),
});

export const chatRequestSchema = z.object({
  question: z
    .string()
    .trim()
    .min(1, 'Please enter a question')
    .max(4000, 'Question must be 4000 characters or fewer'),
  conversationId: z.string().uuid('Invalid conversation ID').optional(),
  documentIds: z
    .array(z.string().uuid('Invalid document ID'))
    .max(50, 'Cannot filter by more than 50 documents at once')
    .optional(),
});

export type CreateConversationInput = z.infer<typeof createConversationSchema>;
export type ChatRequestInput = z.infer<typeof chatRequestSchema>;
