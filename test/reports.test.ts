// Partial Task 10 — UNREVIEWED. Fictional data only, no network.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { funnelCounts } from '../src/modules/pipeline/queries';
import { hoursReport } from '../src/modules/subscriptions/queries';
import { CAIRO_TZ, zonedToUtc } from '../src/shared/time';
import { createCard, n, req, resetFamilies } from './support/families-harness';
import { warmFunnel } from './support/daily-stats-harness';

beforeEach(resetFamilies);
const iso = (date: string) => zonedToUtc(date, '00:00', CAIRO_TZ).toISOString();
const at = '2026-01-01T00:00:00.000Z';
const get = (path: string) => req('GET', path, 'marketing');
const history = (id: string, family: string, from: string, to: string, when: string, prev: string | null = null) =>
  env.DB.prepare(`INSERT INTO stage_history (id, family_id, from_stage_key, to_stage_key, at, actor, prev_id, created_at, updated_at)
    VALUES (?1, ?2, ?3, ?4, ?5, 'handler:test', ?6, ?5, ?5)`).bind(id, family, from, to, when, prev).run();

describe('reports: event-date funnel', () => {
  it('Cairo half-open dates, distinct within period, not first-payment-only across periods', async () => {
    const payer = (await createCard('+12125550101')).family.id, unpaid = (await createCard('+12125550102')).family.id;
    await history('h1', payer, 'new_conversation', 'paid', iso('2027-01-01'));
    await history('h2', payer, 'paid', 'active', iso('2027-02-01'), 'h1');
    await history('h3', unpaid, 'new_conversation', 'subscribed_unpaid', iso('2027-01-31'));
    await warmFunnel('2027-01-01', '2027-02-01'); await warmFunnel('2027-02-01', '2027-03-01');
    const jan = await get('/reports/funnel?from=2027-01-01&to=2027-02-01');
    const feb = await get('/reports/funnel?from=2027-02-01&to=2027-03-01');
    expect(jan.status).toBe(200);
    expect(feb.status).toBe(200);
    expect(jan.json).toMatchObject({ entered: { paid: 1, subscribed_unpaid: 1 }, converted: 1, basis: 'event_date', to_exclusive: true });
    expect(jan.json.entered.active).toBeUndefined();
    expect(feb.json).toMatchObject({ entered: { active: 1 }, converted: 1 });
    expect(feb.json.converted_note).toContain('later period');
    const direct = await funnelCounts(env.DB, iso('2027-01-01'), iso('2027-02-01'));
    expect({ entered: jan.json.entered, converted: jan.json.converted }).toEqual(direct);
  });
  it('uses Cairo calendar days at DST transition, not a fixed UTC offset', async () => {
    const f = (await createCard('+12125550103')).family.id;
    await history('dst', f, 'new_conversation', 'qualified', iso('2027-04-30'));
    await warmFunnel('2027-04-30', '2027-05-01');
    const r = await get('/reports/funnel?from=2027-04-30&to=2027-05-01');
    expect(r.status).toBe(200);
    expect(r.json.entered.qualified).toBe(1);
  });
  it.each([0, 19, 20])('samples reflect %i observed families', async (count) => {
    for (let i = 0; i < count; i++) {
      const f = (await createCard('+121255501' + String(i + 20).padStart(2, '0'))).family.id;
      await history('sample_' + i, f, 'new_conversation', 'paid', iso('2027-01-01'));
    }
    await warmFunnel('2027-01-01', '2027-02-01');
    const r = await get('/reports/funnel?from=2027-01-01&to=2027-02-01');
    expect(r.status).toBe(200);
    expect(r.json.samples.converted).toEqual({ count, small_sample: count < 20 });
    expect(r.json.samples.entered.paid).toEqual({ count, small_sample: count < 20 });
    expect(r.json.samples.entered.qualified).toEqual({ count: 0, small_sample: true });
  });
});

async function fixture() {
  const card = await createCard('+12125550104');
  const child = await req('POST', '/families/' + card.family.id + '/children', 'admin', { name: 'Fake Child' });
  expect(child.status).toBe(201);
  await env.DB.prepare("INSERT INTO teachers (id, name, gender, max_weekly_minutes, created_at, updated_at) VALUES ('t_report', 'Fake Teacher', 'male', 600, ?1, ?1)").bind(at).run();
  const childId = child.json.children[0].id as string;
  return (id: string, start: string, end: string | null, reason: string | null, pkg = 'pkg_m30_w2', replaces: string | null = null) =>
    env.DB.prepare(`INSERT INTO subscriptions (id, child_id, family_id, teacher_id, package_id, agreed_amount, currency, status, start_date, end_date, stop_reason_key,
      replaces_subscription_id, schedule_tz, created_at, updated_at) VALUES (?1, ?2, ?3, 't_report', ?4, 1000, 'USD', ?5, ?6, ?7, ?8, ?9, 'Africa/Cairo', ?10, ?10)`)
      .bind(id, childId, card.family.id, pkg, end ? 'stopped' : 'active', start, end, reason, replaces, at).run();
}

