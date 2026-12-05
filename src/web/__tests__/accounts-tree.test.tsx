import { describe, expect, it } from 'vitest';
import { SECTIONS, itemMatches, visibleItems, wipOwner } from '../shell/sections';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { Me, Role } from '../api';

// شجرة شريط الحسابات المعتمدة 5 ديسمبر 2026 (3:06 م): مطابقة لقسم المحاسبة في أودو 19 بالترتيب،
// والبنود غير المبنية ظاهرة وتفتح «قيد التنفيذ». 1099 الأمريكي اتشال بقرار صريح.
const me = (role: Role): Me => ({ user: { id: 'fictional-' + role, name: 'تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: true }, permissions: Object.keys(ROLE_GRANTS[role]) });
const accounts = SECTIONS.find(s => s.key === 'accounts')!;
const labels = (m: Me) => visibleItems(m, accounts).flatMap(i => [i.label, ...(i.children ?? []).map(c => c.label)]);

describe('شجرة شريط الحسابات (مطابقة أودو 19)', () => {
  it('المنيوهات الرئيسية بالترتيب المعتمد + بنود وهّابي بعد الستة', () => {
    // «الباقات والأسعار» اتشالت من جوه «العملاء» وبقت بند ظاهر تحت الحسابات (قرار المنسق 5 ديسمبر: القدرة كانت موجودة ومحدش لاقاها)
    expect(accounts.items.map(i => i.label)).toEqual(['لوحة البيانات', 'الباقات والأسعار', 'العملاء', 'الموردون', 'المحاسبة', 'مراجعة', 'إعداد التقارير', 'البيانات', 'المصروفات', 'المرتبات']);
    expect(accounts.items[2]!.children!.map(c => c.label)).toEqual(['فواتير الأسر', 'إصدار فاتورة', 'إشعارات دائنة', 'المدفوعات', 'الأسر']);
    expect(accounts.items[3]!.children!.map(c => c.label)).toEqual(['فواتير الموردين', 'مستردات الموردين', 'مدفوعات الموردين', 'الخدمات المشتراة', 'الموردون']);
    expect(accounts.items[4]!.children!.map(c => c.label)).toEqual(['العمليات', 'قيود اليومية', 'الأصول والالتزامات', 'أصول', 'الفروض', 'جاري الشريك', 'تسوية', 'الإقرارات الضريبية', 'شروط الإغلاق']);
    expect(accounts.items[5]!.children!).toHaveLength(20);
    expect(accounts.items[6]!.children!).toHaveLength(23); // 23 بند أودو − 1099 الأمريكي + «أعمار الديون» (بند م20، مواصفة أحمد)
    expect(accounts.items[7]!.children!).toHaveLength(17); // 16 بند أودو + «مصدر سعر الصرف» تحت «العملة»
    expect(accounts.items[9]!.children!.map(c => c.label)).toEqual(['العاملين', 'المرتبات', 'استحقاقات المدرسين', 'مرتباتي']);
    expect(accounts.settings?.label).toBe('إعدادات الحسابات');
    expect(JSON.stringify(accounts)).not.toContain('1099');
  });

  it('البنود المبنية بتوجّه لصفحاتها الحقيقية وكل الصفحات الـ15 لسه reachable', () => {
    const pages = new Set(accounts.items.flatMap(i => [i, ...(i.children ?? [])]).map(i => i.page).filter(Boolean));
    for (const p of ['billing', 'issueInvoice', 'corrections', 'expenses', 'payroll', 'payrollRead', 'payrollOwn', 'ledgerAccounts', 'ledgerTreasury', 'ledgerReports', 'ledgerAudit', 'prices', 'exchangeRates', 'fxSettings', 'financeSettings', 'families'])
      expect(pages.has(p as never), p).toBe(true);
  });

  it('كل بند «قيد التنفيذ» ليه slug فريد وبيتوجّه لقسمه، والمجهول بيرجع null', () => {
    const slugs = SECTIONS.flatMap(s => s.items).flatMap(i => [i, ...(i.children ?? [])]).filter(i => i.wip).map(i => i.wip!);
    expect(slugs.length).toBeGreaterThan(40);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(wipOwner('vendor-bills')?.section.key).toBe('accounts');
    expect(wipOwner('vendor-bills')?.item.label).toBe('فواتير الموردين');
    expect(wipOwner('vendors')?.item.label).toBe('الموردون');
    expect(wipOwner('nope')).toBeNull();
    expect(wipOwner(undefined)).toBeNull();
  });

  it('التنقّل مبيعرضش أي بند «قيد التنفيذ»: بيتشال، والمجموعة اللي كلها wip بتبقى معطّلة بشارة «قريب»', () => {
    const ownerLabels = labels(me('owner'));
    expect(ownerLabels).toContain('إشعارات دائنة'); // مبني (جوّه المدينين المتأخرين)
    expect(ownerLabels).toContain('فواتير الأسر'); // مبني
    // مجموعة كلها wip (الموردون) بتبقى بند معطّل بشارة «قريب»، مش بند شغال بيفتح صفحة فاضية
    const vendors = visibleItems(me('owner'), accounts).find(i => i.label === 'الموردون');
    expect(vendors?.soon).toBe(true);
    expect(vendors?.children).toEqual([]);
    // صفر بند wip ممكن يوصلك من التنقّل لأي دور
    for (const role of ['owner', 'admin', 'accountant', 'sales', 'coordinator', 'teacher'] as const) {
      const reachable = SECTIONS.flatMap(s => visibleItems(me(role), s)).flatMap(i => [i, ...(i.children ?? [])]);
      expect(reachable.filter(i => i.wip), role).toEqual([]);
    }
    const teacherLabels = labels(me('teacher'));
    expect(teacherLabels).not.toContain('إشعارات دائنة');
    expect(teacherLabels).not.toContain('الموردون');
    expect(teacherLabels).toContain('مرتباتي'); // صلاحيته الحالية مش بتتأثر
    expect(teacherLabels).not.toContain('استحقاقات المدرسين');
  });

  it('تسميات جدول المقارنة المعتمد: ميزان المراجعة والأرباح والخسائر على تقارير الحسابات، والضرائب ظاهرة قيد التنفيذ', () => {
    const kids = accounts.items.flatMap(i => i.children ?? []);
    const trial = kids.filter(c => c.label === 'ميزان المراجعة');
    expect(trial.length).toBe(2); // مراجعة + إعداد التقارير — نفس الصفحة الموجودة
    for (const t of trial) expect(t.page).toBe('ledgerReports');
    expect(kids.find(c => c.label === 'الأرباح والخسائر')?.page).toBe('ledgerReports');
    expect(kids.find(c => c.label === 'قيود اليومية')?.wip).toBe('journal-entries');
    for (const tax of ['الإقرارات الضريبية', 'الضرائب والشؤون المالية', 'التقرير الضريبي', 'الضرائب'])
      expect(kids.find(c => c.label === tax)?.wip, tax).toBeTruthy();
    expect(accounts.settings?.label).toBe('إعدادات الحسابات');
  });

  it('مسار #/wip/<slug> بيطابق البند والمجموعة الأم', () => {
    const wipItem = wipOwner('vendor-bills')!.item;
    expect(itemMatches(wipItem, 'wip', {}, 'vendor-bills')).toBe(true);
    expect(itemMatches(wipItem, 'wip', {}, 'vendors')).toBe(false);
    expect(itemMatches(wipItem, 'billing', {})).toBe(false);
  });
});
