// Ahmed 29 Nov 2026: the pause hold follows the agreement with the family. Fake data and local D1 only.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, CAIRO_TZ, localDate, weekdayOf, zonedToUtc } from '../src/shared/time';
import { usedWeeklyMinutes } from '../src/modules/subscriptions/queries';
import { agreedPauseDates } from '../src/modules/subscriptions/pause-policy';
import { runEvery5m } from '../src/worker/cron';
import { runOutbox } from '../src/worker/outbox';
import { createCard, frt, n, req, resetFamilies } from './support/families-harness';

const TODAY = localDate(new Date(), CAIRO_TZ), D1 = addDays(TODAY, 1);
const dateAt = (days: number) => zonedToUtc(addDays(TODAY, days), '12:00', CAIRO_TZ);
const row = (id: string) => env.DB.prepare('SELECT * FROM subscriptions WHERE id = ?1').bind(id).first<any>();
const run = async (at: Date) => { await runEvery5m(env, frt, at); await runOutbox(env, frt, at); };
const tasks = (subId: string) => n("SELECT COUNT(*) AS n FROM tasks WHERE subscription_id = ?1 AND type_key = 'pause_hold_warning' AND status = 'open'", subId);
beforeEach(async () => {
  await resetFamilies();
  await env.DB.prepare("DELETE FROM settings WHERE key IN ('subscriptions.pause_hold_days', 'subscriptions.pause_warning_day', 'subscription.pause_reminder_days_before')").run();
  await env.DB.prepare(env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n')).run();
});
async function setup(phone: string) {
  const t = await req('POST', '/teachers', 'admin', { name: 'Fake Teacher', gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, user_id: 'u_teacher' });
  expect(t.status).toBe(201); const teacherId = t.json.teacher.id as string;
  for (let wd = 0; wd < 7; wd++) expect((await req('POST', `/teachers/${teacherId}/availability`, 'admin', { weekday: wd, start_local: '16:00', end_local: '23:00' })).status).toBe(201);
  const c = await createCard(phone, { timezone: CAIRO_TZ });
  const ch = await req('POST', `/families/${c.family.id}/children`, 'admin', { name: 'Fake Child' }); expect(ch.status).toBe(201);
  const s = await req('POST', '/subscriptions', 'coordinator', { child_id: ch.json.children[0].id, teacher_id: teacherId, package_id: 'pkg_m30_w2', currency: 'USD', tz: CAIRO_TZ,
    schedules: [{ weekday: weekdayOf(D1), start_local: '19:00' }, { weekday: weekdayOf(addDays(D1, 3)), start_local: '19:00' }] });
  expect(s.status).toBe(201); return { teacherId, s: s.json.subscription };
}
const pause = async (id: string, body: Record<string, unknown>) => req('POST', `/subscriptions/${id}/pause`, 'coordinator', { expected_updated_at: (await row(id)).updated_at, ...body });

describe('agreed pause hold', () => {
  it('reminder dates: N days before the earlier of return and hold end, never before tomorrow, always before the hold end', () => {
    const now = dateAt(0);
    expect(agreedPauseDates(now, addDays(TODAY, 60), addDays(TODAY, 67), 3)).toEqual({ holdUntil: addDays(TODAY, 67), warningOn: addDays(TODAY, 57) });
    expect(agreedPauseDates(now, addDays(TODAY, 90), addDays(TODAY, 45), 3)).toEqual({ holdUntil: addDays(TODAY, 45), warningOn: addDays(TODAY, 42) });
    expect(agreedPauseDates(now, addDays(TODAY, 2), addDays(TODAY, 9), 7)).toEqual({ holdUntil: addDays(TODAY, 9), warningOn: addDays(TODAY, 1) });
    expect(agreedPauseDates(now, addDays(TODAY, 1), addDays(TODAY, 2), 5)).toEqual({ holdUntil: addDays(TODAY, 2), warningOn: addDays(TODAY, 1) });
  });
  it('a 60-day agreement keeps the spot past the 30-day default, reminds before the return and returns automatically', async () => {
    const { teacherId, s } = await setup('+12125550191');
    const r = await pause(s.id, { return_date: addDays(TODAY, 60), hold_until: addDays(TODAY, 67) });
    expect(r.status).toBe(200);
    expect(r.json.subscription).toMatchObject({ status: 'paused', pause_reservation_state: 'held', pause_hold_until: addDays(TODAY, 67), pause_warning_on: addDays(TODAY, 57) });
    await run(dateAt(31));
    expect(await row(s.id)).toMatchObject({ status: 'paused', pause_released_on: null });
    expect(await usedWeeklyMinutes(env.DB, teacherId)).toBe(60);
    await run(dateAt(56)); expect(await tasks(s.id)).toBe(0);
    await run(dateAt(57)); await run(dateAt(57)); expect(await tasks(s.id)).toBe(1);
    await run(dateAt(60));
    expect((await row(s.id)).status).toBe('active');
  });
  it('the reminder lead time comes from settings', async () => {
    await env.DB.prepare("INSERT INTO settings (id, key, value_json, created_at, updated_at) VALUES ('subscription.pause_reminder_days_before', 'subscription.pause_reminder_days_before', '10', ?1, ?1)").bind(new Date().toISOString()).run();
    const { s } = await setup('+12125550192');
    const r = await pause(s.id, { return_date: addDays(TODAY, 40), hold_until: addDays(TODAY, 40) });
    expect(r.json.subscription).toMatchObject({ pause_hold_until: addDays(TODAY, 40), pause_warning_on: addDays(TODAY, 30) });
  });
  it('without hold_until the default hold applies unchanged', async () => {
    const { s } = await setup('+12125550193');
    const r = await pause(s.id, { return_date: addDays(TODAY, 40) });
    expect(r.json.subscription).toMatchObject({ pause_hold_until: addDays(TODAY, 30), pause_warning_on: addDays(TODAY, 23) });
  });
  it.each([['tomorrow', 1], ['too far', 367]] as const)('rejects a hold end that is %s', async (_l, days) => {
    const { s } = await setup('+12125550194');
    const r = await pause(s.id, { return_date: addDays(TODAY, 10), hold_until: addDays(TODAY, days) });
    expect(r.status).toBe(400);
    expect((await row(s.id)).status).toBe('active');
  });
  it('rejects a malformed hold end', async () => {
    const { s } = await setup('+12125550195');
    expect((await pause(s.id, { return_date: addDays(TODAY, 10), hold_until: '30-12-2026' })).status).toBe(400);
  });
});
