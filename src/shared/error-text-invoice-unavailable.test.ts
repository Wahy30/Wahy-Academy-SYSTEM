import { describe, expect, it } from 'vitest';
import { RETRY_LABEL, registeredText } from './error-text';

// تنبيه «خدمة إصدار الفواتير مش متاحة»: الفقرة والزرار لازم يستخدموا نفس الكلمة،
// وإلا الموظف يدوّر على زرار بكلمة ويشوف زرار بكلمة تانية (8 ديسمبر 2026).
describe('invoice_unavailable', () => {
  const text = registeredText('invoice_unavailable') ?? '';
  it('بتشاور على الزرار بنفس كلمته', () => {
    expect(RETRY_LABEL).toBe('تحديث البيانات');
    expect(text).toContain(`«${RETRY_LABEL}»`);
  });
  it('مش بتقول «تحديث الصفحة» — كلمة تانية لنفس الفعل', () => {
    expect(text).not.toContain('تحديث الصفحة');
  });
});
