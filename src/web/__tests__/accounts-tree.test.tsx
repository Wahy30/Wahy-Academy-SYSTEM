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
    expect(accounts.items.map(i => i.label)).toEqual(['لوحة البيانات', 'العملاء', 'الموردون', 'المحاسبة', 'مراجعة', 'إعداد التقارير', 'البيانات', 'المصروفات', 'المرتبات']);
    expect(accounts.items[1]!.children!.map(c => c.label)).toEqual(['فواتير العملاء', 'إصدار فاتورة', 'إشعارات دائنة', 'الدفعات', 'المنتجات', 'العملاء']);
    expect(accounts.items[2]!.children!.map(c => c.label)).toEqual(['الفواتير', 'الاستردادات', 'الدفعات', 'المنتجات', 'الموردون']);
    expect(accounts.items[3]!.children!.map(c => c.label)).toEqual(['العمليات', 'فود اليومية', 'الأصول والالتزامات', 'أصول', 'الفروض', 'جاري الشريك', 'تسوية', 'الإقرارات الضريبية', 'شروط الإغلاق']);
    expect(accounts.items[4]!.children!).toHaveLength(20);
    expect(accounts.items[5]!.children!).toHaveLength(22); // 23 بند أودو − 1099 الأمريكي
    expect(accounts.items[6]!.children!).toHaveLength(17); // 16 بند أودو + «مصدر سعر الصرف» تحت «العملة»
    expect(accounts.items[8]!.children!.map(c => c.label)).toEqual(['المرتبات', 'استحقاقات المدرسين', 'مرتباتي']);
    expect(accounts.settings?.label).toBe('الإعدادات المالية');
    expect(JSON.stringify(accounts)).not.toContain('1099');
  });

  it('البنود المبنية بتوجّه لصفحاتها الحقيقية وكل الصفحات الـ15 لسه reachable', () => {
    const pages = new Set(accounts.items.flatMap(i => [i, ...(i.children ?? [])]).map(i => i.page).filter(Boolean));
    for (const p of ['billing', 'issueInvoice', 'corrections', 'expenses', 'payroll', 'payrollRead', 'payrollOwn', 'ledgerAccounts', 'ledgerTreasury', 'ledgerReports', 'ledgerAudit', 'prices', 'exchangeRates', 'fxSettings', 'financeSettings'])
      expect(pages.has(p as never), p).toBe(true);
  });

  it('كل بند «قيد التنفيذ» ليه slug فريد وبيتوجّه لقسمه، والمجهول بيرجع null', () => {
    const slugs = SECTIONS.flatMap(s => s.items).flatMap(i => [i, ...(i.children ?? [])]).filter(i => i.wip).map(i => i.wip!);
    expect(slugs.length).toBeGreaterThan(40);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(wipOwner('credit-notes')?.section.key).toBe('accounts');
    expect(wipOwner('credit-notes')?.item.label).toBe('إشعارات دائنة');
    expect(wipOwner('vendors')?.item.label).toBe('الموردون');
    expect(wipOwner('nope')).toBeNull();
    expect(wipOwner(undefined)).toBeNull();
  });

  it('بنود «قيد التنفيذ» ظاهرة لقارئ القسم ومخفية عمّن ما يقدرش يفتحه، والمبنية محكومة بصلاحياتها', () => {
    const ownerLabels = labels(me('owner'));
    expect(ownerLabels).toContain('إشعارات دائنة'); // wip
    expect(ownerLabels).toContain('الموردون'); // مجموعة wip بالكامل
    expect(ownerLabels).toContain('فواتير العملاء'); // مبني
    const teacherLabels = labels(me('teacher'));
    expect(teacherLabels).not.toContain('إشعارات دائنة');
    expect(teacherLabels).not.toContain('الموردون');
    expect(teacherLabels).toContain('مرتباتي'); // صلاحيته الحالية مش بتتأثر
    expect(teacherLabels).not.toContain('استحقاقات المدرسين');
  });

  it('مسار #/wip/<slug> بيطابق البند والمجموعة الأم', () => {
    const wipItem = wipOwner('credit-notes')!.item;
    expect(itemMatches(wipItem, 'wip', {}, 'credit-notes')).toBe(true);
    expect(itemMatches(wipItem, 'wip', {}, 'vendors')).toBe(false);
    expect(itemMatches(wipItem, 'billing', {})).toBe(false);
  });
});
