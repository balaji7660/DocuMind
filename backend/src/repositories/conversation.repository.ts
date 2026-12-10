import { Prisma } from '@prisma/client';
import { prisma } from '../config/database.js';
import type {
  ChatMessageRecord,
  Citation,
  ConversationRecord,
  MessageRole,
} from '../types/index.js';
import type { ConversationRepository } from './interfaces.js';

function parseCitations(raw: Prisma.JsonValue): Citation[] {
  if (!Array.isArray(raw)) return [];
  return raw as unknown as Citation[];
}

export class PrismaConversationRepository implements ConversationRepository {
  async create(userId: string, title = 'New Conversation'): Promise<ConversationRecord> {
    return prisma.conversation.create({
      data: {
        userId,
        title: title.slice(0, 200),
      },
    });
  }

  async listForUser(userId: string): Promise<ConversationRecord[]> {
    return prisma.conversation.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
  }

  async findByIdForUser(id: string, userId: string): Promise<ConversationRecord | null> {
    return prisma.conversation.findFirst({
      where: { id, userId },
    });
  }

  async updateTitle(
    id: string,
    userId: string,
    title: string
  ): Promise<ConversationRecord | null> {
    const existing = await prisma.conversation.findFirst({ where: { id, userId } });
    if (!existing) return null;

    return prisma.conversation.update({
      where: { id },
      data: { title: title.slice(0, 200) },
    });
  }

  async deleteForUser(id: string, userId: string): Promise<boolean> {
    const res = await prisma.conversation.deleteMany({
      where: { id, userId },
    });
    return res.count > 0;
  }

  async addMessage(data: {
    conversationId: string;
    userId: string;
    role: MessageRole;
    content: string;
    citations?: Citation[];
  }): Promise<ChatMessageRecord> {
    const [message] = await prisma.$transaction([
      prisma.chatMessage.create({
        data: {
          conversationId: data.conversationId,
          userId: data.userId,
          role: data.role,
          content: data.content,
          citations: (data.citations ?? []) as unknown as Prisma.InputJsonValue,
        },
      }),
      prisma.conversation.update({
        where: { id: data.conversationId },
        data: { updatedAt: new Date() },
      }),
    ]);

    return {
      ...message,
      citations: parseCitations(message.citations),
    };
  }

  async getMessages(conversationId: string, userId: string): Promise<ChatMessageRecord[]> {
    const messages = await prisma.chatMessage.findMany({
      where: { conversationId, userId },
      orderBy: { createdAt: 'asc' },
    });

    return messages.map((m) => ({
      ...m,
      citations: parseCitations(m.citations),
    }));
  }
}
