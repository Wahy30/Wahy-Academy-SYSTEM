// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Phase 1 B1 (TASKS.md backlog «قفل المالك بالـ username»): describes the open gap WITHOUT changing behaviour.
// The account-wide username lock is an intentional tradeoff (DEPLOY.md:58, docs/OWNER-DECISIONS.md P12); changing it
// is an owner decision. Options: docs/LOCKOUT_OPTIONS.md §7. Flip it.fails to it once a decision is implemented.
// Fictional fixtures only (192.0.2.0/24 documentation IPs).
import { beforeEach, expect, it } from 'vitest';
import { RATE_LIMIT } from '../src/modules/core/auth';
import { PW, resetAuth, seedUser, send } from './support/auth-harness';

beforeEach(resetAuth);

it.fails('OPEN (owner decision): wrong passwords from other IPs lock the owner out of their own IP', async () => {
  const owner = await seedUser('owner', { totp: true });
  for (let i = 0; i < RATE_LIMIT.maxFails; i++) {
    expect((await send('POST', '/auth/login', { body: { username: owner.username, password: `wrong-${i}-fictional` }, ip: `192.0.2.${10 + i}` })).status).toBe(401);
  }
  // Desired once decided: the owner, from an IP that never failed, still reaches the second factor.
  expect(await send('POST', '/auth/login', { body: { username: owner.username, password: PW }, ip: '192.0.2.200' })).toMatchObject({ status: 200, json: { next: 'totp' } });
});

it('current behaviour (kept until the owner decides): the owner is locked for the lock period', async () => {
  const owner = await seedUser('owner', { totp: true });
  for (let i = 0; i < RATE_LIMIT.maxFails; i++) await send('POST', '/auth/login', { body: { username: owner.username, password: `wrong-${i}-fictional` }, ip: `192.0.2.${30 + i}` });
  expect(await send('POST', '/auth/login', { body: { username: owner.username, password: PW }, ip: '192.0.2.201' })).toMatchObject({ status: 429, json: { error: { code: 'rate_limited' } } });
});
