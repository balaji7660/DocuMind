import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createTestApp,
  createTestPdf,
  extractCookies,
  extractCsrfCookie,
  type TestContext,
} from './helpers/test-harness.js';

describe('Document Versioning & Complete Deletion', () => {
  let ctx: TestContext;
  let cookies: string;
  let csrf: string;

  beforeEach(async () => {
    ctx = await createTestApp();
    const reg = await request(ctx.app).post('/api/auth/register').send({
      name: 'Version Manager',
      email: 'versions@example.com',
      password: 'Password123',
    });
    cookies = extractCookies(reg.headers['set-cookie']);
    csrf = extractCsrfCookie(reg.headers['set-cookie']);
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('replaces old version embeddings on v2 activation and preserves active version if v3 fails', async () => {
    // Upload v1
    const v1Pdf = await createTestPdf([
      'Refund Policy Version 1\nCustomers may request a refund within 14 calendar days of purchase.',
    ]);
    const v1Res = await request(ctx.app)
      .post('/api/documents/upload')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrf)
      .attach('file', v1Pdf, { filename: 'refund_policy.pdf', contentType: 'application/pdf' });

    expect(v1Res.status).toBe(201);
    const v1Id = v1Res.body.document.id;
    expect(v1Res.body.document.version).toBe(1);
    expect(v1Res.body.document.isActive).toBe(true);

    // Ask question on v1
    const chatV1 = await request(ctx.app)
      .post('/api/chat')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrf)
      .send({ question: 'How many days do customers have to request a refund?' });

    expect(chatV1.body.assistantMessage.content).toContain('14 calendar days');
    expect(chatV1.body.citations[0].documentVersion).toBe(1);

    // Upload v2 (updated policy)
    const v2Pdf = await createTestPdf([
      'Refund Policy Version 2\nCustomers may request a refund within 60 calendar days of purchase.',
    ]);
    const v2Res = await request(ctx.app)
      .post(`/api/documents/${v1Id}/versions`)
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrf)
      .attach('file', v2Pdf, { filename: 'refund_policy_v2.pdf', contentType: 'application/pdf' });

    expect(v2Res.status).toBe(201);
    const v2Id = v2Res.body.document.id;
    expect(v2Res.body.document.version).toBe(2);
    expect(v2Res.body.document.isActive).toBe(true);

    // Old v1 chunks must be pruned and v1 deactivated
    const v1ChunksRemaining = await ctx.db.chunkRepo.countByDocumentId(v1Id);
    expect(v1ChunksRemaining).toBe(0);
    expect(ctx.db.documents.get(v1Id)?.isActive).toBe(false);

    // Chat must now retrieve ONLY v2 (60 days), never v1 (14 days)
    const chatV2 = await request(ctx.app)
      .post('/api/chat')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrf)
      .send({ question: 'How many days do customers have to request a refund?' });

    expect(chatV2.body.assistantMessage.content).toContain('60 calendar days');
    expect(chatV2.body.assistantMessage.content).not.toContain('14 calendar days');
    expect(chatV2.body.citations[0].documentVersion).toBe(2);

    // Even if a client targets the superseded v1 ID in documentIds, it resolves to active v2 and never retrieves v1
    const chatTargetingOldId = await request(ctx.app)
      .post('/api/chat')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrf)
      .send({
        question: 'How many days do customers have to request a refund?',
        documentIds: [v1Id],
      });
    expect(chatTargetingOldId.status).toBe(200);
    expect(chatTargetingOldId.body.assistantMessage.content).toContain('60 calendar days');
    expect(chatTargetingOldId.body.citations[0].documentVersion).toBe(2);

    // Upload corrupted v3 -> must FAIL without corrupting active v2!
    const corruptV3 = Buffer.from('%PDF-1.7\ncorrupted version three %%EOF');
    const v3Res = await request(ctx.app)
      .post(`/api/documents/${v2Id}/versions`)
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrf)
      .attach('file', corruptV3, { filename: 'refund_policy_v3.pdf', contentType: 'application/pdf' });

    expect(v3Res.status).toBe(201);
    expect(v3Res.body.document.version).toBe(3);
    expect(v3Res.body.document.status).toBe('FAILED');
    expect(v3Res.body.document.isActive).toBe(false);

    // v2 must STILL be active and answer accurately!
    expect(ctx.db.documents.get(v2Id)?.isActive).toBe(true);
    const chatAfterFailedV3 = await request(ctx.app)
      .post('/api/chat')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrf)
      .send({ question: 'How many days do customers have to request a refund?' });

    expect(chatAfterFailedV3.body.assistantMessage.content).toContain('60 calendar days');
    expect(chatAfterFailedV3.body.citations[0].documentVersion).toBe(2);
  });

  it('permanently deletes stored PDF files, chunks, embeddings, and all version metadata', async () => {
    const v1Pdf = await createTestPdf(['Warranty Policy\nHardware warranty lasts 24 months.']);
    const v1Res = await request(ctx.app)
      .post('/api/documents/upload')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrf)
      .attach('file', v1Pdf, { filename: 'warranty.pdf', contentType: 'application/pdf' });

    const v1Id = v1Res.body.document.id;
    const v1StoragePath = ctx.db.documents.get(v1Id)!.storagePath;

    const v2Pdf = await createTestPdf(['Warranty Policy\nHardware warranty lasts 36 months.']);
    const v2Res = await request(ctx.app)
      .post(`/api/documents/${v1Id}/versions`)
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrf)
      .attach('file', v2Pdf, { filename: 'warranty_v2.pdf', contentType: 'application/pdf' });

    const v2Id = v2Res.body.document.id;
    const v2StoragePath = ctx.db.documents.get(v2Id)!.storagePath;

    // Confirm files exist on disk before deletion
    await expect(fs.stat(path.join(ctx.storageDir, v1StoragePath))).resolves.toBeTruthy();
    await expect(fs.stat(path.join(ctx.storageDir, v2StoragePath))).resolves.toBeTruthy();

    // Permanently delete the document
    const delRes = await request(ctx.app)
      .delete(`/api/documents/${v2Id}`)
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrf);

    expect(delRes.status).toBe(200);
    expect(delRes.body.deletedVersions).toBe(2);

    // Metadata, chunks, and files on disk must all be gone
    expect(ctx.db.documents.size).toBe(0);
    expect(ctx.db.chunks.size).toBe(0);
    await expect(fs.stat(path.join(ctx.storageDir, v1StoragePath))).rejects.toThrow();
    await expect(fs.stat(path.join(ctx.storageDir, v2StoragePath))).rejects.toThrow();

    // Deleted content must never be retrievable in RAG chat
    const chatRes = await request(ctx.app)
      .post('/api/chat')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrf)
      .send({ question: 'How long does the hardware warranty last?' });

    expect(chatRes.status).toBe(200);
    expect(chatRes.body.citations).toEqual([]);
    expect(chatRes.body.assistantMessage.content).not.toContain('36 months');
  });
});
