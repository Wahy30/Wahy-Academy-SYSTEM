// كشف المدرس الشهري (٢٣٩أ — ٩ ديسمبر ٢٠٢٦): أرقام المدرس في شهر واحد، قراءة بس.
// القاعدة اللي البند اتبني عليها: الأرقام بتقفل — حالات الحصص = عدد الحصص، والمعتمد+المسودة = المكتوب،
// والمتوسط على المعتمد بس، ومن غير معتمد = null مش صفر.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, CAIRO_TZ, localDate, weekdayOf } from '../src/shared/time';
import { createCard, req, resetFamilies } from './support/families-harness';

const seedSql = () => env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n');
beforeEach(async () => { await resetFamilies(); await env.DB.prepare(seedSql()).run(); });
const TODAY = localDate(new Date()), MONTH = TODAY.slice(0, 7), D2 = addDays(TODAY, 3);

let seq = 0;
async function teacher(userId = 'u_teacher') {
  const r = await req('POST', '/teachers', 'admin', { name: `Fake Teacher ${userId}`, gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 900, user_id: userId });
  if (r.status !== 201) throw new Error('teacher ' + r.status + JSON.stringify(r.json));
  const id = r.json.teacher.id as string;
  for (let wd = 0; wd < 7; wd++) await req('POST', `/teachers/${id}/availability`, 'admin', { weekday: wd, start_local: '14:00', end_local: '23:00' });
  return id;
}
async function familySub(phone: string, t: string) {
  const hour = 14 + (seq++ % 7);
  const c = await createCard(phone, { timezone: 'America/New_York' });
  const ch = await req('POST', `/families/${c.family.id}/children`, 'admin', { name: 'Fake Child' });
  const childId = (ch.json.children as any[])[0].id as string;
  const s = await req('POST', '/subscriptions', 'coordinator', { child_id: childId, teacher_id: t, package_id: 'pkg_m30_w2', currency: 'USD', tz: CAIRO_TZ, schedules: [{ weekday: weekdayOf(TODAY), start_local: `${hour}:00` }, { weekday: weekdayOf(D2), start_local: `${hour + 1}:00` }] });
  if (s.status !== 201) throw new Error('subscribe ' + s.status + JSON.stringify(s.json));
  return { familyId: c.family.id as string, childId, subId: s.json.subscription.id as string, teacherId: t };
}
async function lesson(f: { subId: string; familyId: string; teacherId: string }, status: string, minutes = 60) {
  const at = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO lessons (id, subscription_id, family_id, teacher_id, starts_at, duration_min, status, changed_by_party, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?5, ?5)`,
  ).bind('lsn_tm_' + Math.random().toString(36).slice(2, 10), f.subId, f.familyId, f.teacherId, at, minutes, status, status === 'cancelled' || status === 'rescheduled' ? 'academy' : null).run();
}
const liveRow = (subId: string) => env.DB.prepare('SELECT * FROM progress_reports WHERE subscription_id = ?1 AND superseded_by_id IS NULL AND deleted_at IS NULL').bind(subId).first<any>();
async function report(f: { subId: string }, rating: number, approve: boolean, writeAs: 'teacher' | 'admin' = 'teacher') {
  const body = { subscription_id: f.subId, month: MONTH, rating, support_points: 'نقاط', next_month_plan: 'خطة' };
  expect((await req('POST', '/progress-reports', writeAs, body)).status).toBe(201);
  const row = await liveRow(f.subId);
  if (approve) expect((await req('POST', `/progress-reports/${row.id}/approve`, 'owner', { expected_updated_at: row.updated_at })).status).toBe(200);
  return row.id as string;
}
const sheet = (month = MONTH) => req('GET', `/subscriptions/teacher-monthly?month=${month}`, 'admin').then((r) => ({ status: r.status, body: r.json as any }));
const rowOf = (body: any, teacherId: string) => body.teachers.find((t: any) => t.teacher_id === teacherId);

describe('كشف المدرس الشهري', () => {
  it('الأرقام بتقفل: حالات الحصص = عدد الحصص، والمعتمد + المسودة = المكتوب', async () => {
    const t = await teacher();
    const f = await familySub('+12125551401', t);
    await lesson(f, 'held', 60); await lesson(f, 'student_absent', 45); await lesson(f, 'cancelled');
    await report(f, 4, true);

    const { status, body } = await sheet();
    expect(status).toBe(200);
    const row = rowOf(body, t);
    expect(row).toMatchObject({ held: 1, student_absent: 1, cancelled: 1, teacher_absent: 0, rescheduled: 0, minutes: 60, students: 1 });
    expect(row.scheduled + row.held + row.student_absent + row.teacher_absent + row.cancelled + row.rescheduled).toBe(row.lessons_total);
    expect(row.approved + row.draft).toBe(row.written);
    expect(row).toMatchObject({ written: 1, approved: 1, draft: 0 });
    expect(row.rating_average).toBe(4);
    // والمجاميع بتجمع الصفوف بالحرف
    expect(body.totals.lessons_total).toBe(row.lessons_total);
    expect(body.totals.approved).toBe(row.approved);
  });

  it('مدرس من غير تقرير معتمد: المتوسط null مش صفر، والمسودة بتتحسب مسودة', async () => {
    const t = await teacher();
    const f = await familySub('+12125551402', t);
    await report(f, 3, false);

    const row = rowOf((await sheet()).body, t);
    expect(row).toMatchObject({ written: 1, approved: 0, draft: 1 });
    expect(row.rating_average).toBeNull();
  });

  it('المتوسط بيتحسب على تقارير المدرس نفسه بس', async () => {
    const a = await teacher('u_teacher'), b = await teacher('u_teacher2');
    const fa = await familySub('+12125551403', a), fb = await familySub('+12125551404', b);
    await report(fa, 5, true);
    await report(fb, 2, true, 'admin'); // مدرس تاني: الكتابة بالأدمن عشان نطاق المدرس مقفل على طلابه

    const body = (await sheet()).body;
    expect(rowOf(body, a).rating_average).toBe(5);
    expect(rowOf(body, b).rating_average).toBe(2);
  });

  it('شهر من غير حصص: أصفار حقيقية ومفيش متوسط، من غير أي صف وهمي', async () => {
    const t = await teacher();
    await familySub('+12125551405', t);
    const prev = new Date(Date.parse(`${MONTH}-01T00:00:00Z`));
    prev.setUTCMonth(prev.getUTCMonth() - 1);
    const prevMonth = prev.toISOString().slice(0, 7);

    const { body } = await sheet(prevMonth);
    const row = rowOf(body, t);
    expect(row).toMatchObject({ lessons_total: 0, held: 0, minutes: 0, written: 0, approved: 0, draft: 0 });
    expect(row.rating_average).toBeNull();
    expect(body.totals.lessons_total).toBe(0);
  });
});

// قرار ٩ ديسمبر ٢٠٢٦ (اختيار الأب): الكشف على `teacherReports.read` — مش `subscriptions.aggregate`،
// لأن التسويق شايلها وكان بيوصل الكشف ويرجّع teacher_id لكل صف. والتست ده بيقفل الاتنين: مين بيدخل ومين لأ.
describe('صلاحية كشف المدرس الشهري', () => {
  it('المنسق والإدارة والمالك بيفتحوه، والتسويق والمدرس لأ', async () => {
    const t = await teacher();
    await familySub('+12125559001', t);
    for (const role of ['owner', 'admin', 'coordinator'] as const) {
      const r = await req('GET', `/subscriptions/teacher-monthly?month=${MONTH}`, role);
      expect(r.status, role).toBe(200);
    }
    for (const role of ['marketing', 'teacher'] as const) {
      const r = await req('GET', `/subscriptions/teacher-monthly?month=${MONTH}`, role);
      expect(r.status, role).toBe(403);
      expect((r.json as any).error.code, role).toBe('forbidden');
    }
  });
});
