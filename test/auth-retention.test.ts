// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Phase 1 B2: bounded, idempotent, audited cleanup of old user_sessions and login_attempts through the daily cron.
// Fictional rows only (fake hashes, documentation IPs). Retention periods are proposals, not owner-approved.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { RATE_LIMIT } from '../src/modules/core/auth';
import { AUTH_RETENTION } from '../src/modules/core/auth-cleanup';
import { runDaily, runEvery5m } from '../src/worker/cron';
import { module as core } from '../src/modules/core/module';
import { buildRuntime } from '../src/worker/registry';
import { PW, resetAuth, seedUser, send } from './support/auth-harness';
const rt = buildRuntime([core]);

const DAY = 86_400_000;
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// resetAuth intentionally preserves append-only audit receipts; reserve three distinct daily ticks per test.
const TEST_START = Date.parse('2026-11-28T10:00:00.000Z');
let now = new Date(TEST_START), testIndex = 0;
const ago = (days: number) => new Date(now.getTime() - days * DAY).toISOString();
const count = async (sql: string, ...p: unknown[]) => (await env.DB.prepare(sql).bind(...p).first<{ n: number }>())!.n;
const ids = async (table: string) => (await env.DB.prepare(`SELECT id FROM ${table} ORDER BY id`).all<{ id: string }>()).results.map((r) => r.id);
// audit_log is append-only, so each test measures only the purge rows it added.
const PURGE_SQL = "FROM audit_log WHERE entity = ?1 AND action = 'retention_purge' AND rowid > ?2";
let auditBase = 0;
const purgeAudits = (table: string) => count(`SELECT COUNT(*) AS n ${PURGE_SQL}`, table, auditBase);
const run = (at = now, db = env.DB, APP_ENV: 'local'|'staging'|'production' = 'local') => runDaily({...env, DB: db, APP_ENV}, rt, at);
const tick = async (at = now) => expect((await run(at)).failed).toEqual([]);

let userId = '';
beforeEach(async () => {
  await resetAuth();
  now = new Date(TEST_START + testIndex++ * 3 * DAY);
  auditBase = await count('SELECT COALESCE(MAX(rowid), 0) AS n FROM audit_log');
  expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity IN ('user_sessions','login_attempts') AND action='retention_purge' AND entity_id IN (?1,?2,?3)", ...[0,1,2].map(d=>new Date(now.getTime()+d*DAY).toISOString()))).toBe(0);
  userId = (await seedUser('sales')).id;
});

async function session(id: string, expiresAt: string, deletedAt: string | null = null, updatedAt = ago(60), stage = 'full') {
  await env.DB.prepare(
    `INSERT INTO user_sessions (id, user_id, token_hash, stage, expires_at, created_at, updated_at, deleted_at)
     VALUES (?1, ?2, ?3, ?7, ?4, ?5, ?8, ?6)`,
  ).bind(id, userId, `fake-token-hash-${id}`, expiresAt, ago(60), deletedAt, stage, updatedAt).run();
}
async function attempt(id: string, updatedAt: string, lockedUntil: string | null = null, firstFailAt = updatedAt) {
  await env.DB.prepare(
    `INSERT INTO login_attempts (id, key_hash, fail_count, first_fail_at, locked_until, created_at, updated_at)
     VALUES (?1, ?2, 3, ?5, ?4, ?5, ?3)`,
  ).bind(id, `fake-key-hash-${id}`, updatedAt, lockedUntil, firstFailAt).run();
}

it('retention outlives the rate-limit window and lock, so cleanup never resets a live counter', () => {
  expect(AUTH_RETENTION.loginAttemptDays * DAY).toBeGreaterThan(RATE_LIMIT.windowMs + RATE_LIMIT.lockMs);
  expect(AUTH_RETENTION.sessionDays).toBeGreaterThan(0);
});

