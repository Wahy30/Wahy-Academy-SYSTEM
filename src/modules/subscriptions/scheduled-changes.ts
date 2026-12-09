// تاريخ السريان المستقبلي (قرار المالك 7 ديسمبر 2026): التغيير/الإيقاف بيتسجل بتاريخ سريان،
// والـ sweep (كل ٥ دقايق) بيطبقه في يومه عبر **نفس** دوال change/stop — مش نسخة تانية من الشرط.
// التطبيق بيكتب في الأثر إن التغيير كان مجدول من قبل ومين جدوله وامتى، عشان قاري السجل بعدين
// يفرّق بين تغيير عادي وتغيير اتظبط قبلها بأسابيع.
import { REASON_TEXT } from '../../shared/reason-text';
import { ApiError } from '../../contracts/api';
import type { Tx } from '../../contracts/module';
import { cairoToday, isIsoDate } from '../../shared/time';
import { ulid } from '../../shared/ulid';
import type { Ctx, Input } from './booking';
// الدورة بين الملفين آمنة: الاتنين بيستخدموا بعض جوه الدوال بس، مفيش استخدام وقت التحميل.
import { commit } from './service';

export const SCHEDULED_CHANGE_KINDS = ['change', 'stop'] as const;
export type ScheduledChangeKind = (typeof SCHEDULED_CHANGE_KINDS)[number];

export interface ScheduledChangeRow {
  id: string;
  subscription_id: string;
  kind: ScheduledChangeKind;
  effective_date: string;
  payload_json: string;
  status: 'scheduled' | 'applied' | 'cancelled' | 'failed';
  created_at: string;
  created_by: string;
  applied_at: string | null;
  applied_subscription_id: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancel_reason: string | null;
  failure_reason: string | null;
}

/** الحقول اللي بيتسجل منها الأثر — من غير أي حقل داخلي. */
const ROW_COLUMNS = `id, subscription_id, kind, effective_date, payload_json, status, created_at, created_by,
  applied_at, applied_subscription_id, cancelled_at, cancelled_by, cancel_reason, failure_reason`;

export function scheduledChangeView(r: ScheduledChangeRow) {
  return {
    id: r.id,
    kind: r.kind,
    effective_date: r.effective_date,
    status: r.status,
    scheduled_at: r.created_at,
    scheduled_by: r.created_by,
    applied_at: r.applied_at,
    applied_subscription_id: r.applied_subscription_id,
    cancelled_at: r.cancelled_at,
    cancelled_by: r.cancelled_by,
    cancel_reason: r.cancel_reason,
    failure_reason: r.failure_reason,
  };
}

/**
 * تاريخ السريان ما يكونش في الماضي — الحكم هنا في السيرفس مش في الفورم،
 * عشان أي مستدعي للـAPI ياخد نفس الرفض. «النهارده» مسموح: معناه «طبّقه في أول sweep».
 */
export function requireEffectiveDate(v: unknown, today: string): string {
  if (typeof v !== 'string' || !isIsoDate(v)) {
    throw new ApiError('validation', 'تاريخ السريان مطلوب بصيغة YYYY-MM-DD.', 'field_invalid_format', 'effective_date');
  }
  if (v < today) {
    throw new ApiError('validation', 'تاريخ السريان لا يكون في الماضي. اختر تاريخ النهارده أو تاريخ بعده.', 'field_invalid_format', 'effective_date');
  }
  return v;
}

/** جدولة تغيير أو إيقاف. صف مجدول واحد لكل اشتراك — اتنين بيتخانقوا. */
export async function scheduleChange(ctx: Ctx, subId: string, input: Input) {
  const today = cairoToday(ctx.now);
  const effective = requireEffectiveDate(input.effective_date, today);
  const kind = input.kind === 'stop' ? 'stop' : input.kind === 'change' ? 'change' : null;
  if (kind === null) {
    throw new ApiError('validation', 'نوع التغيير المجدول لازم يكون change أو stop.', 'field_invalid_format', 'kind');
  }
  const sub = await ctx.db
    .prepare(`SELECT id, status, updated_at FROM subscriptions WHERE id = ?1 AND deleted_at IS NULL`)
    .bind(subId)
    .first<{ id: string; status: string; updated_at: string }>();
  if (!sub) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  if (sub.status !== 'active' && sub.status !== 'paused') {
    throw new ApiError('conflict', 'مينفعش تجدول تغيير على اشتراك ' + sub.status + '.', 'invalid_state');
  }
  const pending = await ctx.db
    .prepare(`SELECT id, effective_date, kind FROM subscription_scheduled_changes WHERE subscription_id = ?1 AND status = 'scheduled'`)
    .bind(subId)
    .first<{ id: string; effective_date: string; kind: ScheduledChangeKind }>();
  if (pending) {
    throw new ApiError(
      'conflict',
      'فيه تغيير مجدول بالفعل على الاشتراك ده بتاريخ ' + pending.effective_date + '. الغيه الأول لو عايز تغيّره.',
      'duplicate_record',
      'effective_date',
    );
  }
  // الحمولة هي نفس حقول change/stop بالظبط — بيتحقق منها وقت التطبيق بنفس الدالة.
  const payload: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (k === 'effective_date' || k === 'kind' || k === 'expected_updated_at' || k === 'reason') continue;
    payload[k] = v;
  }
  const id = ulid();
  const at = ctx.now.toISOString();
  const by = ctx.auth.principal.kind === 'user' ? ctx.auth.principal.userId : 'system';
  ctx.tx.run(
    `INSERT INTO subscription_scheduled_changes(id, subscription_id, kind, effective_date, payload_json, status, created_at, created_by)
     VALUES(?1, ?2, ?3, ?4, ?5, 'scheduled', ?6, ?7)`,
    [id, subId, kind, effective, JSON.stringify(payload), at, by],
    { entity: 'subscription_scheduled_changes', entityId: id, action: 'schedule', after: { subscription_id: subId, kind, effective_date: effective } },
  );
  await commit(ctx.tx);
  return {
    id,
    kind,
    effective_date: effective,
    status: 'scheduled' as const,
    scheduled_at: at,
    scheduled_by: by,
  };
}

