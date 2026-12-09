// قاعدة أحمد 7 ديسمبر 2026: تاريخ العمل (paid_at / due_date / start_date) يوم بس — مفيش ساعة خالص.
// اللحظة (created_at / updated_at / وقت الترحيل) يوم + ساعة. النوع في الكود هو اللي يقول، مش الشاشة.
import { describe, expect, it } from 'vitest';
import { formatBusinessDate, formatDate, formatInstant } from '../format';

describe('تاريخ العمل من غير ساعة', () => {
  it('تاريخ-فقط بيتعرض زي ما هو', () => {
    expect(formatBusinessDate('2026-12-07')).toBe(formatDate('2026-12-07'));
  });

  it('دفعة محفوظة منتصف ليل القاهرة (22:00Z) → يوم بس، مش «12:00 ص»', () => {
    const out = formatBusinessDate('2026-12-06T22:00:00.000Z');
    expect(out).toBe(formatDate('2026-12-07'));
    expect(out).not.toBe(formatInstant('2026-12-06T22:00:00.000Z'));
  });

  it('منتصف ليل UTC كمان بيتعرض يوم بس', () => {
    expect(formatBusinessDate('2026-12-07T00:00:00.000Z')).toBe(formatDate('2026-12-07'));
  });

  it('دفعة اتسجلت ٣:٤٥ م: تاريخ العمل لسه يوم بس — الساعة مكانها created_at', () => {
    expect(formatBusinessDate('2026-12-07T13:45:00.000Z')).toBe(formatDate('2026-12-07'));
  });

  it('اللحظة بتفضل بالوقت (formatInstant ما اتغيّرش)', () => {
    expect(formatInstant('2026-12-07T13:45:00.000Z')).toContain('3:45');
  });

  it('فاضي → فاضي، وقيمة موجودة مش تاريخ → «تاريخ غير صحيح»', () => {
    expect(formatBusinessDate(null)).toBe('');
    expect(formatBusinessDate('abc')).toBe('تاريخ غير صحيح');
  });
});
