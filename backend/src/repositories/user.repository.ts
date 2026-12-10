import { prisma } from '../config/database.js';
import type { UserRecord } from '../types/index.js';
import type { UserRepository } from './interfaces.js';

export class PrismaUserRepository implements UserRepository {
  async create(data: {
    name: string;
    email: string;
    passwordHash: string;
  }): Promise<UserRecord> {
    return prisma.user.create({
      data: {
        name: data.name,
        email: data.email.toLowerCase(),
        passwordHash: data.passwordHash,
      },
    });
  }

  async findByEmail(email: string): Promise<UserRecord | null> {
    return prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });
  }

  async findById(id: string): Promise<UserRecord | null> {
    return prisma.user.findUnique({
      where: { id },
    });
  }

  async updateName(id: string, name: string): Promise<UserRecord | null> {
    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) return null;
    return prisma.user.update({
      where: { id },
      data: { name },
    });
  }

  async updatePasswordHash(id: string, passwordHash: string): Promise<UserRecord | null> {
    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) return null;
    return prisma.user.update({
      where: { id },
      data: { passwordHash },
    });
  }
}
