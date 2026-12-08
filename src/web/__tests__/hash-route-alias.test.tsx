import { expect, it } from 'vitest';
import { parseHash } from '../hash-route';
// QA 5 ديسمبر: الروابط القديمة /invoices و/payments لازم توصل لصفحة الحسابات مش للرئيسية.
it('opens billing for the old invoices and payments links', () => {
  expect(parseHash('#/invoices')?.page).toBe('billing');
  expect(parseHash('#/payments')?.page).toBe('billing');
  expect(parseHash('#/invoices?tab=payments')?.args).toEqual({ tab: 'payments' });
  expect(parseHash('#/unknown-page')).toBeNull();
});
// QA 8 ديسمبر: /payments كان بيوصل تاب الفواتير (نفس طلب billing/invoices). دلوقتي بيفتح تاب المدفوعات،
// وأي تاب مكتوب في الرابط بيكسب على الافتراضي.
it('opens the payments tab for the payments link', () => {
  expect(parseHash('#/payments')?.args).toEqual({ tab: 'payments' });
  expect(parseHash('#/payments?tab=requests')?.args).toEqual({ tab: 'requests' });
  expect(parseHash('#/invoices')?.args).toEqual({});
});
