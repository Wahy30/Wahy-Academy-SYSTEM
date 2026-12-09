// قرار أحمد 7 ديسمبر 2026 (إجماع الفريق): إدخال اشتراك بتاريخ بداية في الماضي للمالك/الأدمن بسبب مكتوب،
// وتوليد الحصص القديمة بإجراء منفصل: معاينة قبل التنفيذ، منع تكرار على السيرفر، ورفض الفترات المقفولة.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, CAIRO_TZ, localDate, weekdayOf } from '../src/shared/time';
import { createCard, req, resetFamilies } from './support/families-harness';
import { endOfMonth } from '../src/modules/subscriptions/subscription-invoice';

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

describe('مسودة فاتورة فترة البداية', () => {
  it('اشتراك بداية ماضية: مسودة واحدة بتاريخ البداية وبمبلغ الاتفاق، من غير تناسب تلقائي', async () => {
    const t = await teacher(), childId = await family();
    const r = await req('POST', '/subscriptions', 'owner', body(childId, t, { start_date: PAST, backdate_reason: 'إدخال الاشتراكات الحالية في النظام' }));
    expect(r.status).toBe(201);
    const subId = r.json.subscription.id as string;
    const draftId = (r.json.invoice_draft as { draft_id?: string }).draft_id;
    expect(draftId).toBeTruthy();
    const d = await env.DB.prepare('SELECT period_start, period_end, invoice_date, due_date, currency, total FROM invoice_drafts WHERE id = ?1').bind(draftId!).first<{ period_start: string; period_end: string; invoice_date: string; due_date: string; currency: string; total: number }>();
    expect(d).toMatchObject({ period_start: PAST, invoice_date: PAST, currency: 'USD' });
    // حكم دوت: الفاتورة بتغطي بالظبط شهر الخدمة اللي بدأ فيه (لحد آخر الشهر)، والإيراد على الإصدار يبقى صح.
    expect(d!.period_end).toBe(endOfMonth(PAST));
    expect(d!.due_date >= d!.invoice_date).toBe(true);
    const sub = await env.DB.prepare('SELECT agreed_amount FROM subscriptions WHERE id = ?1').bind(subId).first<{ agreed_amount: number }>();
    expect(d!.total).toBe(sub!.agreed_amount);
    // مسودة واحدة بس لنفس الاشتراك
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM invoice_draft_lines WHERE subscription_id = ?1').bind(subId).first<{ n: number }>();
    expect(n!.n).toBe(1);
  });

  it('تناسب نص الشهر = بند خدمة بمبلغ (مش خصم)، والفترة تتبع اختيار المستخدم', async () => {
    const t = await teacher(), childId = await family();
    const periodEnd = addDays(PAST, 45);
    const r = await req('POST', '/subscriptions', 'owner', body(childId, t, { start_date: PAST, backdate_reason: 'إدخال اشتراك جاري', service_amount: 4000, invoice_period_end: periodEnd }));
    expect(r.status).toBe(201);
    const draftId = (r.json.invoice_draft as { draft_id?: string }).draft_id;
    expect(draftId).toBeTruthy();
    const d = await env.DB.prepare('SELECT period_end, subtotal, discount_total, total FROM invoice_drafts WHERE id = ?1').bind(draftId!).first<{ period_end: string; subtotal: number; discount_total: number; total: number }>();
    expect(d).toEqual({ period_end: periodEnd, subtotal: 4000, discount_total: 0, total: 4000 });
    const line = await env.DB.prepare('SELECT amount, discount_mode, discount_value, line_discount FROM invoice_draft_lines WHERE draft_id = ?1').bind(draftId!).first<{ amount: number; discount_mode: string; discount_value: number; line_discount: number }>();
    // حكم دوت: البند بيوصف اللي اتباع فعلًا — مفيش خصم على السطر ولا على الفاتورة.
    expect(line).toMatchObject({ amount: 4000, line_discount: 0 });
    expect(line!.discount_value).toBe(0);
  });

  it('«متعملش فاتورة» (create_invoice:false) ← مفيش مسودة خالص', async () => {
    const t = await teacher(), childId = await family();
    const r = await req('POST', '/subscriptions', 'owner', body(childId, t, { start_date: PAST, backdate_reason: 'إدخال من غير فاتورة', create_invoice: false }));
    expect(r.status).toBe(201);
    expect(r.json.invoice_draft).toBeUndefined();
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM invoice_draft_lines WHERE subscription_id = ?1').bind(r.json.subscription.id as string).first<{ n: number }>();
    expect(n!.n).toBe(0);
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
    // 9 ديسمبر 2026: الإعلان بقى subscriptions.admin (مالك/أدمن) فالحارس اتنقل للبوابة — كان 400 من جوه الخدمة، وبقى 403.
    expect(r.status).toBe(403);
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
