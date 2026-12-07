// ٧ ديسمبر ٢٠٢٦ (ميوس): «أقرب موعد» كان بيرجّع تواريخ قبل start_date وقبل النهارده،
// لأن الحساب كان بيبدأ من تاريخ بتوقيت جدول الاشتراك. القاعدة: الموعد الجاي ≥ max(النهارده بالقاهرة، start_date).
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, localDate, weekdayOf } from '../src/shared/time';
import { createCard, req, resetFamilies } from './support/families-harness';

const START = addDays(localDate(new Date()), 10);
const PKG = 'pkg_m30_w2';

beforeEach(async () => {
  await resetFamilies();
  await env.DB.prepare(env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n')).run();
});

describe('أقرب موعد في الاشتراك', () => {
  it('مش بيسبق start_date ولا النهارده', async () => {
    const t = await req('POST', '/teachers', 'admin', { name: 'Fake Teacher', gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, user_id: 'u_teacher' });
    expect(t.status).toBe(201);
    const teacherId = t.json.teacher.id as string;
    for (let wd = 0; wd < 7; wd++) await req('POST', `/teachers/${teacherId}/availability`, 'admin', { weekday: wd, start_local: '16:00', end_local: '23:00' });
    const card = await createCard('+12125550777', { timezone: 'Africa/Cairo' });
    const ch = await req('POST', `/families/${card.family.id}/children`, 'admin', { name: 'Fake Child' });
    const childId = (ch.json.children as any[])[0].id as string;
    const created = await req('POST', '/subscriptions', 'coordinator', {
      child_id: childId, teacher_id: teacherId, package_id: PKG, currency: 'USD', tz: 'Africa/Cairo',
      start_date: START, schedules: [{ weekday: weekdayOf(START), start_local: '17:00' }, { weekday: weekdayOf(addDays(START, 2)), start_local: '17:00' }],
    });
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    const id = created.json.subscription.id as string;
    const got = await req('GET', `/subscriptions/${id}`, 'coordinator');
    expect(got.status).toBe(200);
    const slots = got.json.subscription.schedules as { next: { starts_at: string; cairo: { date: string } } }[];
    expect(slots.length).toBeGreaterThan(0);
    for (const s of slots) expect(s.next.cairo.date >= START).toBe(true);
  });
});

// قرار ٧ ديسمبر ٢٠٢٦: الاشتراك الموقوف أو اللي خلص تاريخه مبقاش ليه موعد جاي (null) بدل موعد كدّاب.
it('الاشتراك الموقوف مبقاش ليه موعد جاي', async () => {
  const t = await req('POST', '/teachers', 'admin', { name: 'Fake Teacher', gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, user_id: 'u_teacher' });
  const teacherId = t.json.teacher.id as string;
  for (let wd = 0; wd < 7; wd++) await req('POST', `/teachers/${teacherId}/availability`, 'admin', { weekday: wd, start_local: '16:00', end_local: '23:00' });
  const card = await createCard('+12125550778', { timezone: 'Africa/Cairo' });
  const ch = await req('POST', `/families/${card.family.id}/children`, 'admin', { name: 'Fake Child' });
  const childId = (ch.json.children as any[])[0].id as string;
  const created = await req('POST', '/subscriptions', 'coordinator', {
    child_id: childId, teacher_id: teacherId, package_id: PKG, currency: 'USD', tz: 'Africa/Cairo',
    start_date: START, schedules: [{ weekday: weekdayOf(START), start_local: '17:00' }, { weekday: weekdayOf(addDays(START, 2)), start_local: '17:00' }],
  });
  expect(created.status, JSON.stringify(created.json)).toBe(201);
  const id = created.json.subscription.id as string;
  await env.DB.prepare("UPDATE subscriptions SET status = 'stopped', stop_reason_key = 'other', end_date = ?2 WHERE id = ?1").bind(id, START).run();
  const got = await req('GET', `/subscriptions/${id}`, 'coordinator');
  const slots = got.json.subscription.schedules as { next: unknown }[];
  for (const s of slots) expect(s.next).toBeNull();
});
