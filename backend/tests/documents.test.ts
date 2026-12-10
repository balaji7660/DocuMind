import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chunkPdfPages, estimateTokenCount } from '../src/services/chunking.service.js';
import {
  createEmptyTextPdf,
  createTestApp,
  createTestPdf,
  extractCookies,
  extractCsrfCookie,
  type TestContext,
} from './helpers/test-harness.js';

describe('Document Upload & PDF Processing Pipeline', () => {
  let ctx: TestContext;
  let cookies: string;
  let csrf: string;

  beforeEach(async () => {
    ctx = await createTestApp();
    const reg = await request(ctx.app).post('/api/auth/register').send({
      name: 'Doc Owner',
      email: 'owner@example.com',
      password: 'Password123',
    });
    cookies = extractCookies(reg.headers['set-cookie']);
    csrf = extractCsrfCookie(reg.headers['set-cookie']);
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('uploads, extracts page-level text, chunks, embeds, and indexes a valid multi-page PDF', async () => {
    const pdfBuffer = await createTestPdf([
      'Page One: Enterprise Service Agreement\nEffective Date: January 15, 2026.\nAll invoices are due Net 30 days.',
      'Page Two: Data Confidentiality Clause\nCustomer records remain strictly private and encrypted at rest.',
      'Page Three: Pricing Schedule\nStarter Plan | $49 per month | 50 documents\nEnterprise Plan | $299 per month | Unlimited documents',
    ]);

    const res = await request(ctx.app)
      .post('/api/documents/upload')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrf)
      .attach('file', pdfBuffer, { filename: 'agreement.pdf', contentType: 'application/pdf' });

    expect(res.status).toBe(201);
    expect(res.body.document.status).toBe('COMPLETED');
    expect(res.body.document.isActive).toBe(true);
    expect(res.body.document.pageCount).toBe(3);
    expect(res.body.document.chunkCount).toBeGreaterThanOrEqual(3);
    expect(res.body.document.storagePath).toBeUndefined(); // Private storage path never leaked

    // Verify chunks preserve exact page numbers 1, 2, 3
    const docChunks = Array.from(ctx.db.chunks.values()).filter(
      (c) => c.documentId === res.body.document.id
    );
    const pageNumbers = new Set(docChunks.map((c) => c.pageNumber));
    expect(pageNumbers).toEqual(new Set([1, 2, 3]));
  });

  it('rejects non-PDF files and spoofed .pdf files with invalid magic bytes', async () => {
    const txtRes = await request(ctx.app)
      .post('/api/documents/upload')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrf)
      .attach('file', Buffer.from('plain text file'), {
        filename: 'notes.txt',
        contentType: 'text/plain',
      });
    expect(txtRes.status).toBe(400);

    const spoofedPdf = await request(ctx.app)
      .post('/api/documents/upload')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrf)
      .attach('file', Buffer.from('NOT A REAL PDF HEADER <html>script</html>'), {
        filename: 'spoofed.pdf',
        contentType: 'application/pdf',
      });
    expect(spoofedPdf.status).toBe(400);
    expect(spoofedPdf.body.error.code).toBe('INVALID_PDF_CONTENT');
  });

  it('handles corrupted PDFs cleanly by marking status FAILED with an error message', async () => {
    const corruptedPdf = Buffer.from('%PDF-1.7\nthis is completely corrupted binary content %%EOF');

    const res = await request(ctx.app)
      .post('/api/documents/upload')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrf)
      .attach('file', corruptedPdf, { filename: 'corrupt.pdf', contentType: 'application/pdf' });

    expect(res.status).toBe(201);
    expect(res.body.document.status).toBe('FAILED');
    expect(res.body.document.isActive).toBe(false);
    expect(res.body.document.errorMessage).toMatch(/corrupted|unreadable/i);
  });

  it('handles empty / image-only PDFs honestly without claiming OCR support', async () => {
    const emptyPdf = await createEmptyTextPdf();

    const res = await request(ctx.app)
      .post('/api/documents/upload')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrf)
      .attach('file', emptyPdf, { filename: 'scanned.pdf', contentType: 'application/pdf' });

    expect(res.status).toBe(201);
    expect(res.body.document.status).toBe('FAILED');
    expect(res.body.document.errorMessage).toMatch(/OCR is not enabled/i);
  });

  it('chunks long multi-page documents with configurable target tokens and overlap', () => {
    const repeatedSentence =
      'Compliance audits require full traceability of document revisions and retention policies across every regional office. ';
    const longPage = repeatedSentence.repeat(85); // ~1600+ tokens on one page

    const chunks = chunkPdfPages(
      [
        { pageNumber: 1, text: longPage },
        { pageNumber: 2, text: 'Short page two summary.' },
      ],
      { targetTokens: 800, overlapTokens: 120 }
    );

    const page1Chunks = chunks.filter((c) => c.pageNumber === 1);
    const page2Chunks = chunks.filter((c) => c.pageNumber === 2);

    expect(page1Chunks.length).toBeGreaterThanOrEqual(2);
    expect(page2Chunks.length).toBe(1);

    for (const chunk of page1Chunks) {
      expect(estimateTokenCount(chunk.content)).toBeLessThanOrEqual(820);
    }

    // Verify chunk 1 contains overlap tail from chunk 0
    const tailWords = page1Chunks[0].content.split(/\s+/).slice(-10).join(' ');
    expect(page1Chunks[1].content).toContain(tailWords);
  });
});
