// Proposed fix tests (not merged): S1 last-owner race and S2 non-boolean "active". Fake data only.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { loginFull, resetAuth, seedUser, send } from './support/auth-harness';

beforeEach(resetAuth);

const activeOwners = async () =>
  (await env.DB.prepare(`SELECT COUNT(*) AS n FROM users WHERE role = 'owner' AND active = 1 AND deleted_at IS NULL`).first<{ n: number }>())!.n;

describe('S1: two owners changing each other at the same time', () => {
  it('at least one active owner remains', async () => {
    for (let round = 0; round < 6; round++) {
      await resetAuth();
      const a = await seedUser('owner', { totp: true });
      const b = await seedUser('owner', { totp: true });
      const ca = await loginFull(a, `10.7.${round}.1`);
      const cb = await loginFull(b, `10.7.${round}.2`);
      const [r1, r2] = await Promise.all([
        send('PATCH', `/users/${b.id}`, { cookie: ca, body: round % 2 === 0 ? { role: 'admin' } : { active: false } }),
        send('PATCH', `/users/${a.id}`, { cookie: cb, body: round % 2 === 0 ? { active: false } : { role: 'admin' } }),
      ]);
      expect(await activeOwners(), `round ${round}: statuses ${r1.status}/${r2.status}`).toBeGreaterThanOrEqual(1);
      expect([r1.status, r2.status].filter((s) => s === 200).length).toBeLessThanOrEqual(1);
    }
  });
});

describe('S2: non-boolean "active" is a validation error', () => {
  it('rejects strings, numbers and null without deactivating or logging out the user', async () => {
    const owner = await seedUser('owner', { totp: true });
    const cookie = await loginFull(owner, '10.8.0.1');
    const target = await seedUser('sales');
    const tc = await loginFull(target, '10.8.0.2');
    for (const value of ['false', 'true', 1, 0, 'no', null, '']) {
      const r = await send('PATCH', `/users/${target.id}`, { cookie, body: { active: value } });
      expect(r.status, `value ${JSON.stringify(value)}`).toBe(400);
    }
    const row = await env.DB.prepare('SELECT active, auth_version FROM users WHERE id = ?1').bind(target.id).first<{ active: number; auth_version: number }>();
    expect(row).toMatchObject({ active: 1, auth_version: 0 });
    expect((await send('GET', '/auth/me', { cookie: tc })).status).toBe(200);
    expect((await send('PATCH', `/users/${target.id}`, { cookie, body: { active: false } })).status).toBe(200);
  });
});
