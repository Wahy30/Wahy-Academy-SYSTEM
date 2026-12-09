// م15 (٩ ديسمبر ٢٠٢٦) — قاعدة الإلغاء المتلخر: القد إيه إشعار اتّدى قبل الحصة، مش الحالة الحالية.
// متلخر لو `lesson_start − cancelled_at < الحد` **و** اللي لغا هو الأسرة. القاعدة دي هي اللي م16
// (تكلفة المدرس لكل حصة) هيتحسب عليها، فبتتكتب قبل الكود.
import { describe, expect, it } from 'vitest';
import { LATE_CANCEL_MINUTES_DEFAULT, isLateFamilyCancel, lateCancelMinutes } from './late-cancel';

const at = (hoursBeforeStart: number) => new Date(Date.parse('2026-12-10T12:00:00.000Z') - hoursBeforeStart * 3600_000).toISOString();
const lesson = { starts_at: '2026-12-10T12:00:00.000Z' };

describe('م15 — الإلغاء المتلخر', () => {
  it('الأسرة قبل الحصة بـ٣ ساعات = متلخر، وقبلها بـ٢٥ ساعة = مش متلخر', () => {
    expect(isLateFamilyCancel({ ...lesson, cancelled_at: at(3), cancelled_by: 'family' }, LATE_CANCEL_MINUTES_DEFAULT)).toBe(true);
    expect(isLateFamilyCancel({ ...lesson, cancelled_at: at(25), cancelled_by: 'family' }, LATE_CANCEL_MINUTES_DEFAULT)).toBe(false);
  });
  it('الحد نفسه حد فاصل: ٢٤ ساعة بالظبط مش متلخر (أقل من، مش أقل من أو يساوي)', () => {
    expect(isLateFamilyCancel({ ...lesson, cancelled_at: at(24), cancelled_by: 'family' }, LATE_CANCEL_MINUTES_DEFAULT)).toBe(false);
    expect(isLateFamilyCancel({ ...lesson, cancelled_at: at(23.99), cancelled_by: 'family' }, LATE_CANCEL_MINUTES_DEFAULT)).toBe(true);
  });
  it('غياب المدرس ولا إلغاء الأكاديمية مش إلغاء متلخر حتى لو قبلها بدقيقة', () => {
    for (const by of ['teacher', 'academy', null, '']) expect(isLateFamilyCancel({ ...lesson, cancelled_at: at(0.1), cancelled_by: by }, LATE_CANCEL_MINUTES_DEFAULT)).toBe(false);
  });
  it('من غير وقت إلغاء مسجّل مفيش حساب — مش بنفترض وقت', () => {
    expect(isLateFamilyCancel({ ...lesson, cancelled_at: null, cancelled_by: 'family' }, LATE_CANCEL_MINUTES_DEFAULT)).toBe(false);
    expect(isLateFamilyCancel({ ...lesson, cancelled_at: 'bad', cancelled_by: 'family' }, LATE_CANCEL_MINUTES_DEFAULT)).toBe(false);
  });
  it('الحد من الإعدادات: قيمة صالحة بتتقرا، والغلط بيرجع للافتراضي ٢٤ ساعة', () => {
    expect(LATE_CANCEL_MINUTES_DEFAULT).toBe(1440);
    // الوحدة دقايق: ٤٨ ساعة = ٢٨٨٠ دقيقة.
    expect(lateCancelMinutes(2880)).toBe(2880);
    expect(lateCancelMinutes('2880')).toBe(2880);
    expect(lateCancelMinutes(0)).toBe(0);
    for (const bad of [null, undefined, 'abc', -1, Number.NaN, 10081, 12.5, {}]) expect(lateCancelMinutes(bad)).toBe(LATE_CANCEL_MINUTES_DEFAULT);
  });
  it('حد صفر = كل إلغاء من الأسرة متلخر، وحد كبير = مفيش متلخر', () => {
    // حد صفر: متلخر بس لو الإلغاء حصل بعد بداية الحصة (الفرق سالب).
    expect(isLateFamilyCancel({ ...lesson, cancelled_at: at(-0.1), cancelled_by: 'family' }, 0)).toBe(true);
    expect(isLateFamilyCancel({ ...lesson, cancelled_at: at(0.1), cancelled_by: 'family' }, 0)).toBe(false);
    expect(isLateFamilyCancel({ ...lesson, cancelled_at: at(0.1), cancelled_by: 'family' }, 60 * 24 * 7)).toBe(true);
    expect(isLateFamilyCancel({ ...lesson, cancelled_at: at(200), cancelled_by: 'family' }, 60 * 24 * 7)).toBe(false);
  });
});
