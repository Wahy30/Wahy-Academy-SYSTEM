import { describe, expect, it } from 'vitest';
import { RETRY_LABEL, registeredText } from './error-text';
import { UNAVAILABLE_CODES } from '../modules/billing/ui/invoice/IssueInvoice';

// (١) «السجل مش موجود» مش «الخدمة واقفة»: not_found لازم يوصل للموظف بنص السجل، مش بتنبيه الخدمة.
describe('not_found مش من أكواد الخدمة المش متاحة', () => {
  it('not_found مش في UNAVAILABLE_CODES', () => {
    expect(UNAVAILABLE_CODES).not.toContain('not_found');
    expect(UNAVAILABLE_CODES).toContain('forbidden');
  });
});

// (٢) الفقرة والزرار بياخدوا الكلمة من مكان واحد، في التنبيهين اللي كانوا مكتوبين بالإيد.
describe('تنبيهات مكتوبة من السجل', () => {
  it('invoice_unavailable بتشاور على الزرار بنفس كلمته', () => {
    const text = registeredText('invoice_unavailable') ?? '';
    expect(RETRY_LABEL).toBe('تحديث البيانات');
    expect(text).toContain(`«${RETRY_LABEL}»`);
    expect(text).not.toContain('تحديث الصفحة');
  });
  it('payroll_unavailable بتشاور على الزرار بنفس كلمته', () => {
    const text = registeredText('payroll_unavailable') ?? '';
    expect(text).toContain(`«${RETRY_LABEL}»`);
    expect(text).not.toContain('تحديث الصفحة');
  });
});
