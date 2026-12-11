import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/database.js';
import type {
  DocumentChunkInput,
  DocumentRecord,
  DocumentStats,
  DocumentStatus,
} from '../types/index.js';
import type { ListDocumentsQuery } from '../validators/document.validator.js';
import { ConflictError, NotFoundError } from '../utils/errors.js';
import type { CreateDocumentInput, DocumentRepository } from './interfaces.js';

function formatVectorLiteral(values: number[]): string {
  for (const v of values) {
    if (!Number.isFinite(v)) {
      throw new Error('Embedding contains non-finite numbers');
    }
  }
  return `[${values.join(',')}]`;
}

export class PrismaDocumentRepository implements DocumentRepository {
  async create(data: CreateDocumentInput): Promise<DocumentRecord> {
    return prisma.document.create({
      data: {
        userId: data.userId,
        logicalDocumentId: data.logicalDocumentId,
        filename: data.filename,
        version: data.version,
        isActive: data.isActive,
        status: data.status,
        storagePath: data.storagePath,
        fileSize: data.fileSize,
        mimeType: data.mimeType,
      },
    });
  }

  async createNextVersionAtomically(
    data: Omit<CreateDocumentInput, 'version' | 'isActive'>
  ): Promise<DocumentRecord> {
    return prisma.$transaction(
      async (tx) => {
        // Serialize all version creations/activations on this logical document
        await tx.$executeRaw`
          SELECT pg_advisory_xact_lock(hashtext(${`documind_ver:${data.logicalDocumentId}`}))
        `;

        const inFlight = await tx.document.findFirst({
          where: {
            logicalDocumentId: data.logicalDocumentId,
            userId: data.userId,
            status: { in: ['UPLOADED', 'PROCESSING'] },
          },
          select: { id: true, version: true, status: true },
        });

        if (inFlight) {
          throw new ConflictError(
            `Version v${inFlight.version} of this document is currently being processed. Please wait for it to finish before uploading another replacement.`,
            'REPLACEMENT_IN_PROGRESS'
          );
        }

        const agg = await tx.document.aggregate({
          where: {
            logicalDocumentId: data.logicalDocumentId,
            userId: data.userId,
          },
          _max: { version: true },
        });

        const nextVersion = (agg._max.version ?? 0) + 1;

        return tx.document.create({
          data: {
            userId: data.userId,
            logicalDocumentId: data.logicalDocumentId,
            filename: data.filename,
            version: nextVersion,
            isActive: false,
            status: data.status,
            storagePath: data.storagePath,
            fileSize: data.fileSize,
            mimeType: data.mimeType,
          },
        });
      },
      { maxWait: 10000, timeout: 30000 }
    );
  }

  async findByIdForUser(id: string, userId: string): Promise<DocumentRecord | null> {
    return prisma.document.findFirst({
      where: { id, userId },
    });
  }

  async findByLogicalIdForUser(
    logicalDocumentId: string,
    userId: string
  ): Promise<DocumentRecord[]> {
    return prisma.document.findMany({
      where: { logicalDocumentId, userId },
      orderBy: { version: 'desc' },
    });
  }

  async findExistingByFilenameForUser(
    filename: string,
    userId: string
  ): Promise<DocumentRecord | null> {
    const matches = await prisma.document.findMany({
      where: {
        userId,
        filename: { equals: filename, mode: 'insensitive' },
      },
      orderBy: [{ isActive: 'desc' }, { version: 'desc' }, { createdAt: 'desc' }],
      take: 1,
    });
    return matches[0] ?? null;
  }

  async getLatestVersionNumber(logicalDocumentId: string, userId: string): Promise<number> {
    const agg = await prisma.document.aggregate({
      where: { logicalDocumentId, userId },
      _max: { version: true },
    });
    return agg._max.version ?? 0;
  }

  async listForUser(
    userId: string,
    query: ListDocumentsQuery
  ): Promise<{ documents: DocumentRecord[]; total: number }> {
    const where: Prisma.DocumentWhereInput = {
      userId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? { filename: { contains: query.search, mode: 'insensitive' } }
        : {}),
    };

