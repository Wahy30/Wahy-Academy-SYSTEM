import { describe, expect, it } from 'vitest';
import { hasPhoneLike } from '../../keys';
import { validNote } from '../validation';
describe('ملاحظة الحصة: رقم تليفون ممنوع', () => {
  it.each(['تواصل على 01012345678', '010-1234-5678', '+20 10 1234 5678', '٠١٠١٢٣٤٥٦٧٨', '۰۱۰۱۲۳۴۵۶۷۸', '(010) 1234.5678'])('بيترفض %s', (t) => {
    expect(hasPhoneLike(t)).toBe(true);
    expect(validNote(t)).toBe(false);
  });
  it.each(['', 'الطالب اتأخر 10 دقايق', 'حصة 2026-12-04 الساعة 8', '1234567'])('بيتقبل %s', (t) => {
    expect(hasPhoneLike(t)).toBe(false);
    expect(validNote(t)).toBe(true);
  });
});
