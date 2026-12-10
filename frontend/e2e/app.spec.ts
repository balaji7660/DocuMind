import { expect, test } from '@playwright/test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * Generates a minimal valid PDF binary with real selectable text without extra frontend dependencies.
 */
function buildMinimalPdfBuffer(text: string): Buffer {
  const escaped = text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const stream = `BT /F1 12 Tf 50 720 Td (${escaped}) Tj ET`;
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
    `4 0 obj << /Length ${Buffer.byteLength(stream, 'ascii')} >> stream\n${stream}\nendstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
  ];

  let body = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'ascii'));
    body += `${obj}\n`;
  }
  const xrefOffset = Buffer.byteLength(body, 'ascii');
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    body += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  body += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(body, 'ascii');
}

test.describe('DocuMind Full-Stack E2E & Responsive QA Suite', () => {
  const tmpFiles: string[] = [];

  test.afterAll(async () => {
    for (const f of tmpFiles) {
      await fs.rm(f, { force: true }).catch(() => undefined);
    }
  });

  test('Landing page, legal routes, and responsive layouts have zero horizontal overflow across desktop, tablet, and mobile', async ({
    page,
  }) => {
    const viewports = [
      { name: 'desktop', width: 1440, height: 900 },
      { name: 'tablet', width: 768, height: 1024 },
      { name: 'mobile', width: 375, height: 812 },
    ];

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/');

      await expect(
        page.getByRole('heading', { name: /Your Documents\. Your Answers\. Instantly\./i })
      ).toBeVisible();

      const hasHorizontalOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
      );
      expect(hasHorizontalOverflow, `Unexpected horizontal overflow on ${vp.name}`).toBe(false);
    }

    // Verify legal links work cleanly
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/privacy');
    await expect(page.getByRole('heading', { name: /Privacy Policy/i })).toBeVisible();

    await page.goto('/terms');
    await expect(page.getByRole('heading', { name: /Terms of Service/i })).toBeVisible();
  });

  test('Protected routes redirect unauthenticated visitors to /login and forms validate inputs', async ({
    page,
  }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);

    // Invalid empty login shows user-friendly validation error
    await page.getByRole('button', { name: /Sign In/i }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: /enter both your email address and password/i })
    ).toBeVisible();

    // Registration form validates password strength
    await page.goto('/register');
    await page.getByLabel(/Full name/i).fill('QA Tester');
    await page.getByLabel(/Email address/i).fill('weak@example.com');
    await page.getByLabel(/^Password$/i).fill('weak');
    await page.getByLabel(/Confirm password/i).fill('weak');
    await page.getByRole('button', { name: /Create Account/i }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: /password strength requirements/i })
    ).toBeVisible();
  });

  test('Complete 13-step E2E user journey: Register -> Login -> Upload PDF -> Chat & Citations -> PDF Preview -> Version v2 -> Settings -> Delete', async ({
    page,
  }) => {
    const email = `e2e-${Date.now()}@documind.ai`;
    const password = 'Password123';

    const v1Path = path.join(os.tmpdir(), `documind-e2e-v1-${Date.now()}.pdf`);
    const v2Path = path.join(os.tmpdir(), `documind-e2e-v2-${Date.now()}.pdf`);
    await fs.writeFile(
      v1Path,
      buildMinimalPdfBuffer('Enterprise SLA Agreement Version 1: Standard support response time is 24 hours.')
    );
    await fs.writeFile(
      v2Path,
      buildMinimalPdfBuffer('Enterprise SLA Agreement Version 2: Priority support response time is 1 hour.')
    );
    tmpFiles.push(v1Path, v2Path);

    // 1. Open landing page and click Start for Free
    await page.goto('/');
    await page.getByRole('link', { name: /Start for Free/i }).click();
    await expect(page).toHaveURL(/\/register/);

    // 2. Register user
    await page.getByLabel(/Full name/i).fill('E2E Reviewer');
    await page.getByLabel(/Email address/i).fill(email);
    await page.getByLabel(/^Password$/i).fill(password);
    await page.getByLabel(/Confirm password/i).fill(password);
    await page.getByRole('button', { name: /Create Account/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole('heading', { name: /Welcome back, E2E/i })).toBeVisible();

    // 3. Logout and log back in
    await page.getByRole('button', { name: /Logout/i }).click();
    await expect(page).toHaveURL(/\/login/);

    await page.getByLabel(/Email address/i).fill(email);
    await page.getByLabel(/Password/i).fill(password);
    await page.getByRole('button', { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    // 4 & 5. Upload PDF via My Documents inline uploader and confirm Completed
    await page.getByRole('link', { name: /My Documents/i }).click();
    await expect(page).toHaveURL(/\/documents/);
    await page.getByRole('button', { name: /Upload PDF/i }).click();
    await page.locator('input[type="file"]').setInputFiles(v1Path);

    await expect(page.getByText(/Indexed and ready for grounded AI/i)).toBeVisible();
    await expect(page.getByText('Completed').first()).toBeVisible();

    // 6, 7, 8 & 9. Open AI Chat, ask question, verify answer + citation + PDF preview modal
    await page.getByRole('link', { name: /AI Chat/i }).click();
    await expect(page).toHaveURL(/\/chat/);

    const chatInput = page.getByLabel(/Ask a question about your uploaded PDFs/i);
    await chatInput.fill('What is the support response time in the Enterprise SLA Agreement?');
    await page.getByRole('button', { name: /Send question/i }).click();

    await expect(page.getByText(/24 hours/i).first()).toBeVisible();
    await expect(page.getByText(/Page 1/i).first()).toBeVisible();

    // Click citation to open PDF Preview Modal
    await page.locator('button[title*="Open"]').first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText(/Cited Passage/i)).toBeVisible();
    await page.getByRole('button', { name: /Close PDF preview/i }).click();

    // 10 & 11. Upload newer version v2 from My Documents and verify v2 answer replaces v1
    await page.getByRole('link', { name: /My Documents/i }).click();
    await page.getByTitle('Upload new version').first().click();
    const modal = page.getByRole('dialog');
    await modal.locator('input[type="file"]').setInputFiles(v2Path);
    await modal.getByRole('button', { name: /Upload v2/i }).click();

    await expect(page.getByText('v2').first()).toBeVisible();

    await page.getByRole('link', { name: /AI Chat/i }).click();
    await page.getByRole('button', { name: /New Chat/i }).click();
    await page
      .getByLabel(/Ask a question about your uploaded PDFs/i)
      .fill('What is the support response time in the Enterprise SLA Agreement?');
    await page.getByRole('button', { name: /Send question/i }).click();
    await expect(page.getByText(/1 hour/i).first()).toBeVisible();

    // Settings check (update profile name)
    await page.getByRole('link', { name: /Settings/i }).click();
    await expect(page).toHaveURL(/\/settings/);
    await page.getByLabel(/Full name/i).fill('E2E Updated Name');
    await page.getByRole('button', { name: /Save Changes/i }).click();
    await expect(page.getByText(/Profile updated successfully/i)).toBeVisible();

    // 12 & 13. Delete document and confirm it is permanently unavailable in chat
    await page.getByRole('link', { name: /My Documents/i }).click();
    await page.getByTitle('Delete document').first().click();
    await page.getByRole('button', { name: /Delete Permanently/i }).click();
    await expect(page.getByText(/No documents uploaded yet/i)).toBeVisible();

    await page.getByRole('link', { name: /AI Chat/i }).click();
    await page.getByRole('button', { name: /New Chat/i }).click();
    await page
      .getByLabel(/Ask a question about your uploaded PDFs/i)
      .fill('What is the support response time in the Enterprise SLA Agreement?');
    await page.getByRole('button', { name: /Send question/i }).click();
    await expect(page.getByText(/could not be found/i)).toBeVisible();
  });
});
