// QA-I38: staging-only manual jobs drain (owner) while the 5-minute cron is disabled on staging.
import { beforeEach, expect, it } from 'vitest';
import { loginFull, resetAuth, seedUser, send } from './support/auth-harness';

beforeEach(resetAuth);
const staging = { APP_ENV: 'staging' } as const;

it('does not exist outside staging, even for the owner', async () => {
  const cookie = await loginFull(await seedUser('owner', { totp: true }));
  const r = await send('POST', '/system/jobs/run-once', { cookie });
  expect(r.status).toBe(404);
}, 120000);

it('on staging: unauthenticated 401, non-owner roles 403, owner drains one tick', async () => {
  expect((await send('POST', '/system/jobs/run-once', { envOverride: staging })).status).toBe(401);
  for (const role of ['admin', 'sales', 'teacher'] as const) {
    const cookie = await loginFull(await seedUser(role, ...(role === 'admin' ? [{ totp: true } as const] : [])));
    expect((await send('POST', '/system/jobs/run-once', { cookie, envOverride: staging })).status).toBe(403);
  }
  const cookie = await loginFull(await seedUser('owner', { totp: true }));
  const r = await send('POST', '/system/jobs/run-once', { cookie, envOverride: staging });
  expect(r.status).toBe(200);
  expect(r.json).toEqual({ ok: true, env: 'staging', batches: 5, jobs: { advanced: 0, done: 0, error: 0, failed: 0, skipped: 0 } });
}, 120000);

it('accepts an optional batches cap (1..100) for draining long backfills, default and bad input safe', async () => {
  const cookie = await loginFull(await seedUser('owner', { totp: true }));
  for (const q of ['batches=0', 'batches=101', 'batches=abc', 'batches=1.5']) {
    expect((await send('POST', '/system/jobs/run-once?' + q, { cookie, envOverride: staging })).status).toBe(400);
  }
  const r = await send('POST', '/system/jobs/run-once?batches=100', { cookie, envOverride: staging });
  expect(r.status).toBe(200);
  expect(r.json).toEqual({ ok: true, env: 'staging', batches: 100, jobs: { advanced: 0, done: 0, error: 0, failed: 0, skipped: 0 } });
}, 120000);
