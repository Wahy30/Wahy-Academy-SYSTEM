// توليد حصص بأثر رجعي لاشتراك (قرار أحمد 7 ديسمبر 2026 — إجماع الفريق): مالك/أدمن بس، نافذة محدودة،
// معاينة قبل التنفيذ، منع تكرار على السيرفر (فهرس uq_lessons_schedule_date + فحص داخل نفس المعاملة)،
// ورفض لو أي شهر في النافذة مقفول محاسبياً. الحصص بتتسجل status='scheduled' مع backfilled_at،
// فمبتتحسبش حضور ولا مستحقات مدرس (الاتنين بيتحسبوا من status='held') لحد ما حد يثبتها.
import { ApiError } from '../../contracts/api';
import { ulid } from '../../shared/ulid';
import { addDays, cairoToday, weekdayOf, zonedToUtc } from '../../shared/time';
import type { Ctx, Input } from './booking';
import { commit } from './service';

/** أقصى نافذة مسموحة للتوليد بأثر رجعي — مش مفتوحة على البحري. */
export const MAX_BACKFILL_DAYS = 366;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const isAdmin = (ctx: Ctx) => {
  const p = ctx.auth.principal;
  return p.kind === 'user' && (p.role === 'owner' || p.role === 'admin');
};
const day = (v: unknown, field: string): string => {
  if (typeof v !== 'string' || !ISO.test(v) || !Number.isFinite(Date.parse(v))) {
    throw new ApiError('validation', `${field} must be YYYY-MM-DD`, 'field_invalid_format', field);
  }
  return v;
};
const reasonOf = (v: unknown): string => {
  if (typeof v !== 'string' || v.trim() !== v || v.length < 3 || v.length > 300 || /[\x00-\x1f\x7f]/.test(v)) {
    throw new ApiError('validation', 'سبب التوليد بأثر رجعي مطلوب (من 3 لـ300 حرف) عشان يتسجل في السجل. اكتب السبب وبعدها جرّب تاني.', 'field_required', 'reason');
  }
  return v;
};

interface SubRow { id: string; child_id: string; family_id: string; teacher_id: string; start_date: string; end_date: string | null; status: string; schedule_tz: string; lesson_minutes: number }
interface Slot { schedule_id: string; local_date: string; starts_at: string }

interface Plan { sub: SubRow; from: string; to: string; reason: string; slots: Slot[]; already: number; closedMonths: string[] }

async function loadSub(ctx: Ctx, subId: string): Promise<SubRow> {
  const sub = await ctx.db.prepare(
    `SELECT s.id, s.child_id, s.family_id, s.teacher_id, s.start_date, s.end_date, s.status, s.schedule_tz, p.lesson_minutes
       FROM subscriptions s JOIN packages p ON p.id = s.package_id WHERE s.id = ?1 AND s.deleted_at IS NULL`,
  ).bind(subId).first<SubRow>();
  if (!sub) throw new ApiError('not_found', 'subscription not found');
  return sub;
}

/** يبني نفس النافذة مرتين: المعاينة والتنفيذ بيقروا من نفس الدالة عشان الرقم اللي المستخدم شافه هو اللي بيتنفذ. */
async function buildPlan(ctx: Ctx, subId: string, input: Input): Promise<Plan> {
  const sub = await loadSub(ctx, subId);
  const from = day(input.from, 'from');
  const to = day(input.to, 'to');
  const reason = reasonOf(input.reason);
  const today = cairoToday(ctx.now);
  if (from > to) throw new ApiError('validation', 'بداية الفترة بعد نهايتها. صحّح التاريخين.', 'field_invalid_format', 'from');
  if (to >= today) throw new ApiError('validation', 'التوليد بأثر رجعي للماضي بس. النهاية لازم تكون قبل النهاردة (' + today + ').', 'field_invalid_format', 'to');
  if (from < sub.start_date) throw new ApiError('validation', 'الفترة أقدم من بداية الاشتراك (' + sub.start_date + '). ابدأ من تاريخ البداية أو بعده.', 'field_invalid_format', 'from');
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  if (days > MAX_BACKFILL_DAYS) throw new ApiError('validation', 'أقصى فترة للتوليد بأثر رجعي ' + MAX_BACKFILL_DAYS + ' يوم. قسّمها على أكتر من مرة.', 'field_invalid_format', 'from');
  if (sub.status !== 'active') throw new ApiError('conflict', 'توليد حصص بأثر رجعي للاشتراكات النشطة بس. الاشتراك ده حالته "' + sub.status + '".', 'invalid_state');

  const scheds = (await ctx.db.prepare(
    `SELECT id, weekday, start_local, tz FROM schedules WHERE subscription_id = ?1 AND deleted_at IS NULL`,
  ).bind(subId).all<{ id: string; weekday: number; start_local: string; tz: string }>()).results ?? [];
  if (!scheds.length) throw new ApiError('conflict', 'الاشتراك مالوش جدول، فمفيش حصص تتولد. اضبط الجدول الأول.', 'invalid_state');

  const existing = (await ctx.db.prepare(
    `SELECT schedule_id, local_date FROM lessons WHERE subscription_id = ?1 AND deleted_at IS NULL AND local_date >= ?2 AND local_date <= ?3`,
  ).bind(subId, from, to).all<{ schedule_id: string | null; local_date: string | null }>()).results ?? [];
  const have = new Set(existing.map((r) => `${r.schedule_id}|${r.local_date}`));

  const last = sub.end_date && addDays(sub.end_date, -1) < to ? addDays(sub.end_date, -1) : to;
  const slots: Slot[] = [];
  let already = 0;
  for (let d = from; d <= last; d = addDays(d, 1)) {
    for (const sc of scheds) {
      if (weekdayOf(d) !== sc.weekday) continue;
      if (have.has(`${sc.id}|${d}`)) { already++; continue; }
      slots.push({ schedule_id: sc.id, local_date: d, starts_at: zonedToUtc(d, sc.start_local, sc.tz).toISOString() });
    }
  }

  const months = [...new Set(slots.map((s) => s.local_date.slice(0, 7)))];
  let closedMonths: string[] = [];
  if (months.length) {
    const rows = (await ctx.db.prepare(
      `SELECT period FROM ledger_effective_period_locks WHERE period IN (${months.map((_, i) => '?' + (i + 1)).join(',')})`,
    ).bind(...months).all<{ period: string }>()).results ?? [];
    closedMonths = rows.map((r) => r.period).sort();
  }
  return { sub, from, to: last, reason, slots, already, closedMonths };
}