describe('reports: monthly hours and reasons', () => {
  it('reuses the source, preserves ordering, compares December to January and makes no writes', async () => {
    const ins = await fixture();
    await ins('prev_a', '2026-11-01', '2026-12-15', 'price_too_high');
    await ins('prev_b', '2026-11-01', '2026-12-20', 'schedule_not_suitable');
    await ins('cur_a', '2026-12-01', '2027-01-01', 'schedule_not_suitable');
    await ins('cur_b', '2026-12-01', '2027-01-20', 'schedule_not_suitable');
    await ins('cur_c', '2026-12-01', '2027-01-25', 'other');
    await ins('change_a', '2026-12-01', '2027-01-10', 'changed');
    await ins('change_b', '2027-01-10', null, null, 'pkg_m30_w2', 'change_a');
    const counters = () => Promise.all(['subscriptions', 'stage_history', 'events', 'audit_log', 'tasks', 'jobs'].map((t) => n('SELECT COUNT(*) AS n FROM ' + t)));
    const before = await counters();
    const h = await get('/reports/hours?month=2027-01'), r = await get('/reports/stop-reasons?month=2027-01');
    expect(h.status).toBe(200);
    expect(r.status).toBe(200);
    const direct = await hoursReport(env.DB, '2027-01');
    expect(h.json).toMatchObject({ opening_hours: direct.opening_hours, closing_hours: direct.closing_hours, added_hours: direct.added_hours, stopped_hours: direct.stopped_hours, erased_hours: direct.erased_hours, small_sample: direct.small_sample });
    expect(h.json.opening_hours + h.json.added_hours - h.json.stopped_hours - h.json.erased_hours).toBeCloseTo(h.json.closing_hours, 1);
    expect(h.json).not.toHaveProperty('billable_hours');
    expect(h.json).not.toHaveProperty('changes_count');
    expect(r.json).toMatchObject({ previous_month: '2026-12', samples: { current: { count: 3, small_sample: true }, previous: { count: 2, small_sample: true } } });
    expect(r.json.reasons.map((x: { stop_reason_key: string }) => x.stop_reason_key)).toEqual(['schedule_not_suitable', 'other', 'price_too_high']);
    expect(r.json.reasons[0]).toMatchObject({ count: 2, previous_count: 1, count_delta: 1, hours: 8.67, previous_hours: 4.33, small_sample: true });
    expect(r.json.reasons[2]).toMatchObject({ count: 0, previous_count: 1, count_delta: -1 });
    for (const json of [h.json, r.json]) expect(JSON.stringify(json)).not.toMatch(/agreed_amount|currency|payroll|stop_note|pause_note|child_id|family_id|teacher_id|Fake Child|Fake Teacher/);
    expect(await counters()).toEqual(before);
  });
  it('empty month has small samples and null churn', async () => {
    const h = await get('/reports/hours?month=2027-01'), r = await get('/reports/stop-reasons?month=2027-01');
    expect(h.json).toMatchObject({ small_sample: true, hours_churn_percent: null, student_churn_percent: null, samples: { hours_churn: { count: 0, small_sample: true }, taught_hours: null } });
    expect(r.json).toMatchObject({ reasons: [], samples: { current: { count: 0, small_sample: true }, previous: { count: 0, small_sample: true } } });
  });
  it.each([19, 20])('reason sample threshold: %i stopped subscriptions', async (count) => {
    const ins = await fixture();
    for (let i = 0; i < count; i++) await ins('stop_' + i, '2026-12-01', '2027-01-15', 'other');
    const r = await get('/reports/stop-reasons?month=2027-01');
    expect(r.status).toBe(200);
    expect(r.json.samples.current).toEqual({ count, small_sample: count < 20 });
    expect(r.json.reasons[0]).toMatchObject({ count, small_sample: count < 20, previous_count: 0, previous_small_sample: true });
  });
});

describe('reports validation', () => {
  it.each([
    '/reports/funnel', '/reports/funnel?from=2027-02-30&to=2027-03-01', '/reports/funnel?from=2027-01-01&to=2027-01-01',
    '/reports/funnel?from=2027-02-01&to=2027-01-01', '/reports/funnel?from=2027-01-01&to=2027-02-02',
    '/reports/funnel?from=2027-01-01&from=2027-01-02&to=2027-02-01', '/reports/funnel?from=2027-01-01T00:00:00Z&to=2027-02-01',
    '/reports/hours', '/reports/hours?month=2027-13', '/reports/hours?month=2027-1', '/reports/hours?month=0000-01',
    '/reports/stop-reasons?month=2027-00', '/reports/stop-reasons?month=2027-01&scope=all',
  ])('rejects %s', async (url) => {
    const r = await get(url);
    expect(r.status).toBe(400);
    expect(r.json).toMatchObject({ error: { code: 'validation' } });
  });
});
