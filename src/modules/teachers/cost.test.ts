// م16 (٩ ديسمبر ٢٠٢٦) — تكلفة المدرس لكل حصة بالسعر الساري **يوم الحصة**، وبتتجمّع من الحصص نفسها.
// القاعدتان اللي بتتحكم في التكلفة: ق3 (بيتدفع: held + student_absent + الإلغاء المتلخر من الأسرة) وم15 (وقت الإلغاء).
// السعر الناقص **فجوة** مش صفر — الصفر بيدفن المشكلة جوه الرقم النهائي.
import { describe, expect, it } from 'vitest';
import { costTotals, lessonCost, rateOn, type RatePoint } from './cost';

const rates: RatePoint[] = [
  { rate_per_hour: 12000, currency: 'EGP', effective_from: '2026-01-01' },
  { rate_per_hour: 15000, currency: 'EGP', effective_from: '2026-10-01' },
  { rate_per_hour: 4000, currency: 'USD', effective_from: '2026-11-01' },
];
const held = { starts_at: '2026-12-10T16:00:00.000Z', local_date: '2026-12-10', duration_min: 60, status: 'held', cancelled_at: null, cancelled_by: null };

describe('م16 — السعر الساري يوم الحصة', () => {
  it('بياخد آخر سعر ساري قبل يوم الحصة أو فيه، مش السعر الحالي', () => {
    expect(rateOn(rates, '2026-12-10')?.rate_per_hour).toBe(4000);
    expect(rateOn(rates, '2026-10-01')?.rate_per_hour).toBe(15000);
    expect(rateOn(rates, '2026-09-30')?.rate_per_hour).toBe(12000);
  });
  it('يوم قبل أول سعر = مفيش سعر (فجوة)، والسعر الجديد مابيرجعش بالعكس للقديم', () => {
    expect(rateOn(rates, '2025-12-31')).toBeNull();
    expect(rateOn([], '2026-12-10')).toBeNull();
  });
});

describe('م16 — إيه اللي بيتدفع', () => {
  it('حصة محضورة: المدة × السعر الساري', () => {
    expect(lessonCost(held, rates, 1440)).toEqual({ cost: { minutes: 60, amount: 4000, currency: 'USD' } });
    const ninety = { ...held, duration_min: 90 };
    expect(lessonCost(ninety, rates, 1440)).toEqual({ cost: { minutes: 90, amount: 6000, currency: 'USD' } });
  });
  it('غياب الطالب بيتدفع، وغياب المدرس لأ', () => {
    expect(lessonCost({ ...held, status: 'student_absent' }, rates, 1440)).toHaveProperty('cost');
    expect(lessonCost({ ...held, status: 'teacher_absent' }, rates, 1440)).toEqual({ gap: 'not_payable' });
  });
  it('الإلغاء: الأسرة متلخر = بيتدفع، الأسرة في وقته = لأ، الأكاديمية = لأ', () => {
    const late = { ...held, status: 'cancelled', cancelled_by: 'family', cancelled_at: '2026-12-10T13:00:00.000Z' };
    const onTime = { ...held, status: 'cancelled', cancelled_by: 'family', cancelled_at: '2026-12-09T08:00:00.000Z' };
    expect(lessonCost(late, rates, 1440)).toHaveProperty('cost');
    expect(lessonCost(onTime, rates, 1440)).toEqual({ gap: 'not_payable' });
    expect(lessonCost({ ...late, cancelled_by: 'academy' }, rates, 1440)).toEqual({ gap: 'not_payable' });
    expect(lessonCost({ ...late, cancelled_by: 'teacher' }, rates, 1440)).toEqual({ gap: 'not_payable' });
    expect(lessonCost({ ...late, cancelled_at: null }, rates, 1440)).toEqual({ gap: 'not_payable' });
  });
  it('حصة لسه scheduled مش تكلفة — التقرير بيحسب اللي اتنفّذ بس', () => {
    expect(lessonCost({ ...held, status: 'scheduled' }, rates, 1440)).toEqual({ gap: 'not_payable' });
    expect(lessonCost({ ...held, status: 'rescheduled' }, rates, 1440)).toEqual({ gap: 'not_payable' });
  });
  it('مدرس مالوش سعر ساري يوم الحصة = فجوة no_rate مش صفر', () => {
    expect(lessonCost(held, [], 1440)).toEqual({ gap: 'no_rate' });
    expect(lessonCost({ ...held, local_date: '2025-06-01', starts_at: '2025-06-01T16:00:00.000Z' }, rates, 1440)).toEqual({ gap: 'no_rate' });
  });
});

describe('م16 — التجميع', () => {
  it('بيجمع لكل عملة لوحدها (ق6: مفيش جمع بين العملتين) وبيعد الفجوات', () => {
    const totals = costTotals([
      { cost: { minutes: 60, amount: 4000, currency: 'USD' } },
      { cost: { minutes: 30, amount: 2000, currency: 'USD' } },
      { cost: { minutes: 60, amount: 15000, currency: 'EGP' } },
      { gap: 'no_rate' }, { gap: 'no_rate' }, { gap: 'not_payable' },
    ]);
    expect(totals.byCurrency).toEqual({ USD: 6000, EGP: 15000 });
    expect(totals.minutes).toBe(150);
    expect(totals.gaps).toEqual({ no_rate: 2, not_payable: 1, no_minutes: 0 });
  });
});
