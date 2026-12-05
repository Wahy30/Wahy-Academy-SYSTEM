// QA 5 ديسمبر (جيميناي + المنسق): المحاسب كان شايف «العاملين» و«استحقاقات المدرسين» في القايمة
// والضغط بيرجع 403 من السيرفر — «زرار ظاهر وتنفيذ مرفوض». الاختبار ده بيثبت إن ظهور الصفحة
// بيتبع نفس شرط بوابة السيرفر بالظبط، في الاتجاهين: اللي من حقّه يفتحه، واللي مش من حقّه يختفي.
import { describe, expect, it } from 'vitest';
import { canOpenPage } from '../access';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { Me, Role } from '../api';

const me = (role: Role): Me => ({ user: { id: 'fictional-' + role, name: 'تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: false }, permissions: Object.keys(ROLE_GRANTS[role]) });

describe('شاشات المرتبات الإدارية: المحاسب مش من حقّه', () => {
  it('العاملين واستحقاقات المدرسين مخفيين عن المحاسب (السيرفر بيرفضه بـ403)', () => {
    expect(canOpenPage(me('accountant'), 'staff')).toBe(false);
    expect(canOpenPage(me('accountant'), 'payrollRead')).toBe(false);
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
  it('إعدادات الحسابات تفضل للمالك والأدمن بس — المحاسب ميشوفهاش', () => {
    expect(canOpenPage(me('accountant'), 'financeSettings')).toBe(false);
    expect(canOpenPage(me('owner'), 'financeSettings')).toBe(true);
  });
});
