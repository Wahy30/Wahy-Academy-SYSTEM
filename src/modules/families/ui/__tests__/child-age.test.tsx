// عيب QA 5 ديسمبر: طفل بتاريخ ميلاد 2018 كان بيتعرض «السن مش محدد · سنة الميلاد: 2018».
import { describe, expect, it } from 'vitest';
import { childAgeText } from '../FamilyChildren';

describe('السن بيتحسب من سنة الميلاد وبيتحدث لوحده', () => {
  it('سنة ميلاد 2018 في 2026 ← حوالي 8، وفي 2027 ← حوالي 9 (مش متخزن)', () => {
    const c = { birth_year: 2018, age_at: null, age_recorded_at: null };
    expect(childAgeText(c, 2026)).toBe('السن حوالي 8 سنة (سنة الميلاد 2018)');
    expect(childAgeText(c, 2027)).toBe('السن حوالي 9 سنة (سنة الميلاد 2018)');
  });
  it('السن المسجل عند التسجيل بيفضل ظاهر مع السن المحسوب', () => {
    expect(childAgeText({ birth_year: 2018, age_at: 7, age_recorded_at: '2026-11-01T10:00:00.000Z' }, 2026)).toContain('السن عند التسجيل: 7');
  });
  it('مفيش سنة ميلاد ومفيش سن مسجل ← «السن مش محدد»', () => {
    expect(childAgeText({ birth_year: null, age_at: null, age_recorded_at: null }, 2026)).toBe('السن مش محدد');
  });
  it('سنة ميلاد مستحيلة (مستقبل) ما بتطلعش سن سالب', () => {
    expect(childAgeText({ birth_year: 2030, age_at: null, age_recorded_at: null }, 2026)).toBe('السن مش محدد');
  });
});