    if (!query.includeInactive) {
      // Show active versions, plus any in-progress/failed latest uploads that are not yet active
      // To avoid duplicate logical documents, fetch user docs matching filter and pick latest/active per logical doc
      const allMatching = await prisma.document.findMany({
        where,
        orderBy: [{ version: 'desc' }, { createdAt: 'desc' }],
      });

      const byLogical = new Map<string, DocumentRecord>();
      for (const doc of allMatching) {
        const existing = byLogical.get(doc.logicalDocumentId);
        if (!existing) {
          byLogical.set(doc.logicalDocumentId, doc);
        } else if (doc.isActive && !existing.isActive) {
          // If a newer version failed, still surface the active healthy version unless status filter asked for FAILED
          if (query.status !== 'FAILED' && existing.status === 'FAILED') {
            byLogical.set(doc.logicalDocumentId, doc);
          }
        }
      }

      const items = Array.from(byLogical.values());
      items.sort((a, b) => {
        const dir = query.sortOrder === 'asc' ? 1 : -1;
        switch (query.sortBy) {
          case 'filename':
            return a.filename.localeCompare(b.filename) * dir;
          case 'fileSize':
            return (a.fileSize - b.fileSize) * dir;
          case 'version':
            return (a.version - b.version) * dir;
          case 'createdAt':
          default:
            return (a.createdAt.getTime() - b.createdAt.getTime()) * dir;
        }
      });

      const total = items.length;
      const start = (query.page - 1) * query.limit;
      return {
        documents: items.slice(start, start + query.limit),
        total,
      };
    }

    const orderBy: Prisma.DocumentOrderByWithRelationInput = {
      [query.sortBy]: query.sortOrder,
    };

