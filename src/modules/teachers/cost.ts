// م16 (٩ ديسمبر ٢٠٢٦) — تكلفة المدرس لكل حصة بالسعر الساري **يوم الحصة**، لا بالسعر الحالي.
// القواعد: ق3 (بيتدفع: held + student_absent + الإلغاء المتلخر من الأسرة) + م15 (وقت الإلغاء المسجّل).
// السعر الناقص فجوة (`no_rate`) مش صفر: الصفر بيدفن المشكلة جوه الرقم النهائي.
// الجمع لكل عملة لوحدها (ق6): مفيش جمع بين EGP وUSD.
import { isLateFamilyCancel } from '../subscriptions/late-cancel';

export interface RatePoint {
  /** قروش/سنتات — عدد صحيح. */
  rate_per_hour: number;
  currency: string;
  /** تاريخ السريان `YYYY-MM-DD` (مقارنة نصية آمنة للـISO). */
  effective_from: string;
}

export interface LessonCostInput {
  starts_at: string;
  /** يوم الحصة بتوقيت القاهرة — السعر بيتحدد بيه. */
  local_date: string;
  duration_min: number;
  status: string;
  cancelled_at: string | null;
  cancelled_by: string | null;
}

export type CostGap = 'not_payable' | 'no_rate' | 'no_minutes';

export interface LessonCost {
  minutes: number;
  amount: number;
  currency: string;
}

/** آخر سعر ساري في يوم الحصة أو قبله. مفيش سعر سابق ← null (فجوة، مش صفر). */
export function rateOn(rates: readonly RatePoint[], localDate: string): RatePoint | null {
  let pick: RatePoint | null = null;
  for (const rate of rates) if (rate.effective_from <= localDate && (!pick || rate.effective_from > pick.effective_from)) pick = rate;
  return pick;
}

/**
 * الحصة بتتدفع؟ (ق3) المحضورة وغياب الطالب دايمًا، والإلغاء بس لو الأسرة لغت متلخر.
 * غياب المدرس، الإلغاء في وقته، وإلغاء الأكاديمية مش بيتدفعوا — والمجدولة/المؤجلة مش تكلفة اتنفّذت لسه.
 */
export function isPayable(lesson: LessonCostInput, lateMinutes: number): boolean {
  if (lesson.status === 'held' || lesson.status === 'student_absent') return true;
  if (lesson.status !== 'cancelled') return false;
  return isLateFamilyCancel({ starts_at: lesson.starts_at, cancelled_at: lesson.cancelled_at, cancelled_by: lesson.cancelled_by }, lateMinutes);
}

export function lessonCost(lesson: LessonCostInput, rates: readonly RatePoint[], lateMinutes: number): { cost: LessonCost } | { gap: CostGap } {
  if (!isPayable(lesson, lateMinutes)) return { gap: 'not_payable' };
  if (!(lesson.duration_min > 0)) return { gap: 'no_minutes' };
  const rate = rateOn(rates, lesson.local_date);
  if (!rate) return { gap: 'no_rate' };
  // القروش بتقرب لأقرب قرش — التكلفة الكلية بتتجمع من الصفوف المقربة، مش بتقريب المجموع.
  return { cost: { minutes: lesson.duration_min, amount: Math.round((rate.rate_per_hour * lesson.duration_min) / 60), currency: rate.currency } };
}

export interface CostTotals {
  byCurrency: Record<string, number>;
  minutes: number;
  gaps: Record<CostGap, number>;
}

export function costTotals(rows: readonly ({ cost: LessonCost } | { gap: CostGap })[]): CostTotals {
  const totals: CostTotals = { byCurrency: {}, minutes: 0, gaps: { not_payable: 0, no_rate: 0, no_minutes: 0 } };
  for (const row of rows) {
    if ('cost' in row) {
      totals.byCurrency[row.cost.currency] = (totals.byCurrency[row.cost.currency] ?? 0) + row.cost.amount;
      totals.minutes += row.cost.minutes;
    } else totals.gaps[row.gap] += 1;
  }
  return totals;
}
