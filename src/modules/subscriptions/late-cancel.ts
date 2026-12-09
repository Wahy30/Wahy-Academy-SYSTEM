// م15 (٩ ديسمبر ٢٠٢٦) — الإلغاء المتلخر: قد إيه إشعار اتّدى قبل الحصة.
// القاعدة (ق3): الأجر بيتدفع في `held` و`student_absent` **والإلغاء المتلخر من الأسرة**، ومش بيتدفع في غياب
// المدرس ولا الإلغاء في وقته ولا إلغاء الأكاديمية. «متلخر» = `starts_at − cancelled_at < الحد`، والحد إعداد
// افتراضي ٢٤ ساعة. الحساب من وقت الإلغاء المسجّل، مش من الحالة الحالية ولا من وقت التعديل الأخير.
import type { D1Database } from '@cloudflare/workers-types';

/** مفتاح الإعداد في جدول `settings` — قيمته رقم دقايق. مش متخزّن على الحصة: بيتقارن وقت الحساب. */
export const LATE_CANCEL_MINUTES_KEY = 'late_cancel_minutes';
export const LATE_CANCEL_MINUTES_DEFAULT = 24 * 60;
/** أقصى حد معقول: أسبوع. أكبر من كده غالبًا غلط في الإعداد مش سياسة. */
const LATE_CANCEL_MINUTES_MAX = 7 * 24 * 60;

/** قيمة الإعداد ← دقايق. أي حاجة مش عدد صحيح بين ٠ و١٠٠٨٠ بترجع للافتراضي (مفيش حد «تقريبًا»). */
export function lateCancelMinutes(raw: unknown): number {
  const n = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
  if (typeof n !== 'number' || !Number.isFinite(n) || !Number.isInteger(n) || n < 0 || n > LATE_CANCEL_MINUTES_MAX) return LATE_CANCEL_MINUTES_DEFAULT;
  return n;
}

/** نفس قراءة باقي الإعدادات (alerts/system-alert): COALESCE على `settings.value_json` والافتراضي في SQL. */
export const LATE_CANCEL_MINUTES_SQL = `(SELECT COALESCE(json_extract(value_json, '$'), ${LATE_CANCEL_MINUTES_DEFAULT}) FROM settings WHERE key = '${LATE_CANCEL_MINUTES_KEY}' AND deleted_at IS NULL)`;

export async function lateCancelThreshold(db: D1Database): Promise<number> {
  const row = await db.prepare(`SELECT ${LATE_CANCEL_MINUTES_SQL} AS minutes`).first<{ minutes: unknown }>();
  return lateCancelMinutes(row?.minutes);
}

export interface CancelFacts {
  /** بداية الحصة (ISO). */
  starts_at: string;
  /** وقت الإلغاء المسجّل (ISO) — NULL لو الحصة اتلغت قبل م15 (مفيش وقت معروف). */
  cancelled_at: string | null;
  /** مين لغا: family / teacher / academy. */
  cancelled_by: string | null;
}

/**
 * إلغاء متلخر من الأسرة؟ بيحتاج **الاتنين**: اللي لغا يكون الأسرة، ووقت الإلغاء يكون مسجّل.
 * حصة قديمة اتلغت قبل م15 ومفيش لها وقت ← مش متلخرة، ومش بنفترض وقت.
 */
export function isLateFamilyCancel(facts: CancelFacts, thresholdMinutes: number): boolean {
  if (facts.cancelled_by !== 'family' || !facts.cancelled_at) return false;
  const start = Date.parse(facts.starts_at);
  const cancelledAt = Date.parse(facts.cancelled_at);
  if (!Number.isFinite(start) || !Number.isFinite(cancelledAt)) return false;
  return start - cancelledAt < thresholdMinutes * 60_000;
}