/** معاينة قبل التنفيذ: الفترة الفعلية + عدد الحصص اللي هتتولد + اللي موجودة بالفعل + الشهور المقفولة. */
export async function previewBackfill(ctx: Ctx, subId: string, input: Input) {
  const plan = await buildPlan(ctx, subId, input);
  return {
    subscription_id: plan.sub.id, child_id: plan.sub.child_id, teacher_id: plan.sub.teacher_id,
    period_start: plan.from, period_end: plan.to, lesson_count: plan.slots.length,
    already_generated: plan.already, closed_months: plan.closedMonths,
    blocked: plan.closedMonths.length ? 'closed_period' : null,
  };
}

export async function runBackfill(ctx: Ctx, subId: string, input: Input) {
  if (!isAdmin(ctx)) {
    throw new ApiError('validation', 'التوليد بأثر رجعي مسموح للمالك أو الأدمن بس. كلّم المالك لو محتاجه.', 'not_permitted', 'subscription_id');
  }
  const plan = await buildPlan(ctx, subId, input);
  if (plan.closedMonths.length) {
    throw new ApiError('conflict', 'فيه شهر مقفول محاسبياً في الفترة (' + plan.closedMonths.join('، ') + '). التوليد بأثر رجعي ممنوع على فترة مقفولة — المالك يفتح الشهر الأول.', 'invalid_state', 'from');
  }
  if (!plan.slots.length) return { subscription_id: plan.sub.id, period_start: plan.from, period_end: plan.to, created: 0, already_generated: plan.already };

  const at = ctx.now.toISOString();
  for (const s of plan.slots) {
    const id = ulid();
    // ON CONFLICT على فهرس (schedule_id, local_date): التكرار بيتمنع على السيرفر حتى لو اتنين ضغطوا في نفس اللحظة.
    ctx.tx.run(
      `INSERT INTO lessons (id, subscription_id, family_id, schedule_id, local_date, teacher_id, starts_at, duration_min, status, backfilled_at, created_at, created_by, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'scheduled', ?9, ?9, ?10, ?9)
       ON CONFLICT (schedule_id, local_date) WHERE schedule_id IS NOT NULL AND deleted_at IS NULL DO NOTHING`,
      [id, plan.sub.id, plan.sub.family_id, s.schedule_id, s.local_date, plan.sub.teacher_id, s.starts_at, plan.sub.lesson_minutes, at, ctx.tx.actor],
      { entity: 'lessons', entityId: id, action: 'backfill', after: { subscription_id: plan.sub.id, schedule_id: s.schedule_id, local_date: s.local_date, starts_at: s.starts_at, backfilled_at: at, reason: plan.reason } },
    );
  }
  await commit(ctx.tx);
  return { subscription_id: plan.sub.id, period_start: plan.from, period_end: plan.to, created: plan.slots.length, already_generated: plan.already };
}

/**
 * قرار الأب 7 ديسمبر 2026: رد إنشاء اشتراك بتاريخ بداية ماضي بيجيب معاه معاينة الباك-فيل
 * (نفس أرقام التنفيذ) عشان الشاشة تعرضها قبل ما المستخدم يقرر. التنفيذ بيفضل على POST /subscriptions/:id/backfill.
 * لو المعاينة نفسها مش ممكنة (نافذة أقدم من الحد، شهر مقفول، …) بنرجّع السبب صريح — مش بنسكت ولا بنفشل الإنشاء.
 */
export async function attachBackfillPreview<T extends Record<string, unknown>>(ctx: Ctx, created: T, input: Input): Promise<T & { backfill_preview?: unknown }> {
  const sub = created.subscription as { id: string; start_date: string } | undefined;
  if (!sub || input.backfill_lessons === false) return created;
  const today = cairoToday(ctx.now);
  if (!(sub.start_date < today)) return created;
  const to = addDays(today, -1);
  try {
    const preview = await previewBackfill(ctx, sub.id, { from: sub.start_date, to: to < sub.start_date ? sub.start_date : to, reason: String(input.backdate_reason ?? 'إدخال اشتراك جاري') });
    return { ...created, backfill_preview: preview };
  } catch (e) {
    const err = e as { reasonCode?: string; message?: string };
    return { ...created, backfill_preview: { unavailable: true, reason: err.reasonCode ?? 'unavailable', message: err.message ?? '' } };
  }
}
