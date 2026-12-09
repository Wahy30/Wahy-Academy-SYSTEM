// تقارير التقدم — العقد الجديد (قرارات 06/12/2026): مسودة/معتمد كحالتين، الاعتماد للمشرف الأكاديمي (مالك/أدمن)
// ومحدش يعتمد اللي كتبه، والتقرير المعتمد مبيتعدلش (التصحيح نسخة موثّقة)، والأرقام بتتسحب من الحصص.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, CAIRO_TZ, localDate, weekdayOf } from '../src/shared/time';
import { createCard, req, resetFamilies } from './support/families-harness';

const seedSql = () => env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n');
beforeEach(async () => { await resetFamilies(); await env.DB.prepare(seedSql()).run(); });
const TODAY = localDate(new Date()), MONTH = TODAY.slice(0, 7), D2 = addDays(TODAY, 3);

async function teacher() {
  const r = await req('POST', '/teachers', 'admin', { name: 'Fake Teacher', gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 900, user_id: 'u_teacher' });
  const id = r.json.teacher.id as string;
  for (let wd = 0; wd < 7; wd++) await req('POST', `/teachers/${id}/availability`, 'admin', { weekday: wd, start_local: '14:00', end_local: '23:00' });
  return id;
}
async function familySub(phone: string, t: string) {
  const c = await createCard(phone, { timezone: 'America/New_York' });
  const ch = await req('POST', `/families/${c.family.id}/children`, 'admin', { name: 'Fake Child' });
  const childId = (ch.json.children as any[])[0].id as string;
  const s = await req('POST', '/subscriptions', 'coordinator', { child_id: childId, teacher_id: t, package_id: 'pkg_m30_w2', currency: 'USD', tz: CAIRO_TZ, schedules: [{ weekday: weekdayOf(TODAY), start_local: '16:00' }, { weekday: weekdayOf(D2), start_local: '18:00' }] });
  if (s.status !== 201) throw new Error('subscribe ' + s.status + JSON.stringify(s.json));
  return { familyId: c.family.id as string, childId, subId: s.json.subscription.id as string, teacherId: t };
}
const reportRow = (id: string) => env.DB.prepare('SELECT * FROM progress_reports WHERE id = ?1').bind(id).first<any>();
const liveRow = (subId: string) => env.DB.prepare('SELECT * FROM progress_reports WHERE subscription_id = ?1 AND superseded_by_id IS NULL AND deleted_at IS NULL').bind(subId).first<any>();
async function lesson(f: { subId: string; familyId: string; teacherId: string }, status: string, minutes = 60, existing = false) {
  const at = new Date().toISOString();
  if (existing) {
    // حصة مولّدة من جدول الاشتراك: بنغيّر حالتها ومدتها، وبنضمن إن تاريخها المحلي في نفس الشهر
    const row = await env.DB.prepare('SELECT id FROM lessons WHERE subscription_id = ?1 AND deleted_at IS NULL AND local_date IS NOT NULL ORDER BY local_date LIMIT 1').bind(f.subId).first<{ id: string }>();
    if (!row) throw new Error('no generated lesson');
    await env.DB.prepare('UPDATE lessons SET status = ?2, duration_min = ?3, updated_at = ?4 WHERE id = ?1').bind(row.id, status, minutes, at).run();
    return;
  }
  // بلا جدول: CHECK في 0016 بيربط local_date بالجدول، فالتاريخ بييجي من starts_at
  await env.DB.prepare(
    `INSERT INTO lessons (id, subscription_id, family_id, teacher_id, starts_at, duration_min, status, changed_by_party, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?5, ?5)`,
  ).bind('lsn_' + Math.random().toString(36).slice(2, 10), f.subId, f.familyId, f.teacherId, at, minutes, status, status === 'cancelled' || status === 'rescheduled' ? 'academy' : null).run();
}

