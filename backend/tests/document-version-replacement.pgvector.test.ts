import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/database.js';
import { env } from '../src/config/env.js';
import { PrismaChunkRepository } from '../src/repositories/chunk.repository.js';
import { PrismaConversationRepository } from '../src/repositories/conversation.repository.js';
import { PrismaDocumentRepository } from '../src/repositories/document.repository.js';
import { PrismaUserRepository } from '../src/repositories/user.repository.js';
import {
  GeminiEmbeddingService,
  type EmbeddingProvider,
} from '../src/services/embedding.service.js';
import {
  GeminiService,
  type TextGenerationProvider,
} from '../src/services/gemini.service.js';
import { LocalPrivateFileStorage } from '../src/utils/storage.js';
import {
  DeterministicTestEmbeddingService,
  TestGeminiService,
  createTestPdf,
  extractCookies,
  extractCsrfCookie,
} from './helpers/test-harness.js';

describe('Real PostgreSQL + pgvector Document Version Replacement Suite', () => {
  const runTag = `${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
  const emailUserA = `ver_pg_user_a_${runTag}@documind.test`;
  const emailUserB = `ver_pg_user_b_${runTag}@documind.test`;
  const createdUserIds: string[] = [];

  let storageDir = '';
  let storage: LocalPrivateFileStorage;
  let userRepo: PrismaUserRepository;
  let documentRepo: PrismaDocumentRepository;
  let chunkRepo: PrismaChunkRepository;
  let conversationRepo: PrismaConversationRepository;
  let embeddingProvider: EmbeddingProvider;
  let geminiProvider: TextGenerationProvider;
  let usingLiveGemini = false;

  let app: Express;
  let cookiesA = '';
  let csrfA = '';
  let userAId = '';
  let cookiesB = '';
  let csrfB = '';
  let userBId = '';

  beforeAll(async () => {
    // Verify real PostgreSQL + pgvector connectivity (never mock DB)
    const ext = await prisma.$queryRaw<Array<{ extname: string; extversion: string }>>`
      SELECT extname, extversion FROM pg_extension WHERE extname = 'vector'
    `;
    expect(ext.length).toBe(1);
    expect(ext[0].extname).toBe('vector');

    storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'documind-pgver-'));
    storage = new LocalPrivateFileStorage(storageDir);
    userRepo = new PrismaUserRepository();
    documentRepo = new PrismaDocumentRepository();
    chunkRepo = new PrismaChunkRepository();
    conversationRepo = new PrismaConversationRepository();

    // Prefer live Gemini embeddings & chat when GEMINI_API_KEY and network are available;
    // fall back to deterministic 768-dim normalized vectors ONLY when running in an offline sandbox.
    if (env.GEMINI_API_KEY && env.GEMINI_API_KEY !== 'your_gemini_api_key') {
      try {
        const liveEmbed = new GeminiEmbeddingService({ timeoutMs: 8000 });
        const probe = await liveEmbed.embedText('annual leave policy probe', 'RETRIEVAL_QUERY');
        if (probe.length === 768) {
          embeddingProvider = liveEmbed;
          geminiProvider = new GeminiService();
          usingLiveGemini = true;
        } else {
          embeddingProvider = new DeterministicTestEmbeddingService();
          geminiProvider = new TestGeminiService();
        }
      } catch {
        embeddingProvider = new DeterministicTestEmbeddingService();
        geminiProvider = new TestGeminiService();
      }
    } else {
      embeddingProvider = new DeterministicTestEmbeddingService();
      geminiProvider = new TestGeminiService();
    }

    app = createApp({
      userRepo,
      documentRepo,
      chunkRepo,
      conversationRepo,
      storage,
      embeddingService: embeddingProvider,
      geminiService: geminiProvider,
      awaitDocumentProcessing: true,
      ragSimilarityThreshold: usingLiveGemini ? 0.35 : 0.15,
    });

    // Register isolated test users in real PostgreSQL
    const regA = await request(app).post('/api/auth/register').send({
      name: 'PG Version User A',
      email: emailUserA,
      password: 'Password123!',
    });
    expect(regA.status).toBe(201);
    userAId = regA.body.user.id;
    createdUserIds.push(userAId);
    cookiesA = extractCookies(regA.headers['set-cookie']);
    csrfA = extractCsrfCookie(regA.headers['set-cookie']);

    const regB = await request(app).post('/api/auth/register').send({
      name: 'PG Version User B',
      email: emailUserB,
      password: 'Password123!',
    });
    expect(regB.status).toBe(201);
    userBId = regB.body.user.id;
    createdUserIds.push(userBId);
    cookiesB = extractCookies(regB.headers['set-cookie']);
    csrfB = extractCsrfCookie(regB.headers['set-cookie']);
  }, 45000);

  afterAll(async () => {
    // Delete ONLY the isolated test users created by this suite (cascades their test docs/chunks/chats)
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    if (storageDir) {
      await fs.rm(storageDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('replaces v1 ("Annual leave: 12 days.") with v2 ("Annual leave: 18 days."), updates RAG answers & citations, purges v1 chunks, enforces tenant isolation, and deletes cleanly', async () => {
    // 1. Upload version 1 containing "Annual leave: 12 days."
    const v1Pdf = await createTestPdf([
      'Company HR Policy Handbook\nSection 4: Paid Time Off\nAnnual leave: 12 days per calendar year for all full-time employees.',
    ]);

    const v1Upload = await request(app)
      .post('/api/documents/upload')
      .set('Cookie', cookiesA)
      .set('X-CSRF-Token', csrfA)
      .attach('file', v1Pdf, { filename: 'hr-leave-policy.pdf', contentType: 'application/pdf' });

    expect(v1Upload.status).toBe(201);
    const v1Doc = v1Upload.body.document;
    expect(v1Doc.version).toBe(1);
    expect(v1Doc.status).toBe('COMPLETED');
    expect(v1Doc.isActive).toBe(true);

    // Verify v1 chunks & 768-dim pgvector embeddings exist in real PostgreSQL
    const v1DbChunksBefore = await prisma.$queryRaw<
      Array<{ count: number; dims: number | null; ver: number }>
    >`
      SELECT COUNT(*)::int AS count, MAX(vector_dims(embedding))::int AS dims, MAX(document_version)::int AS ver
      FROM document_chunks
      WHERE document_id = ${v1Doc.id}::uuid AND user_id = ${userAId}::uuid
    `;
    expect(v1DbChunksBefore[0].count).toBeGreaterThanOrEqual(1);
    expect(v1DbChunksBefore[0].dims).toBe(768);
    expect(v1DbChunksBefore[0].ver).toBe(1);

    // 2. Ask a question on v1 and verify the answer is 12 days with v1 citation
    const question = 'How many days of annual leave do full-time employees receive?';
    const chatV1 = await request(app)
      .post('/api/chat')
      .set('Cookie', cookiesA)
      .set('X-CSRF-Token', csrfA)
      .send({ question });

    expect(chatV1.status).toBe(200);
    expect(chatV1.body.assistantMessage.content).toMatch(/\b12\s+days\b/i);
    expect(chatV1.body.citations.length).toBeGreaterThanOrEqual(1);
    expect(chatV1.body.citations[0].documentId).toBe(v1Doc.id);
    expect(chatV1.body.citations[0].documentVersion).toBe(1);
    expect(chatV1.body.citations[0].pageNumber).toBe(1);

    // Verify filename conflict detection detects existing logical document for User A (but NOT for User B!)
    const checkA = await request(app)
      .get('/api/documents/check-filename')
      .query({ filename: 'HR-Leave-Policy.pdf' })
      .set('Cookie', cookiesA);
    expect(checkA.status).toBe(200);
    expect(checkA.body.exists).toBe(true);
    expect(checkA.body.existingDocument.id).toBe(v1Doc.id);
    expect(checkA.body.existingDocument.logicalDocumentId).toBe(v1Doc.logicalDocumentId);
    expect(checkA.body.existingDocument.version).toBe(1);

    const checkB = await request(app)
      .get('/api/documents/check-filename')
      .query({ filename: 'hr-leave-policy.pdf' })
      .set('Cookie', cookiesB);
    expect(checkB.status).toBe(200);
    expect(checkB.body.exists).toBe(false);
    expect(checkB.body.existingDocument).toBeNull();

    // Verify onConflict=reject returns 409 DUPLICATE_DOCUMENT_FILENAME without creating duplicate v1
    const v2Pdf = await createTestPdf([
      'Company HR Policy Handbook (2026 Revision)\nSection 4: Paid Time Off\nAnnual leave: 18 days per calendar year for all full-time employees.',
    ]);
    const rejectDup = await request(app)
      .post('/api/documents/upload')
      .set('Cookie', cookiesA)
      .set('X-CSRF-Token', csrfA)
      .field('onConflict', 'reject')
      .attach('file', v2Pdf, { filename: 'hr-leave-policy.pdf', contentType: 'application/pdf' });
    expect(rejectDup.status).toBe(409);
    expect(rejectDup.body.error.code).toBe('DUPLICATE_DOCUMENT_FILENAME');

    // 3. Upload version 2 containing "Annual leave: 18 days." via Replace Document endpoint
    const v2Replace = await request(app)
      .post(`/api/documents/${v1Doc.id}/replace`)
      .set('Cookie', cookiesA)
      .set('X-CSRF-Token', csrfA)
      .attach('file', v2Pdf, { filename: 'hr-leave-policy.pdf', contentType: 'application/pdf' });

    expect(v2Replace.status).toBe(201);
    const v2Doc = v2Replace.body.document;
    expect(v2Doc.logicalDocumentId).toBe(v1Doc.logicalDocumentId);
    expect(v2Doc.version).toBe(2);
    expect(v2Doc.status).toBe('COMPLETED');
    expect(v2Doc.isActive).toBe(true);

    // 4, 5 & 6. Ask the same question again -> verify answer is 18 days (not 12 days) and citations refer ONLY to v2
    const chatV2 = await request(app)
      .post('/api/chat')
      .set('Cookie', cookiesA)
      .set('X-CSRF-Token', csrfA)
      .send({ question });

    expect(chatV2.status).toBe(200);
    expect(chatV2.body.assistantMessage.content).toMatch(/\b18\s+days\b/i);
    expect(chatV2.body.assistantMessage.content).not.toMatch(/\b12\s+days\b/i);
    expect(chatV2.body.citations.length).toBeGreaterThanOrEqual(1);
    for (const cit of chatV2.body.citations) {
      expect(cit.documentId).toBe(v2Doc.id);
      expect(cit.documentVersion).toBe(2);
      expect(cit.pageNumber).toBe(1);
      expect(cit.excerpt).not.toContain('12 days');
    }

    // Even when a client passes the superseded v1 documentId in documentIds, RAG resolves logicalDocumentId -> active v2
    const chatWithOldId = await request(app)
      .post('/api/chat')
      .set('Cookie', cookiesA)
      .set('X-CSRF-Token', csrfA)
      .send({ question, documentIds: [v1Doc.id] });
    expect(chatWithOldId.status).toBe(200);
    expect(chatWithOldId.body.assistantMessage.content).toMatch(/\b18\s+days\b/i);
    expect(chatWithOldId.body.assistantMessage.content).not.toMatch(/\b12\s+days\b/i);
    expect(chatWithOldId.body.citations.every((c: { documentVersion: number }) => c.documentVersion === 2)).toBe(true);

    // 7. Verify NO pgvector retrieval result or database row contains version 1 chunks
    const qVec = await embeddingProvider.embedText(question, 'RETRIEVAL_QUERY');
    const rawVectorResults = await chunkRepo.searchSimilarChunks({
      userId: userAId,
      queryEmbedding: qVec,
      topK: 20,
      similarityThreshold: 0.0,
    });
    expect(rawVectorResults.length).toBeGreaterThanOrEqual(1);
    expect(rawVectorResults.every((r) => r.documentVersion === 2 && r.documentId === v2Doc.id)).toBe(true);
    expect(rawVectorResults.some((r) => r.content.includes('12 days'))).toBe(false);

    const v1RowsInPg = await prisma.documentChunk.count({ where: { documentId: v1Doc.id } });
    expect(v1RowsInPg).toBe(0);
    const v1RecordAfter = await prisma.document.findUnique({ where: { id: v1Doc.id } });
    expect(v1RecordAfter?.isActive).toBe(false);
    expect(v1RecordAfter?.chunkCount).toBe(0);

    // 10. Verify another user (User B) cannot access, preview, replace, query, or delete either version,
    // and User B uploading the same filename does NOT touch User A's document
    const bGetV1 = await request(app).get(`/api/documents/${v1Doc.id}`).set('Cookie', cookiesB);
    const bGetV2 = await request(app).get(`/api/documents/${v2Doc.id}`).set('Cookie', cookiesB);
    const bFileV2 = await request(app).get(`/api/documents/${v2Doc.id}/file`).set('Cookie', cookiesB);
    const bVersions = await request(app).get(`/api/documents/${v2Doc.id}/versions`).set('Cookie', cookiesB);
    const bReplaceA = await request(app)
      .post(`/api/documents/${v2Doc.id}/replace`)
      .set('Cookie', cookiesB)
      .set('X-CSRF-Token', csrfB)
      .attach('file', v1Pdf, { filename: 'hr-leave-policy.pdf', contentType: 'application/pdf' });
    const bDeleteA = await request(app)
      .delete(`/api/documents/${v2Doc.id}`)
      .set('Cookie', cookiesB)
      .set('X-CSRF-Token', csrfB);
    const bChatA = await request(app)
      .post('/api/chat')
      .set('Cookie', cookiesB)
      .set('X-CSRF-Token', csrfB)
      .send({ question, documentIds: [v2Doc.id] });

    expect(bGetV1.status).toBe(404);
    expect(bGetV2.status).toBe(404);
    expect(bFileV2.status).toBe(404);
    expect(bVersions.status).toBe(404);
    expect(bReplaceA.status).toBe(404);
    expect(bDeleteA.status).toBe(404);
    expect(bChatA.status).toBe(403);

    // User B uploads their own "hr-leave-policy.pdf" (30 days) with onConflict=replace -> creates User B's v1 independently!
    const userBPdf = await createTestPdf(['User B Company Leave\nAnnual leave: 30 days.']);
    const bOwnUpload = await request(app)
      .post('/api/documents/upload')
      .set('Cookie', cookiesB)
      .set('X-CSRF-Token', csrfB)
      .field('onConflict', 'replace')
      .attach('file', userBPdf, { filename: 'hr-leave-policy.pdf', contentType: 'application/pdf' });
    expect(bOwnUpload.status).toBe(201);
    expect(bOwnUpload.body.document.version).toBe(1);
    expect(bOwnUpload.body.replacedExisting).toBe(false);

    // User A's v2 is completely untouched by User B
    const aStillActive = await prisma.document.findUnique({ where: { id: v2Doc.id } });
    expect(aStillActive?.isActive).toBe(true);
    expect(aStillActive?.version).toBe(2);

    // 9. Verify document deletion removes all associated versions, stored files, chunks, and pgvector embeddings
    const v1Record = await prisma.document.findUniqueOrThrow({ where: { id: v1Doc.id } });
    const v2Record = await prisma.document.findUniqueOrThrow({ where: { id: v2Doc.id } });

    const delRes = await request(app)
      .delete(`/api/documents/${v2Doc.id}`)
      .set('Cookie', cookiesA)
      .set('X-CSRF-Token', csrfA);
    expect(delRes.status).toBe(200);
    expect(delRes.body.deletedVersions).toBe(2);

    const remainingDocs = await prisma.document.count({
      where: { logicalDocumentId: v1Doc.logicalDocumentId },
    });
    const remainingChunks = await prisma.documentChunk.count({
      where: { documentId: { in: [v1Doc.id, v2Doc.id] } },
    });
    expect(remainingDocs).toBe(0);
    expect(remainingChunks).toBe(0);
    await expect(fs.stat(path.join(storageDir, v1Record.storagePath))).rejects.toThrow();
    await expect(fs.stat(path.join(storageDir, v2Record.storagePath))).rejects.toThrow();

    // Clean up User B's doc as well
    await request(app)
      .delete(`/api/documents/${bOwnUpload.body.document.id}`)
      .set('Cookie', cookiesB)
      .set('X-CSRF-Token', csrfB);
  }, 60000);

  it('preserves v1 active & queryable when v2 replacement fails, and prevents concurrent duplicate replacements from creating inconsistent active versions', async () => {
    // Upload working v1 ("Annual leave: 12 days.")
    const v1Pdf = await createTestPdf([
      'Engineering PTO Policy\nAnnual leave: 12 days per year.',
    ]);
    const v1Res = await request(app)
      .post('/api/documents/upload')
      .set('Cookie', cookiesA)
      .set('X-CSRF-Token', csrfA)
      .attach('file', v1Pdf, { filename: 'eng-pto.pdf', contentType: 'application/pdf' });

    expect(v1Res.status).toBe(201);
    const v1Doc = v1Res.body.document;
    expect(v1Doc.version).toBe(1);
    expect(v1Doc.isActive).toBe(true);

    // 8A. Simulate replacement processing failure (corrupted PDF body with %PDF- header)
    const brokenV2 = Buffer.from('%PDF-1.7\nthis-pdf-stream-is-corrupted\n%%EOF');
    const failedV2Res = await request(app)
      .post('/api/documents/upload')
      .set('Cookie', cookiesA)
      .set('X-CSRF-Token', csrfA)
      .field('onConflict', 'replace')
      .attach('file', brokenV2, { filename: 'eng-pto.pdf', contentType: 'application/pdf' });

    expect(failedV2Res.status).toBe(201);
    expect(failedV2Res.body.replacedExisting).toBe(true);
    expect(failedV2Res.body.document.version).toBe(2);
    expect(failedV2Res.body.document.status).toBe('FAILED');
    expect(failedV2Res.body.document.isActive).toBe(false);

    // Verify v1 remains active in PostgreSQL with all its chunks intact, and v2 has 0 chunks
    const v1InDb = await prisma.document.findUniqueOrThrow({ where: { id: v1Doc.id } });
    const v1ChunkCount = await prisma.documentChunk.count({ where: { documentId: v1Doc.id } });
    const v2ChunkCount = await prisma.documentChunk.count({
      where: { documentId: failedV2Res.body.document.id },
    });
    expect(v1InDb.isActive).toBe(true);
    expect(v1InDb.status).toBe('COMPLETED');
    expect(v1ChunkCount).toBeGreaterThanOrEqual(1);
    expect(v2ChunkCount).toBe(0);

    // Asking the question still returns 12 days citing v1!
    const chatAfterFailure = await request(app)
      .post('/api/chat')
      .set('Cookie', cookiesA)
      .set('X-CSRF-Token', csrfA)
      .send({
        question: 'How many days of annual leave are in the Engineering PTO Policy?',
        documentIds: [v1Doc.id],
      });
    expect(chatAfterFailure.status).toBe(200);
    expect(chatAfterFailure.body.assistantMessage.content).toMatch(/\b12\s+days\b/i);
    expect(chatAfterFailure.body.citations[0].documentVersion).toBe(1);

    // 8B. Prevent duplicate simultaneous replacements from creating inconsistent active versions
    let releaseSlowEmbed!: () => void;
    const slowGate = new Promise<void>((resolve) => {
      releaseSlowEmbed = resolve;
    });
    const gatedEmbedding: EmbeddingProvider = {
      embedText: (t, task) => embeddingProvider.embedText(t, task),
      embedBatch: async (texts, task) => {
        await slowGate;
        return embeddingProvider.embedBatch(texts, task);
      },
    };

    const asyncApp = createApp({
      userRepo,
      documentRepo,
      chunkRepo,
      conversationRepo,
      storage,
      embeddingService: gatedEmbedding,
      geminiService: geminiProvider,
      awaitDocumentProcessing: false,
    });

    const v3PdfA = await createTestPdf(['Engineering PTO Policy\nAnnual leave: 20 days per year.']);
    const v3PdfB = await createTestPdf(['Engineering PTO Policy\nAnnual leave: 25 days per year.']);

    const [sim1, sim2] = await Promise.all([
      request(asyncApp)
        .post(`/api/documents/${v1Doc.id}/replace`)
        .set('Cookie', cookiesA)
        .set('X-CSRF-Token', csrfA)
        .attach('file', v3PdfA, { filename: 'eng-pto.pdf', contentType: 'application/pdf' }),
      request(asyncApp)
        .post(`/api/documents/${v1Doc.id}/replace`)
        .set('Cookie', cookiesA)
        .set('X-CSRF-Token', csrfA)
        .attach('file', v3PdfB, { filename: 'eng-pto.pdf', contentType: 'application/pdf' }),
    ]);

    const statuses = [sim1.status, sim2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);
    const conflictRes = sim1.status === 409 ? sim1 : sim2;
    const acceptedRes = sim1.status === 201 ? sim1 : sim2;
    expect(conflictRes.body.error.code).toBe('REPLACEMENT_IN_PROGRESS');

    // While v3 is still processing, v1 MUST remain the sole active version!
    const activeDuringFlight = await prisma.document.findMany({
      where: { logicalDocumentId: v1Doc.logicalDocumentId, isActive: true },
    });
    expect(activeDuringFlight.length).toBe(1);
    expect(activeDuringFlight[0].id).toBe(v1Doc.id);

    // Release embedding gate and wait for accepted v3 to complete
    releaseSlowEmbed();
    for (let i = 0; i < 40; i++) {
      const check = await prisma.document.findUnique({ where: { id: acceptedRes.body.document.id } });
      if (check?.status === 'COMPLETED' || check?.status === 'FAILED') break;
      await new Promise((r) => setTimeout(r, 150));
    }

    // Verify exactly ONE active version exists in PostgreSQL (v3)
    const activeAfterComplete = await prisma.document.findMany({
      where: { logicalDocumentId: v1Doc.logicalDocumentId, isActive: true },
    });
    expect(activeAfterComplete.length).toBe(1);
    expect(activeAfterComplete[0].id).toBe(acceptedRes.body.document.id);
    expect(activeAfterComplete[0].version).toBe(3);

    // Retrying old failed v2 after v3 is active must be rejected with 409 SUPERSEDED_VERSION
    const staleRetry = await request(app)
      .post(`/api/documents/${failedV2Res.body.document.id}/retry`)
      .set('Cookie', cookiesA)
      .set('X-CSRF-Token', csrfA);
    expect(staleRetry.status).toBe(409);
    expect(staleRetry.body.error.code).toBe('SUPERSEDED_VERSION');

    // Clean up test logical document
    const cleanupDel = await request(app)
      .delete(`/api/documents/${activeAfterComplete[0].id}`)
      .set('Cookie', cookiesA)
      .set('X-CSRF-Token', csrfA);
    expect(cleanupDel.status).toBe(200);
  }, 60000);
});
