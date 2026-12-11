import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/database.js';
import type { DocumentChunkInput, RetrievedChunk } from '../types/index.js';
import type { ChunkRepository } from './interfaces.js';

function formatVectorLiteral(values: number[]): string {
  for (const v of values) {
    if (!Number.isFinite(v)) {
      throw new Error('Vector contains non-finite values');
    }
  }
  return `[${values.join(',')}]`;
}

export class PrismaChunkRepository implements ChunkRepository {
  async replaceChunksForDocument(
    documentId: string,
    chunks: DocumentChunkInput[]
  ): Promise<void> {
    await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`DELETE FROM document_chunks WHERE document_id = ${documentId}::uuid`;

        const INSERT_BATCH_SIZE = 25;
        for (let i = 0; i < chunks.length; i += INSERT_BATCH_SIZE) {
          const batch = chunks.slice(i, i + INSERT_BATCH_SIZE);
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
      },
      { maxWait: 10000, timeout: 60000 }
    );
  }

  async countByDocumentId(documentId: string): Promise<number> {
    return prisma.documentChunk.count({
      where: { documentId },
    });
  }

  async searchSimilarChunks(params: {
    userId: string;
    queryEmbedding: number[];
    topK: number;
    similarityThreshold: number;
    documentIds?: string[];
  }): Promise<RetrievedChunk[]> {
    const vectorLiteral = formatVectorLiteral(params.queryEmbedding);
    const hasDocFilter = Boolean(params.documentIds && params.documentIds.length > 0);

    const docFilterSql = hasDocFilter
      ? Prisma.sql`AND (
          d.id IN (${Prisma.join(params.documentIds!.map((id) => Prisma.sql`${id}::uuid`))})
          OR d.logical_document_id IN (${Prisma.join(params.documentIds!.map((id) => Prisma.sql`${id}::uuid`))})
        )`
      : Prisma.empty;

    const rows = await prisma.$queryRaw<
      Array<{
        id: string;
        documentId: string;
        logicalDocumentId: string;
        filename: string;
        documentVersion: number;
        pageNumber: number;
        chunkIndex: number;
        content: string;
        similarity: number;
      }>
    >`
      SELECT
        dc.id,
        dc.document_id AS "documentId",
        d.logical_document_id AS "logicalDocumentId",
        d.filename,
        dc.document_version AS "documentVersion",
        dc.page_number AS "pageNumber",
        dc.chunk_index AS "chunkIndex",
        dc.content,
        (1 - (dc.embedding <=> ${vectorLiteral}::vector))::float8 AS similarity
      FROM document_chunks dc
      INNER JOIN documents d ON d.id = dc.document_id
      WHERE dc.user_id = ${params.userId}::uuid
        AND d.user_id = ${params.userId}::uuid
        AND d.is_active = true
        AND d.status = 'COMPLETED'
        AND dc.document_version = d.version
        AND dc.embedding IS NOT NULL
        ${docFilterSql}
        AND (1 - (dc.embedding <=> ${vectorLiteral}::vector)) >= ${params.similarityThreshold}
      ORDER BY dc.embedding <=> ${vectorLiteral}::vector ASC
      LIMIT ${params.topK}
    `;

    return rows.map((row) => ({
      ...row,
      similarity: Number(row.similarity),
    }));
  }
}