describe('تقارير التقدم: الحالتين والاعتماد والنسخ', () => {
  it('المسودة بتتحفظ من غير الحقول الإجبارية، والاعتماد بيرفضها لحد ما تتكتب، والأرقام بتتسحب من الحصص', async () => {
    const t = await teacher(), f = await familySub('+12125551201', t);
    await lesson(f, 'held', 60, true); await lesson(f, 'student_absent', 45); await lesson(f, 'cancelled');
    expect((await req('POST', '/progress-reports', 'teacher', { subscription_id: f.subId, month: MONTH, rating: 4 })).status).toBe(201);
    const draft = await liveRow(f.subId);
    expect([draft.content_state, draft.send_state]).toEqual(['draft', 'not_sent']);
    // الأرقام جاية من الحصص مش من العميل
    expect(JSON.parse(draft.attendance_json)).toMatchObject({ held: 1, student_absent: 1, cancelled: 1, minutes: 60 });
    const dbLessons = (await env.DB.prepare('SELECT COUNT(*) AS n FROM lessons WHERE subscription_id = ?1 AND deleted_at IS NULL').bind(f.subId).first<{ n: number }>())!.n;
    expect(JSON.parse(draft.metrics_json)).toEqual({ lessons_total: dbLessons }); // نفس عدد حصص الشهر في الداتابيز
    // اعتماد ناقص الحقول الإجبارية ← مرفوض بسبب عربي
    const missing = await req('POST', `/progress-reports/${draft.id}/approve`, 'admin', { expected_updated_at: draft.updated_at });
    expect(missing.status).toBe(409);
    expect(missing.json.error.reason).toBe('report_missing_required');
  });

  it('محدش يعتمد تقرير كتبه هو، والاعتماد للمشرف الأكاديمي بس (مش للسيلز ولا للمنسق)', async () => {
    const t = await teacher(), f = await familySub('+12125551202', t);
    const body = { subscription_id: f.subId, month: MONTH, rating: 4, support_points: 'نقاط', next_month_plan: 'خطة' };
    // مالك كتب التقرير بنفسه ← مينفعش يعتمده
    expect((await req('POST', '/progress-reports', 'owner', body)).status).toBe(201);
    const own = await liveRow(f.subId);
    const selfApprove = await req('POST', `/progress-reports/${own.id}/approve`, 'owner', { expected_updated_at: own.updated_at });
    expect(selfApprove.status).toBe(403);
    expect(selfApprove.json.error.reason).toBe('report_self_approval');
    // قرار ٩ ديسمبر ٢٠٢٦: الاعتماد صلاحية صريحة (progressReports.approve) للمالك والإدارة بس — السيلز والمنسق
    // شايلين progressReports.review للإرسال بس، فالرفض بقى على البوابة (403 not_permitted) على الراوتين.
    for (const role of ['sales', 'coordinator'] as const) {
      const notSupervisor = await req('POST', `/progress-reports/${own.id}/approve`, role, { expected_updated_at: own.updated_at });
      expect(notSupervisor.status, role).toBe(403);
      expect(notSupervisor.json.error.reason, role).toBe('not_permitted');
      expect((await req('POST', `/progress-reports/${own.id}/review`, role, { expected_updated_at: own.updated_at })).status, role).toBe(403);
    }
    // أدمن (مش الكاتب) ← يعتمد
    expect((await req('POST', `/progress-reports/${own.id}/approve`, 'admin', { expected_updated_at: own.updated_at })).status).toBe(200);
    const approved = await reportRow(own.id);
    expect(approved.content_state).toBe('approved');
    expect(approved.approved_by).not.toBe(approved.created_by);
  });

  it('التقرير المعتمد مبيتعدلش، والتصحيح نسخة جديدة موثّقة بسبب والقديمة بتتقفل', async () => {
    const t = await teacher(), f = await familySub('+12125551203', t);
    const body = { subscription_id: f.subId, month: MONTH, rating: 4, support_points: 'نقاط', next_month_plan: 'خطة' };
    expect((await req('POST', '/progress-reports', 'teacher', body)).status).toBe(201);
    const v1 = await liveRow(f.subId);
    expect((await req('POST', `/progress-reports/${v1.id}/approve`, 'admin', { expected_updated_at: v1.updated_at })).status).toBe(200);
    const approved = await reportRow(v1.id);
    // تعديل مباشر بعد الاعتماد ← مرفوض
    const edit = await req('POST', '/progress-reports', 'teacher', { ...body, rating: 5, expected_updated_at: approved.updated_at });
    expect(edit.status).toBe(409);
    expect(edit.json.error.reason).toBe('report_approved_immutable');
    // تصحيح من غير سبب ← مرفوض (validation)
    expect((await req('POST', `/progress-reports/${v1.id}/correct`, 'teacher', {})).status).toBe(400);
    // تصحيح موثّق ← نسخة ٢ مسودة، والقديمة مقفولة
    const corrected = await req('POST', `/progress-reports/${v1.id}/correct`, 'teacher', { correction_reason: 'تقييم الشهر اتكتب غلط' });
    expect(corrected.status).toBe(200);
    expect(corrected.json.version).toBe(2);
    const v2 = await reportRow(corrected.json.id);
    expect([v2.version, v2.supersedes_id, v2.content_state, v2.send_state, v2.correction_reason]).toEqual([2, v1.id, 'draft', 'not_sent', 'تقييم الشهر اتكتب غلط']);
    const closed = await reportRow(v1.id);
    expect(closed.superseded_by_id).toBe(v2.id);
    // والحيّ في القايمة هو النسخة الجديدة بس
    const list = (await req('GET', '/progress-reports', 'owner')).json.items as any[];
    const forSub = list.filter((i) => i.subscription_id === f.subId);
    expect(forSub.map((i) => i.id)).toEqual([v2.id]);
    // 8 ديسمبر 2026: القايمة بترجّع الإجمالي على نفس الفلتر (استعلام عدّ واحد في نفس الجولة)
    // عشان الندّافة تكتب «١-٥٠ من N» بدل «صفحة N» — زي قايمة الفواتير بالظبط.
    const page = (await req('GET', '/progress-reports', 'owner')).json as { items: unknown[]; total?: number };
    expect(typeof page.total).toBe('number');
    expect(page.total!).toBeGreaterThanOrEqual(page.items.length);
  });
});
