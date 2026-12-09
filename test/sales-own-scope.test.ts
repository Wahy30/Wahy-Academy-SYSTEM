// Sales sees lessons, subscriptions and progress reports only for families assigned to that account. Fake data only.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, CAIRO_TZ, localDate, weekdayOf, zonedToUtc } from '../src/shared/time';
import { createCard, req, resetFamilies } from './support/families-harness';

const seedSql = () => env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n');
beforeEach(async () => { await resetFamilies(); await env.DB.prepare(seedSql()).run(); });
const D1 = addDays(localDate(new Date()), 1);

async function teacher() {
  const r = await req('POST', '/teachers', 'admin', { name: 'Fake Teacher', gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 900, user_id: 'u_teacher' });
  const id = r.json.teacher.id as string;
  for (let wd = 0; wd < 7; wd++) await req('POST', `/teachers/${id}/availability`, 'admin', { weekday: wd, start_local: '14:00', end_local: '23:00' });
  return id;
}
async function familySub(phone: string, t: string, time: string, assignee: string) {
  const c = await createCard(phone, { timezone: 'America/New_York' });
  await env.DB.prepare('UPDATE families SET assignee_id = ?2 WHERE id = ?1').bind(c.family.id, assignee).run();
  const ch = await req('POST', `/families/${c.family.id}/children`, 'admin', { name: 'Fake Child' });
  const childId = (ch.json.children as any[])[0].id as string;
  const d2 = addDays(D1, 3);
  const s = await req('POST', '/subscriptions', 'coordinator', { child_id: childId, teacher_id: t, package_id: 'pkg_m30_w2', currency: 'USD', tz: CAIRO_TZ, schedules: [{ weekday: weekdayOf(D1), start_local: time }, { weekday: weekdayOf(d2), start_local: time }] });
  if (s.status !== 201) throw new Error('subscribe ' + s.status + JSON.stringify(s.json));
  return { familyId: c.family.id as string, childId, subId: s.json.subscription.id as string };
}
async function report(f: { familyId: string; childId: string; subId: string }, t: string) {
  const at = new Date().toISOString(), id = 'pr_' + f.subId;
  await env.DB.prepare(`INSERT INTO progress_reports (id, subscription_id, family_id, child_id, teacher_id, month, rating, surah_completed, submitted_at, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, '2027-01', 4, 0, ?6, ?6, ?6)`).bind(id, f.subId, f.familyId, f.childId, t, at).run();
  return id;
}

