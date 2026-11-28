// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Phase 1 B1 (TASKS.md backlog «قفل المالك بالـ username»): wrong passwords from other IPs must not lock out
// an account protected by a second factor. Fictional fixtures only (192.0.2.0/24 documentation IPs).
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { RATE_LIMIT, usernameKey } from '../src/modules/core/auth';
import { codeFor, PW, resetAuth, seedUser, send, wrongCode } from './support/auth-harness';

beforeEach(resetAuth);

const attack = async (username: string, base: number) => {
  for (let i = 0; i < RATE_LIMIT.maxFails; i++) {
    expect((await send('POST', '/auth/login', { body: { username, password: `wrong-${i}-fictional` }, ip: `192.0.2.${base + i}` })).status).toBe(401);
  }
};

it.each(['owner', 'admin'] as const)('distributed wrong passwords do not lock the %s out of their own IP', async (role) => {
  const u = await seedUser(role, { totp: true });
  await attack(u.username, 10);
  const r = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '192.0.2.200' });
  expect(r).toMatchObject({ status: 200, json: { next: 'totp' } });
  const v = await send('POST', '/auth/2fa/verify', { body: { code: await codeFor(u.secret!) }, cookie: r.cookie, ip: '192.0.2.200' });
  expect(v.status).toBe(200);
  expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE key_hash = ?1 AND locked_until IS NOT NULL').bind(await usernameKey(u.username)).first<{ n: number }>()).toEqual({ n: 0 });
});

it('the attacking IP is still locked for that account after repeated wrong passwords', async () => {
  const u = await seedUser('owner', { totp: true });
  for (let i = 0; i < RATE_LIMIT.maxFails; i++) await send('POST', '/auth/login', { body: { username: u.username, password: `wrong-${i}-fictional` }, ip: '192.0.2.40' });
  expect((await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '192.0.2.40' })).status).toBe(429);
});

it('wrong second-factor codes (which need the password) still lock the account everywhere', async () => {
  const u = await seedUser('owner', { totp: true });
  const r = await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '192.0.2.60' });
  for (let i = 0; i < RATE_LIMIT.maxFails; i++) {
    expect((await send('POST', '/auth/2fa/verify', { body: { code: await wrongCode(u.secret!) }, cookie: r.cookie, ip: `192.0.2.${61 + i}` })).status).toBe(401);
  }
  expect((await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '192.0.2.90' })).status).toBe(429);
});

it('accounts without a second factor keep the account-wide lock', async () => {
  const u = await seedUser('sales');
  await attack(u.username, 100);
  expect((await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '192.0.2.220' })).status).toBe(429);
});
