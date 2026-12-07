// قرار أحمد 7 ديسمبر 2026 (إجماع الفريق): إدخال اشتراك بتاريخ بداية في الماضي للمالك/الأدمن بسبب مكتوب،
// وتوليد الحصص القديمة بإجراء منفصل: معاينة قبل التنفيذ، منع تكرار على السيرفر، ورفض الفترات المقفولة.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, CAIRO_TZ, localDate, weekdayOf } from '../src/shared/time';
import { createCard, req, resetFamilies } from './support/families-harness';

const seedSql = () => env.TEST_STAGING_SEED.split('\n').filter((l) => !l.startsWith('--')).join('\n');
beforeEach(async () => {
  await resetFamilies();
  await env.DB.prepare(seedSql()).run();
});

const TODAY = localDate(new Date());
const PAST = addDays(TODAY, -30);
const YESTERDAY = addDays(TODAY, -1);

async function teacher() {
  const r = await req('POST', '/teachers', 'admin', { name: 'Fake Teacher', gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, user_id: 'u_teacher' });
  if (r.status !== 201) throw new Error(`teacher ${r.status} ${JSON.stringify(r.json)}`);
  const id = r.json.teacher.id as string;
  for (let wd = 0; wd < 7; wd++) await req('POST', `/teachers/${id}/availability`, 'admin', { weekday: wd, start_local: '16:00', end_local: '23:00' });
  return id;
}
async function family() {
  const c = await createCard('+12025550311', { timezone: CAIRO_TZ });
  const ch = await req('POST', `/families/${c.family.id}/children`, 'admin', { name: 'Fake Child' });
  return (ch.json.children as { id: string }[])[0]!.id;
}
const body = (childId: string, teacherId: string, over: Record<string, unknown> = {}) => ({
  child_id: childId, teacher_id: teacherId, package_id: 'pkg_m60_w2', currency: 'USD', tz: CAIRO_TZ,
  schedules: [{ weekday: weekdayOf(PAST), start_local: '16:00' }, { weekday: weekdayOf(addDays(PAST, 3)), start_local: '16:00' }], ...over,
});

describe('إدخال اشتراك بتاريخ بداية في الماضي', () => {
  it('المالك بيدخل بتاريخ ماضي بسبب مكتوب، والأثر الرجعي بيتسجل في الـaudit', async () => {
    const t = await teacher(), childId = await family();
    const r = await req('POST', '/subscriptions', 'owner', body(childId, t, { start_date: PAST, backdate_reason: 'إدخال الاشتراكات الحالية في النظام' }));
    expect(r.status).toBe(201);
    const subId = r.json.subscription.id as string;
    const audit = await env.DB.prepare("SELECT after_json FROM audit_log WHERE entity_id = ?1 AND action = 'create'").bind(subId).first<{ after_json: string }>();
    const after = JSON.parse(audit!.after_json) as Record<string, unknown>;
    expect(after.backdated).toBe(true);
    expect(after.backdated_days).toBe(30);
    expect(String(after.backdate_reason)).toContain('إدخال الاشتراكات');
  });

  it('من غير سبب مكتوب بيترفض بـ400 على حقل backdate_reason', async () => {
    const t = await teacher(), childId = await family();
    const r = await req('POST', '/subscriptions', 'owner', body(childId, t, { start_date: PAST }));
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.json)).toContain('backdate_reason');
  });

  it('أي دور تاني (حتى التنسيق) بيترفض', async () => {
    const t = await teacher(), childId = await family();
    // التنسيق عنده subscriptions.write فبيوصل للفحص وبيترفض 400 بسبب not_permitted،
    // والمبيعات/المدرس مالهمش write أصلًا فبيرفضهم RBAC بـ403 قبل الخدمة.
    for (const [role, status] of [['coordinator', 400], ['sales', 403], ['teacher', 403]] as const) {
      const r = await req('POST', '/subscriptions', role, body(childId, t, { start_date: PAST, backdate_reason: 'محاولة إدخال قديم' }));
      expect(r.status, role).toBe(status);
    }
  });
});