it('deletes only sessions past retention, keeps recent and live ones, and audits counts and cutoff only', async () => {
  await session('s_old_expired', ago(AUTH_RETENTION.sessionDays + 1));
  await session('s_old_revoked', new Date(now.getTime() + DAY).toISOString(), ago(AUTH_RETENTION.sessionDays + 2));
  await session('s_recent_expired', ago(AUTH_RETENTION.sessionDays - 1));
  await session('s_recent_revoked', ago(1), ago(1));
  await session('s_live', new Date(now.getTime() + DAY).toISOString());
  await session('s_live_mfa', new Date(now.getTime() + DAY).toISOString(), null, ago(60), 'mfa_pending');
  await session('s_boundary', ago(AUTH_RETENTION.sessionDays));
  await session('s_recent_revoke_old_expiry', ago(40), ago(1));
  await session('s_recent_update', ago(40), null, ago(1));
  await session('s_invalid', '');
  await tick();
  expect(await ids('user_sessions')).toEqual(['s_boundary','s_invalid','s_live','s_live_mfa','s_recent_expired','s_recent_revoke_old_expiry','s_recent_revoked','s_recent_update']);
  const audit = await env.DB.prepare(`SELECT actor,entity_id,user_id,request_id,before_json,after_json ${PURGE_SQL}`).bind('user_sessions', auditBase).all();
  expect(audit.results).toEqual([{actor:'cron:daily',entity_id:now.toISOString(),user_id:null,request_id:null,before_json:null,after_json:JSON.stringify({count:2,cutoff:ago(AUTH_RETENTION.sessionDays)})}]);
});

it('deletes only stale unlocked rate-limit rows', async () => {
  await attempt('a_old', ago(AUTH_RETENTION.loginAttemptDays + 1));
  await attempt('a_old_lock_ended', ago(AUTH_RETENTION.loginAttemptDays + 1), ago(AUTH_RETENTION.loginAttemptDays));
  await attempt('a_old_still_locked', ago(AUTH_RETENTION.loginAttemptDays + 1), new Date(now.getTime() + 60_000).toISOString());
  await attempt('a_recent', ago(1));
  await attempt('a_boundary', ago(AUTH_RETENTION.loginAttemptDays));
  await attempt('a_first_recent', ago(20), null, new Date(now.getTime()-60000).toISOString());
  await attempt('a_first_inside_retention', ago(20), null, ago(2));
  await attempt('a_invalid', '');
  await tick();
  expect(await ids('login_attempts')).toEqual(['a_boundary','a_first_inside_retention','a_first_recent','a_invalid','a_old_still_locked','a_recent']);
  const audit=await env.DB.prepare(`SELECT actor,entity_id,user_id,request_id,before_json,after_json ${PURGE_SQL}`).bind('login_attempts',auditBase).all();
  expect(audit.results).toEqual([{actor:'cron:daily',entity_id:now.toISOString(),user_id:null,request_id:null,before_json:null,after_json:JSON.stringify({count:2,cutoff:ago(AUTH_RETENTION.loginAttemptDays)})}]);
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
  await env.DB.batch(Array.from({ length: total }, (_, i) => env.DB.prepare(
    'INSERT INTO login_attempts(id,key_hash,first_fail_at,created_at,updated_at) VALUES(?1,?2,?3,?3,?3)'
  ).bind('a_'+String(i).padStart(4,'0'),'fake-attempt-'+i,ago(AUTH_RETENTION.loginAttemptDays+1))));
  await tick();
  for(const table of ['user_sessions','login_attempts'])expect(await ids(table)).toHaveLength(extra);
  await tick();
  for(const table of ['user_sessions','login_attempts']){expect(await ids(table)).toHaveLength(extra);expect(await purgeAudits(table)).toBe(1);}
  await tick(new Date(now.getTime()+DAY));
  for(const table of ['user_sessions','login_attempts']){expect(await ids(table)).toEqual([]);expect(await purgeAudits(table)).toBe(2);}
  await tick(new Date(now.getTime()+2*DAY));
  for(const table of ['user_sessions','login_attempts'])expect(await purgeAudits(table)).toBe(2);
});

