// ٩ ديسمبر ٢٠٢٦: الإيقاف المؤقت وفترة صرف Meta على عقد الحقول الإجبارية — كل حالة ليها رسالتها.
import { describe, expect, it } from 'vitest';
import { validateFields } from '../form';
import { addDays } from '../../shared/time';
import { pauseFields, type PauseDraft } from '../../modules/subscriptions/ui/pause-fields';
import { metaPeriodFields } from '../../modules/billing/ui/meta-period-fields';

const today = '2026-12-09';
const pause = (patch: Partial<PauseDraft> = {}): PauseDraft => ({ return_date: '', hold_until: '', note: '', ...patch });
const pauseCheck = (patch: Partial<PauseDraft> = {}) => validateFields(pauseFields(today), pause(patch));
const period = (from: string, to: string) => validateFields(metaPeriodFields(), { from, to });

describe('pause and Meta period fields (contract)', () => {
  it('the pause needs a return date and refuses today, too far, an early seat date and a phone in the note', () => {
    expect(pauseCheck().errors.map((e) => e.id)).toEqual(['pause-return-date']);
    expect(pauseCheck().errors[0]!.message).toBe('اختار تاريخ الرجوع من التقويم.');
    expect(pauseCheck({ return_date: today }).errors[0]!.message).toBe('تاريخ الرجوع لازم يكون بعد النهارده.');
    expect(pauseCheck({ return_date: addDays(today, 400) }).errors[0]!.message).toContain('٣٦٦');
    expect(pauseCheck({ return_date: addDays(today, 30), hold_until: addDays(today, 1) }).errors.map((e) => e.id)).toEqual(['pause-hold-until']);
    expect(pauseCheck({ return_date: addDays(today, 30), hold_until: addDays(today, 1) }).errors[0]!.message).toBe('تاريخ حجز المكان لازم يكون بعد يومين على الأقل.');
    expect(pauseCheck({ return_date: addDays(today, 30), note: 'اتصل على 0101234567' }).errors.map((e) => e.id)).toEqual(['pause-note']);
    expect(pauseCheck({ return_date: addDays(today, 30), hold_until: addDays(today, 10), note: 'اتفقنا على الحجز' }).errors).toEqual([]);
  });
  it('the Meta period needs both dates, refuses an end before the start, and refuses a period longer than the limit', () => {
    expect(period('', '').errors.map((e) => e.id)).toEqual(['meta-period-from', 'meta-period-to']);
    expect(period('2026-12-09', '2026-12-01').errors.map((e) => e.id)).toEqual(['meta-period-to']);
    expect(period('2026-12-09', '2026-12-01').errors[0]!.message).toBe('نهاية الفترة لازم تكون بعد بدايتها.');
    const long = period('2026-01-01', '2026-12-09');
    expect(long.errors.map((e) => e.id)).toEqual(['meta-period-to']);
    expect(long.errors[0]!.message).toContain('الحد المسموح');
    expect(period('2026-12-01', '2026-12-09').errors).toEqual([]);
  });
});