    const [documents, total] = await Promise.all([
      prisma.document.findMany({
        where,
        orderBy,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.document.count({ where }),
    ]);

    return { documents, total };
  }

  async getStatsForUser(userId: string): Promise<DocumentStats> {
    const docs = await prisma.document.findMany({
      where: { userId },
      orderBy: [{ version: 'desc' }],
      select: {
        logicalDocumentId: true,
        isActive: true,
        status: true,
      },
    });

    // Summarize by logical document (preferring active version if latest failed, else latest version)
    const logicalMap = new Map<string, { isActive: boolean; status: DocumentStatus }>();
    for (const d of docs) {
      const prev = logicalMap.get(d.logicalDocumentId);
      if (!prev) {
        logicalMap.set(d.logicalDocumentId, { isActive: d.isActive, status: d.status });
      } else if (d.isActive && !prev.isActive && prev.status === 'FAILED') {
        logicalMap.set(d.logicalDocumentId, { isActive: d.isActive, status: d.status });
      }
    }

    let completed = 0;
    let processing = 0;
    let failed = 0;

    for (const item of logicalMap.values()) {
      if (item.status === 'COMPLETED') completed++;
      else if (item.status === 'PROCESSING' || item.status === 'UPLOADED') processing++;
      else if (item.status === 'FAILED') failed++;
    }

    return {
      total: logicalMap.size,
      completed,
      processing,
      failed,
    };
  }

  async updateStatus(
    id: string,
    userId: string,
    data: {
      status: DocumentStatus;
      errorMessage?: string | null;
      pageCount?: number | null;
      chunkCount?: number;
      isActive?: boolean;
    }
  ): Promise<DocumentRecord | null> {
    const existing = await prisma.document.findFirst({ where: { id, userId } });
    if (!existing) return null;

    return prisma.document.update({
      where: { id },
      data: {
        status: data.status,
        ...(data.errorMessage !== undefined ? { errorMessage: data.errorMessage } : {}),
        ...(data.pageCount !== undefined ? { pageCount: data.pageCount } : {}),
        ...(data.chunkCount !== undefined ? { chunkCount: data.chunkCount } : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
      },
    });
  }

  async activateVersionAtomically(params: {
    documentId: string;
    logicalDocumentId: string;
    userId: string;
    pageCount: number;
    chunks: DocumentChunkInput[];
  }): Promise<DocumentRecord> {
    return prisma.$transaction(
      async (tx) => {
        // 0. Serialize version transitions for this logical document
        await tx.$executeRaw`
          SELECT pg_advisory_xact_lock(hashtext(${`documind_ver:${params.logicalDocumentId}`}))
        `;

        const targetDoc = await tx.document.findFirst({
          where: {
            id: params.documentId,
            logicalDocumentId: params.logicalDocumentId,
            userId: params.userId,
          },
        });

        if (!targetDoc) {
          throw new NotFoundError('Target document version no longer exists.');
        }

        // Monotonic version fence: never allow an older version to overwrite an already-active newer version
        const newerActive = await tx.document.findFirst({
          where: {
            logicalDocumentId: params.logicalDocumentId,
            userId: params.userId,
            isActive: true,
            status: 'COMPLETED',
            version: { gt: targetDoc.version },
          },
          select: { id: true, version: true },
        });

        if (newerActive) {
          throw new ConflictError(
            `Cannot activate v${targetDoc.version} because a newer version (v${newerActive.version}) is already active.`,
            'STALE_VERSION_ACTIVATION'
          );
        }

        // 1. Delete any stale chunks for the target document (e.g., on retry)
        await tx.$executeRaw`
          DELETE FROM document_chunks
          WHERE document_id = ${params.documentId}::uuid
            AND user_id = ${params.userId}::uuid
        `;

        // 2. Batch-insert new chunks with pgvector embeddings (25 rows per statement)
        const INSERT_BATCH_SIZE = 25;
        for (let i = 0; i < params.chunks.length; i += INSERT_BATCH_SIZE) {
          const batch = params.chunks.slice(i, i + INSERT_BATCH_SIZE);
          const valueClauses = batch.map((chunk) => {
            const chunkId = crypto.randomUUID();
            const vectorLiteral = formatVectorLiteral(chunk.embedding);
            return Prisma.sql`(
              ${chunkId}::uuid,
              ${chunk.userId}::uuid,
              ${chunk.documentId}::uuid,
              ${chunk.documentVersion},
              ${chunk.pageNumber},
              ${chunk.chunkIndex},
              ${chunk.content},
              ${chunk.tokenCount},
              ${vectorLiteral}::vector,
              NOW()
            )`;
          });

          await tx.$executeRaw`
            INSERT INTO document_chunks (
              id, user_id, document_id, document_version,
              page_number, chunk_index, content, token_count, embedding, created_at
            ) VALUES ${Prisma.join(valueClauses)}
          `;
        }

        // 3. Find other versions of the same logical document
        const olderVersions = await tx.document.findMany({
          where: {
            logicalDocumentId: params.logicalDocumentId,
            userId: params.userId,
            id: { not: params.documentId },
          },
          select: { id: true },
        });

        if (olderVersions.length > 0) {
          const olderIds = olderVersions.map((v) => v.id);

          // Deactivate prior versions first (satisfies partial unique index WHERE is_active = true)
          await tx.document.updateMany({
            where: { id: { in: olderIds }, userId: params.userId },
            data: { isActive: false, chunkCount: 0 },
          });

          // Clean up obsolete chunks and embeddings so older versions can never be retrieved
          await tx.documentChunk.deleteMany({
            where: { documentId: { in: olderIds }, userId: params.userId },
          });
        }

        // 4. Mark the new version active and COMPLETED
        return tx.document.update({
          where: { id: params.documentId },
          data: {
            status: 'COMPLETED',
            isActive: true,
            errorMessage: null,
            pageCount: params.pageCount,
            chunkCount: params.chunks.length,
          },
        });
      },
      { maxWait: 10000, timeout: 60000 }
    );
  }

  async deleteLogicalDocumentForUser(
    logicalDocumentId: string,
    userId: string
  ): Promise<{ deletedCount: number; storagePaths: string[] }> {
    return prisma.$transaction(async (tx) => {
      const versions = await tx.document.findMany({
        where: { logicalDocumentId, userId },
        select: { id: true, storagePath: true },
      });

      if (versions.length === 0) {
        return { deletedCount: 0, storagePaths: [] };
      }

      const ids = versions.map((v) => v.id);

      // Explicitly remove all chunks/embeddings first, then document records
      await tx.documentChunk.deleteMany({
        where: { documentId: { in: ids }, userId },
      });

      const result = await tx.document.deleteMany({
        where: { id: { in: ids }, userId },
      });

      return {
        deletedCount: result.count,
        storagePaths: versions.map((v) => v.storagePath),
      };
    });
  }
}
