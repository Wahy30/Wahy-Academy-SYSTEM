// GET /api/system/jobs-status — فحص خارجي للـcron والجوبز (مواصفة المنسّق 5 ديسمبر).
// عام، قراءة بس، HTTP 200 دايمًا مع ok:false، ومن غير أسماء hooks أو نصوص أخطاء.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { cronHeartbeatKey } from '../src/worker/cron';
import { frt } from './support/families-harness';
import { call, count } from './support/harness';

const path = '/api/system/jobs-status';
const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();
async function get() { const r = await call(frt, 'GET', path); return { status: r.status, body: await r.json<Record<string, any>>() }; }
async function heartbeat(name: 'every5m' | 'daily', value: unknown) {
  await env.DB.prepare(`INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)
    ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at,deleted_at=NULL`)
    .bind(ulid(), cronHeartbeatKey(name), JSON.stringify(value), new Date().toISOString()).run();
}
const okPulse = (name: 'every5m' | 'daily', msAgo: number, failed: string[] = []) => {
  const at = iso(msAgo);
  return name === 'every5m'
    ? { at, status: 'success', duration_ms: 12, last_success_at: at, result: { outbox: { done: 0, retry: 0, failed: 0, skipped: 0 }, jobs: { advanced: 0, done: 0, error: 0, failed: 0, skipped: 0 }, hooks: { hooks: 16, failed }, outbox_failed: false, outbox_alert_failed: false } }
    : { at, status: 'success', duration_ms: 12, last_success_at: at, result: { today: '2026-12-05', hooks: 16, failed } };
};
async function job(status: string, error: string | null = null) {
  await env.DB.prepare("INSERT INTO jobs(id,type,status,payload_json,cursor,error,created_at,updated_at) VALUES(?1,'FAKE_PRIVATE_JOB_TYPE',?2,'{}',NULL,?3,?4,?4)")
    .bind(ulid(), status, error, new Date().toISOString()).run();
}
beforeEach(async () => {
  await env.DB.prepare("DELETE FROM settings WHERE key IN (?1,?2)").bind(cronHeartbeatKey('every5m'), cronHeartbeatKey('daily')).run();
  await env.DB.prepare('DELETE FROM jobs').run();
});

describe('GET /api/system/jobs-status', () => {
  it('نبضات سليمة ومفيش جوبز فاشلة ← ok:true من غير مشاكل', async () => {
    await heartbeat('every5m', okPulse('every5m', 120_000)); await heartbeat('daily', okPulse('daily', 3_600_000));
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body).toMatchObject({ ok: true, problems: [], cron: { every5m: { result: 'success', stale: false, failed_hooks_count: 0 }, daily: { result: 'success', stale: false } }, jobs: { queued_count: 0, running_count: 0, failed_count: 0 } });
    expect(typeof body.checked_at).toBe('string');
    expect(typeof body.env).toBe('string'); // اسم البيئة مش سر، والقيمة بتتغير مع بيئة التشغيل
  });
  it('every5m أقدم من 30 دقيقة ← ok:false و every5m_stale', async () => {
    await heartbeat('every5m', okPulse('every5m', 31 * 60_000)); await heartbeat('daily', okPulse('daily', 60_000));
    const { body } = await get();
    expect(body.ok).toBe(false); expect(body.problems).toContain('every5m_stale');
    expect(body.cron.every5m.stale).toBe(true);
    expect(body.cron.every5m.age_seconds).toBeGreaterThanOrEqual(1800);
  });
  it('daily أقدم من 26 ساعة ← daily_stale', async () => {
    await heartbeat('every5m', okPulse('every5m', 60_000)); await heartbeat('daily', okPulse('daily', 93_601_000));
    const { body } = await get();
    expect(body.ok).toBe(false); expect(body.problems).toContain('daily_stale'); expect(body.cron.daily.stale).toBe(true);
  });
  it('مفيش نبضات ← cron_never_ran وقيم null مش أصفار', async () => {
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body.problems).toContain('cron_never_ran');
    for (const k of ['every5m', 'daily']) {
      expect(body.cron[k]).toMatchObject({ last_run_at: null, age_seconds: null, last_success_at: null, result: 'unknown', stale: false });
    }
  });
  it('جوب فاشل ← jobs_failed', async () => {
    await heartbeat('every5m', okPulse('every5m', 60_000)); await heartbeat('daily', okPulse('daily', 60_000));
    await job('failed', 'FAKE_PRIVATE_JOB_ERROR');
    const { body } = await get();
    expect(body.ok).toBe(false); expect(body.problems).toContain('jobs_failed'); expect(body.jobs.failed_count).toBe(1);
  });
  it('الرد مفيهوش أسماء hooks ولا نصوص أخطاء ولا payload', async () => {
    await heartbeat('every5m', okPulse('every5m', 60_000, ['FAKE_HOOK_NAME'])); await heartbeat('daily', okPulse('daily', 60_000));
    await job('failed', 'FAKE_PRIVATE_JOB_ERROR');
    const { body } = await get();
    const text = JSON.stringify(body);
    expect(text).not.toContain('FAKE_HOOK_NAME'); expect(text).not.toContain('FAKE_PRIVATE_JOB_ERROR'); expect(text).not.toContain('FAKE_PRIVATE_JOB_TYPE');
    expect(body.cron.every5m.failed_hooks_count).toBe(1); // العدد بس
  });
  it('الراوت مبيكتبش: settings و jobs و audit_log زي ما هما', async () => {
    await heartbeat('every5m', okPulse('every5m', 60_000)); await heartbeat('daily', okPulse('daily', 60_000));
    const before = [await count('SELECT COUNT(*) AS n FROM settings'), await count('SELECT COUNT(*) AS n FROM jobs'), await count('SELECT COUNT(*) AS n FROM audit_log')];
    await get(); await get();
    const after = [await count('SELECT COUNT(*) AS n FROM settings'), await count('SELECT COUNT(*) AS n FROM jobs'), await count('SELECT COUNT(*) AS n FROM audit_log')];
    expect(after).toEqual(before);
  });
  it('من غير دخول بيشتغل (راوت عام)', async () => {
    await heartbeat('every5m', okPulse('every5m', 60_000)); await heartbeat('daily', okPulse('daily', 60_000));
    const r = await call(frt, 'GET', path); // مفيش role ولا token
    expect(r.status).toBe(200);
    expect((await r.json<{ ok: boolean }>()).ok).toBe(true);
  });
});
