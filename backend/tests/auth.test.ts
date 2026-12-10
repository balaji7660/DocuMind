import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createTestApp,
  extractCookies,
  extractCsrfCookie,
  type TestContext,
} from './helpers/test-harness.js';

describe('Authentication & Session Security API', () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await createTestApp();
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('registers a new user, hashes password, sets HTTP-only cookie, and returns profile', async () => {
    const res = await request(ctx.app).post('/api/auth/register').send({
      name: 'Jane Doe',
      email: 'jane@example.com',
      password: 'Password123',
    });

    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({
      name: 'Jane Doe',
      email: 'jane@example.com',
    });
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(res.body.user.password_hash).toBeUndefined();
    expect(typeof res.body.csrfToken).toBe('string');

    const rawCookies = res.headers['set-cookie'] as unknown as string[];
    expect(rawCookies.some((c) => c.startsWith('documind_session=') && c.includes('HttpOnly'))).toBe(
      true
    );

    // Verify stored password is a bcrypt hash, never plain text
    const storedUser = await ctx.db.userRepo.findByEmail('jane@example.com');
    expect(storedUser).not.toBeNull();
    expect(storedUser!.passwordHash).not.toBe('Password123');
    expect(storedUser!.passwordHash.startsWith('$2')).toBe(true);

    // Verify /api/auth/me works with cookie
    const cookieHeader = extractCookies(rawCookies);
    const meRes = await request(ctx.app).get('/api/auth/me').set('Cookie', cookieHeader);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe('jane@example.com');
  });

  it('registers cleanly with only email and password when full name is omitted', async () => {
    const res = await request(ctx.app).post('/api/auth/register').send({
      email: 'minimal.user@example.com',
      password: 'Password123',
    });

    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe('minimal.user@example.com');
    expect(res.body.user.name).toBe('Minimal User');
  });

  it('rejects duplicate email registration with 409 Conflict', async () => {
    await request(ctx.app).post('/api/auth/register').send({
      name: 'Jane Doe',
      email: 'duplicate@example.com',
      password: 'Password123',
    });

    const second = await request(ctx.app).post('/api/auth/register').send({
      name: 'Jane Duplicate',
      email: 'DUPLICATE@example.com',
      password: 'Password123',
    });

    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('EMAIL_ALREADY_EXISTS');
  });

  it('rejects weak passwords during registration', async () => {
    const res = await request(ctx.app).post('/api/auth/register').send({
      name: 'Weak User',
      email: 'weak@example.com',
      password: 'short',
    });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('logs in with valid credentials and rejects invalid passwords', async () => {
    await request(ctx.app).post('/api/auth/register').send({
      name: 'Alex Rivera',
      email: 'alex@example.com',
      password: 'StrongPassword9',
    });

    const badRes = await request(ctx.app).post('/api/auth/login').send({
      email: 'alex@example.com',
      password: 'WrongPassword9',
    });
    expect(badRes.status).toBe(401);
    expect(badRes.body.error.code).toBe('INVALID_CREDENTIALS');

    const goodRes = await request(ctx.app).post('/api/auth/login').send({
      email: 'alex@example.com',
      password: 'StrongPassword9',
    });
    expect(goodRes.status).toBe(200);
    expect(goodRes.body.user.email).toBe('alex@example.com');
  });

  it('enforces CSRF protection on cookie-authenticated mutations and allows logout with CSRF token', async () => {
    const reg = await request(ctx.app).post('/api/auth/register').send({
      name: 'Csrf Tester',
      email: 'csrf@example.com',
      password: 'Password123',
    });

    const cookies = extractCookies(reg.headers['set-cookie']);
    const csrfToken = extractCsrfCookie(reg.headers['set-cookie']);

    // Missing CSRF header must be rejected with 403
    const forgedLogout = await request(ctx.app)
      .post('/api/auth/logout')
      .set('Cookie', cookies);
    expect(forgedLogout.status).toBe(403);
    expect(forgedLogout.body.error.code).toBe('CSRF_INVALID');

    // Valid CSRF token succeeds and clears cookie
    const validLogout = await request(ctx.app)
      .post('/api/auth/logout')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrfToken);
    expect(validLogout.status).toBe(200);

    const setCookies = validLogout.headers['set-cookie'] as unknown as string[];
    expect(
      setCookies.some((c) => c.startsWith('documind_session=;') || c.includes('Expires=Thu, 01 Jan 1970'))
    ).toBe(true);
  });

  it('updates profile name and changes password securely via authenticated endpoints', async () => {
    const reg = await request(ctx.app).post('/api/auth/register').send({
      name: 'Original Name',
      email: 'settings@example.com',
      password: 'Password123',
    });

    const cookies = extractCookies(reg.headers['set-cookie']);
    const csrf = extractCsrfCookie(reg.headers['set-cookie']);

    // Update profile name
    const profileRes = await request(ctx.app)
      .patch('/api/auth/me')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrf)
      .send({ name: 'Updated Name' });

    expect(profileRes.status).toBe(200);
    expect(profileRes.body.user.name).toBe('Updated Name');

    // Reject wrong current password
    const badChange = await request(ctx.app)
      .post('/api/auth/change-password')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrf)
      .send({ currentPassword: 'WrongPassword1', newPassword: 'NewPassword456' });
    expect(badChange.status).toBe(400);
    expect(badChange.body.error.code).toBe('INVALID_CURRENT_PASSWORD');

    // Succeed with valid current password
    const goodChange = await request(ctx.app)
      .post('/api/auth/change-password')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrf)
      .send({ currentPassword: 'Password123', newPassword: 'NewPassword456' });
    expect(goodChange.status).toBe(200);

    // Old password no longer works, new password works
    const oldLogin = await request(ctx.app).post('/api/auth/login').send({
      email: 'settings@example.com',
      password: 'Password123',
    });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(ctx.app).post('/api/auth/login').send({
      email: 'settings@example.com',
      password: 'NewPassword456',
    });
    expect(newLogin.status).toBe(200);
  });
});