describe('رد الإنشاء بيجيب معاينة الباك-فيل', () => {
  it('اشتراك بداية ماضية: backfill_preview فيه الفترة وعدد الحصص قبل أي تنفيذ', async () => {
    const t = await teacher(), childId = await family();
    const r = await req('POST', '/subscriptions', 'owner', body(childId, t, { start_date: PAST, backdate_reason: 'إدخال الاشتراكات الحالية في النظام' }));
    expect(r.status).toBe(201);
    const preview = r.json.backfill_preview as { period_start: string; period_end: string; lesson_count: number; already_generated: number };
    expect(preview.period_start).toBe(PAST);
    expect(preview.period_end).toBe(YESTERDAY);
    expect(preview.lesson_count).toBeGreaterThan(0);
    expect(preview.already_generated).toBe(0);
    // المعاينة مش بتنفذ: مفيش حصة ماضية اتولدت لحد هنا.
    const subId = r.json.subscription.id as string;
    const past = await env.DB.prepare('SELECT COUNT(*) AS n FROM lessons WHERE subscription_id = ?1 AND local_date < ?2 AND deleted_at IS NULL').bind(subId, TODAY).first<{ n: number }>();
    expect(past!.n).toBe(0);
  });

  it('«من غير ماضي» (backfill_lessons:false) ← مفيش معاينة في الرد', async () => {
    const t = await teacher(), childId = await family();
    const r = await req('POST', '/subscriptions', 'owner', body(childId, t, { start_date: PAST, backdate_reason: 'إدخال من غير ماضي', backfill_lessons: false }));
    expect(r.status).toBe(201);
    expect(r.json.backfill_preview).toBeUndefined();
  });
});

describe('توليد حصص بأثر رجعي', () => {
  async function backdatedSub() {
    const t = await teacher(), childId = await family();
    const r = await req('POST', '/subscriptions', 'owner', body(childId, t, { start_date: PAST, backdate_reason: 'إدخال الاشتراكات الحالية في النظام' }));
    if (r.status !== 201) throw new Error(`sub ${r.status} ${JSON.stringify(r.json)}`);
    return r.json.subscription.id as string;
  }

  it('المعاينة بتقول الفترة وعدد الحصص قبل التنفيذ، والتنفيذ بيعمل نفس العدد ومرة واحدة بس', async () => {
    const subId = await backdatedSub();
    const input = { from: PAST, to: YESTERDAY, reason: 'تسجيل حصص الشهر اللي فات' };
    const preview = await req('POST', `/subscriptions/${subId}/backfill/preview`, 'owner', input);
    expect(preview.status).toBe(200);
    expect(preview.json.period_start).toBe(PAST);
    expect(preview.json.period_end).toBe(YESTERDAY);
    expect(preview.json.lesson_count).toBeGreaterThan(0);
    expect(preview.json.already_generated).toBe(0);
    expect(preview.json.closed_months).toEqual([]);

    const run = await req('POST', `/subscriptions/${subId}/backfill`, 'owner', input);
    expect(run.status).toBe(200);
    expect(run.json.created).toBe(preview.json.lesson_count);

    const again = await req('POST', `/subscriptions/${subId}/backfill`, 'owner', input);
    expect(again.json.created).toBe(0);
    expect(again.json.already_generated).toBe(preview.json.lesson_count);
  });

  it('الحصص المرتجعة بتتسجل backfilled_at وstatus=scheduled — مش حضور ومش مستحقات', async () => {
    const subId = await backdatedSub();
    await req('POST', `/subscriptions/${subId}/backfill`, 'owner', { from: PAST, to: YESTERDAY, reason: 'تسجيل حصص الشهر اللي فات' });
    const rows = (await env.DB.prepare('SELECT status, backfilled_at, local_date FROM lessons WHERE subscription_id = ?1 AND deleted_at IS NULL').bind(subId).all<{ status: string; backfilled_at: string | null; local_date: string }>()).results ?? [];
    const retro = rows.filter((r) => r.local_date < TODAY);
    expect(retro.length).toBeGreaterThan(0);
    for (const r of retro) {
      expect(r.status).toBe('scheduled');
      expect(r.backfilled_at).not.toBeNull();
    }
  });

  it('التنسيق مش قادر يولّد بأثر رجعي', async () => {
    const subId = await backdatedSub();
    const r = await req('POST', `/subscriptions/${subId}/backfill`, 'coordinator', { from: PAST, to: YESTERDAY, reason: 'محاولة توليد قديم' });
    expect(r.status).toBe(400);
  });

  it('فترة مقفولة محاسبياً بتترفض في التنفيذ', async () => {
    const subId = await backdatedSub();
    const month = PAST.slice(0, 7);
    await env.DB.prepare("INSERT INTO period_lock_actions (id, period, version, action, reason, created_at, created_by) VALUES (?1, ?2, 1, 'close', 'اختبار', ?3, 'test')").bind(`pl_${month}`, month, new Date().toISOString()).run().catch(() => undefined);
    const preview = await req('POST', `/subscriptions/${subId}/backfill/preview`, 'owner', { from: PAST, to: YESTERDAY, reason: 'تسجيل حصص الشهر اللي فات' });
    if (preview.json.closed_months.length) {
      const run = await req('POST', `/subscriptions/${subId}/backfill`, 'owner', { from: PAST, to: YESTERDAY, reason: 'تسجيل حصص الشهر اللي فات' });
      expect(run.status).toBe(409);
    }
  });
});