describe('sales own-family scope on lessons, subscriptions and progress reports', () => {
  it('each sales account sees only the families assigned to it; admin sees all', async () => {
    const t = await teacher(), a = await familySub('+12125550911', t, '18:00', 'u_sales'), b = await familySub('+12125550912', t, '20:00', 'u_sales2');
    const subs = async (role: any) => ((await req('GET', '/subscriptions', role)).json.subscriptions as any[]).map((s) => s.id).sort();
    expect(await subs('sales')).toEqual([a.subId]);
    expect(await subs('admin')).toEqual([a.subId, b.subId].sort());
    const lessonSubs = async (role: any) => [...new Set(((await req('GET', '/lessons?limit=200&from=' + D1 + '&to=' + addDays(D1, 14), role)).json.lessons as any[]).map((l) => l.subscription_id))].sort();
    expect(await lessonSubs('sales')).toEqual([a.subId]);
    expect(await lessonSubs('admin')).toEqual([a.subId, b.subId].sort());
    expect((await req('GET', `/subscriptions/${b.subId}`, 'sales')).status).toBe(404);
    expect((await req('GET', `/subscriptions/${a.subId}`, 'sales')).status).toBe(200);
  });

  it('progress reports: list, pending and send are limited to own families, والاعتماد مقفول على الراوت', async () => {
    const t = await teacher(), a = await familySub('+12125550913', t, '18:00', 'u_sales'), b = await familySub('+12125550914', t, '20:00', 'u_sales2');
    const ra = await report(a, t), rb = await report(b, t);
    const items = (await req('GET', '/progress-reports', 'sales')).json.items as any[];
    expect(items.map((i) => i.id)).toEqual([ra]);
    expect(((await req('GET', '/progress-reports', 'admin')).json.items as any[]).map((i) => i.id).sort()).toEqual([ra, rb].sort());
    const pend = ((await req('GET', '/progress-reports/pending', 'sales')).json.items as any[]).map((i) => i.subscription_id);
    expect(pend).toContain(a.subId);
    expect(pend).not.toContain(b.subId);
    expect((await req('GET', '/progress-reports/pending', 'admin')).json.items.map((i: any) => i.subscription_id)).toEqual(expect.arrayContaining([a.subId, b.subId]));
    const upd = (id: string) => env.DB.prepare('SELECT updated_at FROM progress_reports WHERE id = ?1').bind(id).first<any>().then((r) => r.updated_at);
    // قرار ٩ ديسمبر ٢٠٢٦: الاعتماد صلاحية صريحة (progressReports.approve) لمالك/أدمن بس، فالراوت بيقفل على السيلز
    // من البوابة نفسها (403 not_permitted) قبل ما الخدمة تشوف نطاقه — مفيش تسريب بيانات من ده، لأن الطلب مبيوصلش.
    // حصر النطاق لسه بيبان على /send (السيلز شايل progressReports.review): تقرير أسرة مش بتاعته 404 مش 403.
    expect((await req('POST', `/progress-reports/${rb}/review`, 'sales', { expected_updated_at: await upd(rb) })).status).toBe(403);
    expect((await req('POST', `/progress-reports/${rb}/send`, 'sales', { expected_updated_at: await upd(rb) })).status).toBe(404);
    // عقد 06/12/2026: الاعتماد للمشرف الأكاديمي (مالك/أدمن) بس — السيلز بيسلّم مسودة ومبيعتمدش.
    const salesReview = await req('POST', `/progress-reports/${ra}/review`, 'sales', { expected_updated_at: await upd(ra) });
    expect(salesReview.status).toBe(403);
    expect(salesReview.json.error.reason).toBe('not_permitted');
  });

  it('after reassignment the other rep sees the records and the first rep loses them (both sales accounts)', async () => {
    const t = await teacher(), a = await familySub('+12125550915', t, '18:00', 'u_sales'), b = await familySub('+12125550916', t, '20:00', 'u_sales2');
    await env.DB.batch([env.DB.prepare('UPDATE families SET assignee_id = ?2 WHERE id = ?1').bind(a.familyId, 'u_sales2'), env.DB.prepare('UPDATE families SET assignee_id = ?2 WHERE id = ?1').bind(b.familyId, 'u_sales')]);
    const subs = async (role: any) => ((await req('GET', '/subscriptions', role)).json.subscriptions as any[]).map((s) => s.id);
    expect(await subs('sales')).toEqual([b.subId]);
    expect((await req('GET', `/subscriptions/${a.subId}`, 'sales')).status).toBe(404);
    const ra = await report(a, t), rb = await report(b, t);
    expect(((await req('GET', '/progress-reports', 'sales')).json.items as any[]).map((i) => i.id)).toEqual([rb]);
    const upd = await env.DB.prepare('SELECT updated_at FROM progress_reports WHERE id = ?1').bind(ra).first<any>();
    const before = await env.DB.prepare('SELECT content_state, send_state FROM progress_reports WHERE id = ?1').bind(ra).first<any>();
    expect((await req('POST', `/progress-reports/${ra}/send`, 'sales', { expected_updated_at: upd.updated_at })).status).toBe(404);
    expect(await env.DB.prepare('SELECT content_state, send_state FROM progress_reports WHERE id = ?1').bind(ra).first<any>()).toEqual(before);
  });
});
