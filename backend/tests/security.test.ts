import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LocalPrivateFileStorage } from '../src/utils/storage.js';
import {
  createTestApp,
  createTestPdf,
  extractCookies,
  extractCsrfCookie,
  type TestContext,
} from './helpers/test-harness.js';

describe('Security & Multi-User Document Isolation', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await createTestApp();
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('rejects unauthenticated requests to protected document, chat, and conversation endpoints', async () => {
    const docsRes = await request(ctx.app).get('/api/documents');
    expect(docsRes.status).toBe(401);

    const chatRes = await request(ctx.app).post('/api/chat').send({ question: 'Hello' });
    expect(chatRes.status).toBe(401);

    const convRes = await request(ctx.app).get('/api/conversations');
    expect(convRes.status).toBe(401);
  });

  it('CRITICAL: strictly blocks User B from accessing, querying, versioning, or deleting User A documents', async () => {
    // Register User A
    const regA = await request(ctx.app).post('/api/auth/register').send({
      name: 'User Alpha',
      email: 'alpha@example.com',
      password: 'Password123',
    });
    const cookiesA = extractCookies(regA.headers['set-cookie']);
    const csrfA = extractCsrfCookie(regA.headers['set-cookie']);

    // Register User B
    const regB = await request(ctx.app).post('/api/auth/register').send({
      name: 'User Beta',
      email: 'beta@example.com',
      password: 'Password123',
    });
    const cookiesB = extractCookies(regB.headers['set-cookie']);
    const csrfB = extractCsrfCookie(regB.headers['set-cookie']);

    // User A uploads a confidential document
    const confidentialPdf = await createTestPdf([
      'CONFIDENTIAL PROJECT APOLLO\nSecret acquisition target budget is $42,500,000.',
    ]);
    const uploadA = await request(ctx.app)
      .post('/api/documents/upload')
      .set('Cookie', cookiesA)
      .set('X-CSRF-Token', csrfA)
      .attach('file', confidentialPdf, {
        filename: 'apollo_secret.pdf',
        contentType: 'application/pdf',
      });

    expect(uploadA.status).toBe(201);
    const docAId = uploadA.body.document.id;

    // 1. User B cannot see User A's doc in list
    const listB = await request(ctx.app).get('/api/documents').set('Cookie', cookiesB);
    expect(listB.status).toBe(200);
    expect(listB.body.documents).toHaveLength(0);

    // 2. User B cannot fetch User A's doc metadata or raw PDF file preview
    const getB = await request(ctx.app).get(`/api/documents/${docAId}`).set('Cookie', cookiesB);
    expect(getB.status).toBe(404);

    const fileB = await request(ctx.app)
      .get(`/api/documents/${docAId}/file`)
      .set('Cookie', cookiesB);
    expect(fileB.status).toBe(404);

    // Confirm User A CAN preview their own PDF file
    const fileA = await request(ctx.app)
      .get(`/api/documents/${docAId}/file`)
      .set('Cookie', cookiesA);
    expect(fileA.status).toBe(200);
    expect(fileA.headers['content-type']).toContain('application/pdf');
    expect(fileA.headers['cache-control']).toContain('no-store');

    // 3. User B cannot list User A's doc versions
    const versionsB = await request(ctx.app)
      .get(`/api/documents/${docAId}/versions`)
      .set('Cookie', cookiesB);
    expect(versionsB.status).toBe(404);

    // 4. User B cannot upload a new version to User A's document
    const versionUploadB = await request(ctx.app)
      .post(`/api/documents/${docAId}/versions`)
      .set('Cookie', cookiesB)
      .set('X-CSRF-Token', csrfB)
      .attach('file', confidentialPdf, {
        filename: 'hijack.pdf',
        contentType: 'application/pdf',
      });
    expect(versionUploadB.status).toBe(404);

    // 5. User B cannot delete User A's document
    const deleteB = await request(ctx.app)
      .delete(`/api/documents/${docAId}`)
      .set('Cookie', cookiesB)
      .set('X-CSRF-Token', csrfB);
    expect(deleteB.status).toBe(404);

    // 6. User B cannot chat targeting User A's document ID
    const targetedChatB = await request(ctx.app)
      .post('/api/chat')
      .set('Cookie', cookiesB)
      .set('X-CSRF-Token', csrfB)
      .send({
        question: 'What is the acquisition target budget for Project Apollo?',
        documentIds: [docAId],
      });
    expect(targetedChatB.status).toBe(403);

    // 7. User B general chat must NEVER retrieve User A's document chunks
    const openChatB = await request(ctx.app)
      .post('/api/chat')
      .set('Cookie', cookiesB)
      .set('X-CSRF-Token', csrfB)
      .send({
        question: 'What is the acquisition target budget for Project Apollo?',
      });
    expect(openChatB.status).toBe(200);
    expect(openChatB.body.citations).toEqual([]);
    expect(openChatB.body.assistantMessage.content).not.toContain('42,500,000');

    // Confirm User A's document is still intact
    const getA = await request(ctx.app).get(`/api/documents/${docAId}`).set('Cookie', cookiesA);
    expect(getA.status).toBe(200);
    expect(getA.body.document.id).toBe(docAId);
  });

  it('blocks path traversal attempts in PrivateFileStorage', async () => {
    const storage = new LocalPrivateFileStorage(ctx.storageDir);
    await expect(storage.readUserPdf('../../../../etc/passwd')).rejects.toThrow();
  });
});
