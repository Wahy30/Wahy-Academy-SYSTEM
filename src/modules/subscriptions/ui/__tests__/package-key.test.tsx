// عيب QA 5 ديسمبر: باقة بـ7 حصص في الأسبوع (مفتاحها بره القائمة المقفولة) كانت بتخرّب قايمة الباقات كلها،
// فحقل «الباقة» كان بيختفي من فورم إنشاء الاشتراك ويظهر بانر خطأ عام.
import { describe, expect, it } from 'vitest';
import { parsePackageRef } from '../validation';

describe('مفتاح الباقة بيتشتق من الأرقام', () => {
  it('باقة 60 دقيقة × 7 حصص بتتقري عادي', () => {
    expect(parsePackageRef({ id: 'p1', key: 'm60_w7', lesson_minutes: 60, lessons_per_week: 7 })).toEqual({ id: 'p1', key: 'm60_w7', lesson_minutes: 60, lessons_per_week: 7 });
  });
  it('مفتاح مش مطابق للأرقام أو عدد حصص مستحيل ← مرفوض', () => {
    expect(() => parsePackageRef({ id: 'p2', key: 'm60_w9', lesson_minutes: 60, lessons_per_week: 9 })).toThrow();
    expect(() => parsePackageRef({ id: 'p3', key: 'm30_w7', lesson_minutes: 60, lessons_per_week: 7 })).toThrow();
    expect(() => parsePackageRef({ id: 'p4', key: 'm50_w2', lesson_minutes: 50, lessons_per_week: 2 })).toThrow();
  });
});