it('a real current lock and a real current session survive the cleanup', async () => {
  const u = await seedUser('sales');
  for (let i = 0; i < RATE_LIMIT.maxFails; i++) await send('POST', '/auth/login', { body: { username: u.username, password: `wrong-${i}-fictional` }, ip: `192.0.2.${10 + i}` });
  const ok = await seedUser('marketing');
  const login = await send('POST', '/auth/login', { body: { username: ok.username, password: PW }, ip: '192.0.2.77' });
  expect(login.status).toBe(200);
  expect((await run(new Date())).failed).toEqual([]);
  expect((await send('POST', '/auth/login', { body: { username: u.username, password: PW }, ip: '192.0.2.99' })).status).toBe(429);
  expect((await send('GET', '/auth/me', { cookie: login.cookie })).status).toBe(200);
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('runs only on the daily hook in local/staging, never on the five-minute hook or in production',async()=>{
  await attempt('a',ago(20));await session('s',ago(40));
  expect(rt.daily.some(h=>h.key==='core.authRetention')).toBe(true);
  expect(rt.every5m.some(h=>h.key==='core.authRetention')).toBe(false);
  expect((await runEvery5m({...env,APP_ENV:'local'},rt,now)).failed).toEqual([]);
  expect((await run(now,env.DB,'production')).failed).toEqual([]);
  expect(await ids('login_attempts')).toEqual(['a']);expect(await ids('user_sessions')).toEqual(['s']);
  expect(await purgeAudits('login_attempts')).toBe(0);expect(await purgeAudits('user_sessions')).toBe(0);
  expect((await run(now,env.DB,'staging')).failed).toEqual([]);
  expect(await ids('login_attempts')).toEqual([]);expect(await ids('user_sessions')).toEqual([]);
});

it('rolls back both deletes and their receipts on a failing final audit write, then allows retry',async()=>{
  await attempt('a',ago(20));await session('s',ago(40));
  const real=env.DB,db=Object.create(real) as D1Database;db.prepare=real.prepare.bind(real);let once=true;
  db.batch=async statements=>{if(!once)return real.batch(statements);once=false;return real.batch([...statements.slice(0,-1),real.prepare('INSERT INTO tx_guards(ok) VALUES(NULL)')]);};
  expect((await run(now,db)).failed).toEqual(['core.authRetention']);
  expect(await ids('login_attempts')).toEqual(['a']);expect(await ids('user_sessions')).toEqual(['s']);
  expect(await purgeAudits('login_attempts')).toBe(0);expect(await purgeAudits('user_sessions')).toBe(0);
  await tick();expect(await ids('login_attempts')).toEqual([]);expect(await ids('user_sessions')).toEqual([]);
  expect(await purgeAudits('login_attempts')).toBe(1);expect(await purgeAudits('user_sessions')).toBe(1);
});

it('aborts the whole batch if a selected login counter gets refreshed and locked before commit',async()=>{
  await attempt('a',ago(20));await session('s',ago(40));
  const real=env.DB,db=Object.create(real) as D1Database;db.prepare=real.prepare.bind(real);let once=true;
  db.batch=async statements=>{if(once){once=false;await real.prepare('UPDATE login_attempts SET updated_at=?1,first_fail_at=?1,locked_until=?2 WHERE id=?3').bind(now.toISOString(),new Date(now.getTime()+RATE_LIMIT.lockMs).toISOString(),'a').run();}return real.batch(statements);};
  expect((await run(now,db)).failed).toEqual(['core.authRetention']);
  expect(await ids('login_attempts')).toEqual(['a']);expect(await ids('user_sessions')).toEqual(['s']);
  expect(await purgeAudits('login_attempts')).toBe(0);expect(await purgeAudits('user_sessions')).toBe(0);
});
