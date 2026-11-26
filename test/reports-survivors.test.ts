// Partial Task 10 — UNREVIEWED. Targeted regression tests for surviving guard mutations.
// The two auth guards are redundant on correctly registered HTTP routes, but not on direct calls.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import type { RouteHandler } from '../src/contracts/module';
import { authorize } from '../src/worker/rbac';
import * as api from '../src/modules/reports/api';
import * as service from '../src/modules/reports/service';
import { createCard, req, resetFamilies } from './support/families-harness';

beforeEach(resetFamilies);
const get = (path: string) => req('GET', path, 'marketing');
const at = '2026-01-01T00:00:00.000Z';
const monthQuery = { month: ['2026-03'] };

describe('reports defense in depth', () => {
  it('direct service calls reject an all-scope authorization for another permission', async () => {
    // HTTP RBAC already rejects this token on reports routes. Exercise the service boundary separately.
    const auth = authorize({ kind: 'service', tokenId: 'fake_token', scopes: ['families.read'] }, 'families.read')!;
    expect(auth.scope).toBe('all');
    const ctx = { db: env.DB, auth };
    await expect(service.funnel(ctx, { from: ['2026-03-01'], to: ['2026-04-01'] })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(service.hours(ctx, monthQuery)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(service.stopReasons(ctx, monthQuery)).rejects.toMatchObject({ code: 'forbidden' });
  });
  it('direct API handler without authorization throws the contract error, not a TypeError', async () => {
    // Normal HTTP requests cannot reach this state; protect the handler against missing middleware context.
    const c = { var: { auth: null }, env: { DB: env.DB }, req: { queries: () => monthQuery } } as unknown as Parameters<RouteHandler>[0];
    await expect(api.hours(c)).rejects.toMatchObject({ name: 'Error', code: 'unauthorized' });
  });
});

describe('reports month validation', () => {
  it.each(['/reports/hours', '/reports/stop-reasons'])('%s rejects the upper-bound overflow as validation', async (path) => {
    const r = await get(path + '?month=9999-12');
    expect(r.status).toBe(400);
    expect(r.json).toMatchObject({ error: { code: 'validation' } });
  });
});

async function fixture() {
  const familyId = (await createCard('+12125550180')).family.id;
  await env.DB.prepare("INSERT INTO teachers (id, name, gender, max_weekly_minutes, created_at, updated_at) VALUES ('t_survivor', 'Fake Teacher', 'male', 600, ?1, ?1)").bind(at).run();
  return (id: string, start: string, end: string | null, pkg = 'pkg_m30_w2') => {
    const childId = 'child_' + id;
    return env.DB.batch([
      env.DB.prepare("INSERT INTO children (id, family_id, name, created_at, updated_at) VALUES (?1, ?2, 'Fake Child', ?3, ?3)").bind(childId, familyId, at),
      env.DB.prepare(`INSERT INTO subscriptions (id, child_id, family_id, teacher_id, package_id, agreed_amount, currency, status, start_date, end_date, stop_reason_key, schedule_tz, created_at, updated_at)
        VALUES (?1, ?2, ?3, 't_survivor', ?4, 0, 'USD', ?5, ?6, ?7, ?8, 'Africa/Cairo', ?9, ?9)`)
        .bind(id, childId, familyId, pkg, end ? 'stopped' : 'active', start, end, end ? 'other' : null, at),
    ]);
  };
}

describe('reports previous-month comparison', () => {
  it.each([
    ['2026-02', '2026-01'], ['2026-03', '2026-02'], ['2026-04', '2026-03'],
    ['2026-05', '2026-04'], ['2026-06', '2026-05'], ['2026-07', '2026-06'],
    ['2026-08', '2026-07'], ['2026-09', '2026-08'], ['2026-10', '2026-09'],
  ])('%s reads the padded previous month %s', async (month, previous) => {
    const ins = await fixture();
    await ins('prior', previous + '-01', previous + '-15');
    const r = await get('/reports/stop-reasons?month=' + month);
    expect(r.status).toBe(200);
    expect(r.json.previous_month).toBe(previous);
    expect(r.json.reasons).toEqual([{
      stop_reason_key: 'other', count: 0, hours: 0, small_sample: true,
      previous_count: 1, previous_hours: 4.33, previous_small_sample: true, count_delta: -1, hours_delta: -4.33,
    }]);
  });
  it('rounds the difference of two source-rounded hours to two decimals', async () => {
    const ins = await fixture();
    await ins('prior', '2026-02-01', '2026-02-15', 'pkg_m60_w4');
    await ins('current', '2026-03-01', '2026-03-15');
    const r = await get('/reports/stop-reasons?month=2026-03');
    expect(r.status).toBe(200);
    const row = r.json.reasons[0];
    expect(row).toMatchObject({ hours: 4.33, previous_hours: 17.33 });
    // 4.33 - 17.33 is -12.999999999999998 in IEEE-754, not exactly -13.
    expect(row.hours - row.previous_hours).not.toBe(-13);
    expect(row.hours_delta).toBe(-13);
  });
});

describe('reports hours samples and exact per-reason response', () => {
  it.each([[19, 19], [20, 19], [20, 20]])('opening %i / stopped %i use their own cohorts', async (opening, stopped) => {
    const ins = await fixture();
    // Distinct children, all active at the opening boundary; stopped is a strict subset in the mixed case.
    for (let i = 0; i < opening; i++) await ins('sub_' + i, '2026-02-01', i < stopped ? '2026-03-15' : null);
    const r = await get('/reports/hours?month=2026-03');
    expect(r.status).toBe(200);
    const openingSample = { count: opening, small_sample: opening < 20 };
    const stoppedSample = { count: stopped, small_sample: stopped < 20 };
    expect(r.json).toMatchObject({
      students_active_start: opening, students_stopped: stopped, small_sample: opening < 20,
      samples: { opening_students: openingSample, stopped_students: stoppedSample, hours_churn: openingSample, student_churn: openingSample, stop_reasons: stoppedSample },
    });
    // Strict equality pins both the per-reason flag and the allowlisted response shape.
    expect(r.json.stopped_by_reason).toEqual([{
      stop_reason_key: 'other', count: stopped, hours: stopped === 19 ? 82.33 : 86.67, small_sample: stopped < 20,
    }]);
  });
});
