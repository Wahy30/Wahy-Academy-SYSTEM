// QA 5 ديسمبر (جيميناي + المنسق): المحاسب كان شايف «العاملين» و«استحقاقات المدرسين» في القايمة
// والضغط بيرجع 403 من السيرفر — «زرار ظاهر وتنفيذ مرفوض». الاختبار ده بيثبت إن ظهور الصفحة
// بيتبع نفس شرط بوابة السيرفر بالظبط، في الاتجاهين: اللي من حقّه يفتحه، واللي مش من حقّه يختفي.
import { describe, expect, it } from 'vitest';
import { canOpenPage, permissionScope } from '../access';
import { ROLE_GRANTS } from '../../contracts/permissions';
import { payrollAllowed } from '../../contracts/payroll-access';
import type { Me, Role } from '../api';

const me = (role: Role): Me => ({ user: { id: 'fictional-' + role, name: 'تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: false }, permissions: Object.keys(ROLE_GRANTS[role]) });

// قرار المالك 6 ديسمبر (Phase F): المحاسب بقى له قراءة المرتبات الإدارية — الشاشة تفتح،
// وكل زرار كتابة/اعتماد/عكس يظهر معطّل بسبب مكتوب باسم المالك. الاختبار القديم (QA 5 ديسمبر)
// كان بيثبت العكس، فاتحدّث للعقد الجديد بدل ما يتشال.
describe('شاشات المرتبات الإدارية: المحاسب يقرأ فقط', () => {
  it('العاملين واستحقاقات المدرسين بيفتحوا للمحاسب للقراءة', () => {
    expect(canOpenPage(me('accountant'), 'staff')).toBe(true);
    expect(canOpenPage(me('accountant'), 'payrollRead')).toBe(true);
  });
  it('المحاسب داخل وضع القراءة بس: مش إنشاء ولا اعتماد/عكس ولا صرف', () => {
    const scope = (role: Role) => (p: Parameters<typeof permissionScope>[1]) => permissionScope(me(role), p);
    expect(payrollAllowed('read', 'accountant', scope('accountant'))).toBe(true);
    for (const mode of ['manage', 'settle', 'pay'] as const) {
      expect(payrollAllowed(mode, 'accountant', scope('accountant')), mode).toBe(false);
    }
  });
  it('المالك والأدمن بيفتحوهم', () => {
    for (const role of ['owner', 'admin'] as const) {
      expect(canOpenPage(me(role), 'staff'), role).toBe(true);
      expect(canOpenPage(me(role), 'payrollRead'), role).toBe(true);
    }
  });
  it('«مرتباتي» للمدرّس تفضل شغالة — مفتاحها لوحده', () => {
    expect(canOpenPage(me('teacher'), 'payrollOwn')).toBe(true);
  });
});

describe('قراءة الدفتر للمحاسب مقصودة (قرار المنسق 5 ديسمبر، Q53)', () => {
  it('شجرة الحسابات وأعمار الديون وأسعار الصرف تفتح للمحاسب', () => {
    for (const page of ['ledgerAccounts', 'aging', 'exchangeRates', 'ledgerAudit'] as const) {
      expect(canOpenPage(me('accountant'), page), page).toBe(true);
    }
  });
  // قرار المنسق 5 ديسمبر (Q53): إقفال الفترة مش من شغل المحاسب — المفتاح اتشال من مصفوفته،
  // بدل ما المصفوفة تقول «مسموح» والسيرفر يرفض (Gate L للمالك).
  it('المحاسب مالوش مفتاح إقفال الفترة؛ المالك والأدمن ليهم', () => {
    expect(permissionScope(me('accountant'), 'billing.periodClose')).toBeNull();
    expect(permissionScope(me('owner'), 'billing.periodClose')).toBe('all');
    expect(permissionScope(me('admin'), 'billing.periodClose')).toBe('all');
  });
  it('إعدادات الحسابات تفضل للمالك والأدمن بس — المحاسب ميشوفهاش', () => {
    expect(canOpenPage(me('accountant'), 'financeSettings')).toBe(false);
    expect(canOpenPage(me('owner'), 'financeSettings')).toBe(true);
  });
});