/** إلغاء قبل السريان: بيغيّر الحالة ويسجل السبب والفاعل — مفيش حذف، والصف بيفضل ظاهر. */
export async function cancelScheduledChange(ctx: Ctx, changeId: string, input: Input) {
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (reason.length < 3) {
    throw new ApiError('validation', 'اكتب سبب الإلغاء (٣ حروف على الأقل).', 'field_invalid_format', 'reason');
  }
  const row = await ctx.db
    .prepare(`SELECT ${ROW_COLUMNS} FROM subscription_scheduled_changes WHERE id = ?1`)
    .bind(changeId)
    .first<ScheduledChangeRow>();
  if (!row) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  if (row.status !== 'scheduled') {
    throw new ApiError('conflict', 'التغيير المجدول ده حالته ' + row.status + '، مينفعش يتلغي.', 'invalid_state');
  }
  const at = ctx.now.toISOString();
  const by = ctx.auth.principal.kind === 'user' ? ctx.auth.principal.userId : 'system';
  ctx.tx.run(
    `UPDATE subscription_scheduled_changes SET status = 'cancelled', cancelled_at = ?2, cancelled_by = ?3, cancel_reason = ?4
      WHERE id = ?1 AND status = 'scheduled'`,
    [changeId, at, by, reason],
    { entity: 'subscription_scheduled_changes', entityId: changeId, action: 'cancel', before: { status: 'scheduled' }, after: { status: 'cancelled', cancel_reason: reason } },
  );
  await commit(ctx.tx);
  return { id: changeId, status: 'cancelled' as const, cancelled_at: at, cancelled_by: by, cancel_reason: reason };
}

/** كل التغييرات المجدولة لاشتراك — الملغي والمطبّق والفاشل ظاهرين، مش متخفيين. */
export async function listScheduledChanges(db: D1Database, subId: string) {
  const { results } = await db
    .prepare(`SELECT ${ROW_COLUMNS} FROM subscription_scheduled_changes WHERE subscription_id = ?1 ORDER BY effective_date DESC, id DESC LIMIT 50`)
    .bind(subId)
    .all<ScheduledChangeRow>();
  return results.map(scheduledChangeView);
}

/**
 * التطبيق: بياخد الصفوف المستحقة وبيشغّل نفس change/stop بتاريخ السريان المسجل.
 * الفشل بيتسجل على الصف (status='failed' + السبب) وبيظهر — مش بيتبلع.
 */
export async function applyDueScheduledChanges(
  db: D1Database,
  tx: Pick<Tx, 'run'>,
  now: Date,
  apply: (row: ScheduledChangeRow, payload: Input, effective: string) => Promise<{ subscriptionId: string }>,
  limit = 10,
): Promise<{ applied: number; failed: number }> {
  const today = cairoToday(now);
  const { results } = await db
    .prepare(`SELECT ${ROW_COLUMNS} FROM subscription_scheduled_changes WHERE status = 'scheduled' AND effective_date <= ?1 ORDER BY effective_date, id LIMIT ?2`)
    .bind(today, limit)
    .all<ScheduledChangeRow>();
  const at = now.toISOString();
  let applied = 0;
  let failed = 0;
  for (const row of results) {
    const payload = JSON.parse(row.payload_json) as Input;
    try {
      const r = await apply(row, payload, row.effective_date);
      tx.run(
        `UPDATE subscription_scheduled_changes SET status = 'applied', applied_at = ?2, applied_subscription_id = ?3 WHERE id = ?1 AND status = 'scheduled'`,
        [row.id, at, r.subscriptionId],
        { entity: 'subscription_scheduled_changes', entityId: row.id, action: 'apply', before: { status: 'scheduled' }, after: { status: 'applied', applied_subscription_id: r.subscriptionId, effective_date: row.effective_date } },
      );
      applied += 1;
    } catch (e) {
      const msg = String((e as Error)?.message ?? e).slice(0, 500);
      tx.run(
        `UPDATE subscription_scheduled_changes SET status = 'failed', failure_reason = ?2 WHERE id = ?1 AND status = 'scheduled'`,
        [row.id, msg],
        { entity: 'subscription_scheduled_changes', entityId: row.id, action: 'apply_failed', before: { status: 'scheduled' }, after: { status: 'failed', failure_reason: msg } },
      );
      failed += 1;
    }
  }
  return { applied, failed };
}
