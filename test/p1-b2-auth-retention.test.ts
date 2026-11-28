// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Phase 1 B2: bounded, idempotent, audited cleanup of old user_sessions and login_attempts through the 5-minute cron.
// Fictional rows only (fake hashes, documentation IPs). Retention periods are proposals, not owner-approved.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { RATE_LIMIT } from '../src/modules/core/auth';
import { AUTH_RETENTION } from '../src/modules/core/auth-cleanup';
import { runEvery5m } from '../src/worker/cron';
import { PW, resetAuth, rt, seedUser, send } from './support/auth-harness';

const DAY = 86_400_000;
const now = new Date('2026-11-28T10:00:00.000Z');
const ago = (days: number) => new Date(now.getTime() - days * DAY).toISOString();
const count = async (sql: string, ...p: unknown[]) => (await env.DB.prepare(sql).bind(...p).first<{ n: number }>())!.n;
const ids = async (table: string) => (await env.DB.prepare(`SELECT id FROM ${table} ORDER BY id`).all<{ id: string }>()).results.map((r) => r.id);
// audit_log is append-only, so each test measures only the purge rows it added.
const PURGE_SQL = "FROM audit_log WHERE entity = ?1 AND action = 'retention_purge' AND rowid > ?2";
let auditBase = 0;
const purgeAudits = (table: string) => count(`SELECT COUNT(*) AS n ${PURGE_SQL}`, table, auditBase);
const tick = async () => expect((await runEvery5m(env, rt, now)).failed).toEqual([]);

let userId = '';
beforeEach(async () => {
  await resetAuth();
  auditBase = await count('SELECT COALESCE(MAX(rowid), 0) AS n FROM audit_log');
  userId = (await seedUser('sales')).id;
});

async function session(id: string, expiresAt: string, deletedAt: string | null = null) {
  await env.DB.prepare(
    `INSERT INTO user_sessions (id, user_id, token_hash, stage, expires_at, created_at, updated_at, deleted_at)
     VALUES (?1, ?2, ?3, 'full', ?4, ?5, ?5, ?6)`,
  ).bind(id, userId, `fake-token-hash-${id}`, expiresAt, ago(60), deletedAt).run();
}
async function attempt(id: string, updatedAt: string, lockedUntil: string | null = null) {
  await env.DB.prepare(
    `INSERT INTO login_attempts (id, key_hash, fail_count, first_fail_at, locked_until, created_at, updated_at)
     VALUES (?1, ?2, 3, ?3, ?4, ?3, ?3)`,
  ).bind(id, `fake-key-hash-${id}`, updatedAt, lockedUntil).run();
}

it('retention outlives the rate-limit window and lock, so cleanup never resets a live counter', () => {
  expect(AUTH_RETENTION.loginAttemptDays * DAY).toBeGreaterThan(RATE_LIMIT.windowMs + RATE_LIMIT.lockMs);
  expect(AUTH_RETENTION.sessionDays).toBeGreaterThan(0);
});

it('deletes only sessions past retention, keeps recent and live ones, and audits the deleted ids', async () => {
  await session('s_old_expired', ago(AUTH_RETENTION.sessionDays + 1));
  await session('s_old_revoked', new Date(now.getTime() + DAY).toISOString(), ago(AUTH_RETENTION.sessionDays + 2));
  await session('s_recent_expired', ago(AUTH_RETENTION.sessionDays - 1));
  await session('s_recent_revoked', ago(1), ago(1));
  await session('s_live', new Date(now.getTime() + DAY).toISOString());
  await tick();
  expect(await ids('user_sessions')).toEqual(['s_live', 's_recent_expired', 's_recent_revoked']);
  const audit = await env.DB.prepare(`SELECT after_json ${PURGE_SQL}`).bind('user_sessions', auditBase).all<{ after_json: string }>();
  expect(audit.results).toHaveLength(1);
  expect(JSON.parse(audit.results[0]!.after_json)).toMatchObject({ row_ids: ['s_old_expired', 's_old_revoked'], retention_days: AUTH_RETENTION.sessionDays });
});

it('deletes only stale unlocked rate-limit rows', async () => {
  await attempt('a_old', ago(AUTH_RETENTION.loginAttemptDays + 1));
  await attempt('a_old_lock_ended', ago(AUTH_RETENTION.loginAttemptDays + 1), ago(AUTH_RETENTION.loginAttemptDays));
  await attempt('a_old_still_locked', ago(AUTH_RETENTION.loginAttemptDays + 1), new Date(now.getTime() + 60_000).toISOString());
  await attempt('a_recent', ago(1));
  await tick();
  expect(await ids('login_attempts')).toEqual(['a_old_still_locked', 'a_recent']);
  expect(await purgeAudits('login_attempts')).toBe(1);
});

it('is idempotent: a second tick deletes nothing and writes no audit row', async () => {
  await session('s_old', ago(AUTH_RETENTION.sessionDays + 1));
  await attempt('a_old', ago(AUTH_RETENTION.loginAttemptDays + 1));
  await tick();
  const before = await count('SELECT COUNT(*) AS n FROM audit_log');
  await tick();
  expect(await count('SELECT COUNT(*) AS n FROM audit_log')).toBe(before);
  expect(await purgeAudits('user_sessions')).toBe(1);
  expect(await purgeAudits('login_attempts')).toBe(1);
});

it('is bounded to one page per table per tick', async () => {
  const extra = 20, total = AUTH_RETENTION.pageSize + extra;
  await env.DB.batch(Array.from({ length: total }, (_, i) => env.DB.prepare(
    `INSERT INTO user_sessions (id, user_id, token_hash, stage, expires_at, created_at, updated_at) VALUES (?1, ?2, ?3, 'full', ?4, ?4, ?4)`,
  ).bind(`s_${String(i).padStart(4, '0')}`, userId, `fake-token-hash-${i}`, ago(AUTH_RETENTION.sessionDays + 1 + i / 1000))));
  await tick();
  expect(await count('SELECT COUNT(*) AS n FROM user_sessions')).toBe(extra);
  await tick();
  expect(await count('SELECT COUNT(*) AS n FROM user_sessions')).toBe(0);
  expect(await purgeAudits('user_sessions')).toBe(2);
});

it('a real current lock and a real current session survive the cleanup', async () => {
  const u = await seedUser('sales');
  for (let i = 0; i < RATE_LIMIT.maxFails; i++) await send('POST', '/auth/login', { body: { username: u.username, password: `wrong-${i}-fictional` }, ip: `192.0.2.${10 + i}` });
  const ok = await seedUser('marketing');
  const login = await send('POST', '/auth/login', { body: { username: ok.username, password: PW }, ip: '192.0.2.77' });
  expect(login.status).toBe(200);
  await runEvery5m(env, rt, new Date());
  expect((await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '192.0.2.99' })).status).toBe(429);
  expect((await send('GET', '/auth/me', { cookie: login.cookie })).status).toBe(200);
});
