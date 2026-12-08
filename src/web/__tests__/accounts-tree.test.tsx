import { describe, expect, it } from 'vitest';
import { SECTIONS, visibleItems } from '../shell/sections';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { Me, Role } from '../api';

// شجرة شريط الحسابات المعتمدة 5 ديسمبر 2026 (3:06 م): مطابقة لقسم المحاسبة في أودو 19 بالترتيب.
// البنود غير المبنية اتشالت من الشجرة بالكامل (قرار أحمد 5 ديسمبر: «شيل جميع الشاشات الغير مستخدمة»).
// 1099 الأمريكي اتشال بقرار صريح.
const me = (role: Role): Me => ({ user: { id: 'fictional-' + role, name: 'تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: true }, permissions: Object.keys(ROLE_GRANTS[role]) });
const accounts = SECTIONS.find(s => s.key === 'accounts')!;
const labels = (m: Me) => visibleItems(m, accounts).flatMap(i => [i.label, ...(i.children ?? []).map(c => c.label)]);

describe('شجرة شريط الحسابات (مطابقة أودو 19)', () => {
  it('المنيوهات الرئيسية بالترتيب المعتمد، ومفيش مجموعة فاضية بعد حذف الشاشات غير المستخدمة', () => {
    expect(accounts.items.map(i => i.label)).toEqual(['حسابات الأسر', 'المحاسبة', 'مراجعة', 'إعداد التقارير', 'البيانات', 'المصروفات', 'المرتبات', 'الباقات والأسعار']);
    for (const item of accounts.items) {
      if (item.page) continue;
      expect(item.children!.length, item.label).toBeGreaterThan(0);
      for (const child of item.children!) expect(child.page, item.label + ':' + child.label).toBeTruthy();
    }
    // قرار ٨ ديسمبر ٢٠٢٦: الشاشة اسمها «التصحيحات» (عكس دفعة · إشعار دائن · المرتجعات · الفواتير المتأخرة)،
    // وبند واحد بس في «مراجعة» — كانت مرتين باسم «المدينون المتأخرون» فما حد لاقى شاشة المرتجعات.
    // البحث بالاسم مش بالفهرس: حذف بند من المنيو (زي «لوحة البيانات» 8 ديسمبر 2026) بيزحّ الفهارس كلها.
    const group = (label: string) => accounts.items.find(i => i.label === label)!.children!.map(c => c.label);
    expect(group('حسابات الأسر')).toEqual(['فواتير الأسر', 'إصدار فاتورة', 'المدفوعات', 'الأسر']);
    expect(group('المحاسبة')).toEqual(['العمليات']);
    // قرار المنسق ٧ ديسمبر ٢٠٢٦: بند «طلبات الدفع المعلّقة» (تبويب `billing?tab=requests`) انتقل من «البيانات»
    // لأول «مراجعة» وبقى باسمه الحقيقي — كان اسمه «تذكيرات الفاتورة» تحت «البيانات» فما حد لاقى شاشة الاعتماد.
    expect(group('مراجعة')).toEqual(['التصحيحات', 'طلبات الدفع المعلّقة', 'سجل المراجعة', 'ميزان المراجعة', 'المدفوعات', 'فواتير صادرة غير مسددة', 'الفواتير الصادرة']);
    expect(accounts.settings?.label).toBe('إعدادات الحسابات');
    expect(JSON.stringify(accounts)).not.toContain('1099');
  });

  it('البنود المبنية بتوجّه لصفحاتها الحقيقية وكل الصفحات الـ15 لسه reachable', () => {
    const pages = new Set(accounts.items.flatMap(i => [i, ...(i.children ?? [])]).map(i => i.page).filter(Boolean));
    for (const p of ['billing', 'issueInvoice', 'corrections', 'expenses', 'payroll', 'payrollRead', 'payrollOwn', 'ledgerAccounts', 'ledgerTreasury', 'ledgerReports', 'ledgerAudit', 'prices', 'exchangeRates', 'fxSettings', 'financeSettings', 'families'])
      expect(pages.has(p as never), p).toBe(true);
  });

  it('التنقّل فيه الشاشات الشغالة بس: مفيش بند فاضي ولا بند «قريب»', () => {
    const ownerLabels = labels(me('owner'));
    expect(ownerLabels).toContain('التصحيحات');
    expect(ownerLabels).toContain('فواتير الأسر');
    expect(ownerLabels).not.toContain('الموردون'); // مجموعة كلها شاشات مش مستخدمة → اتشالت بالكامل
    for (const role of ['owner', 'admin', 'accountant', 'sales', 'coordinator', 'teacher'] as const) {
      const reachable = SECTIONS.flatMap(s => visibleItems(me(role), s)).flatMap(i => [i, ...(i.children ?? [])]);
      expect(reachable.filter(i => !i.page && !(i.children ?? []).length), role).toEqual([]);
    }
    const teacherLabels = labels(me('teacher'));
    expect(teacherLabels).not.toContain('التصحيحات');
    expect(teacherLabels).toContain('مرتباتي');
  });

  it('تسميات جدول المقارنة المعتمد: ميزان المراجعة والأرباح والخسائر على تقارير الحسابات، والضرائب مش في الشجرة', () => {
    const kids = accounts.items.flatMap(i => i.children ?? []);
    const trial = kids.filter(c => c.label === 'ميزان المراجعة');
    expect(trial.length).toBe(2); // مراجعة + إعداد التقارير — نفس الصفحة الموجودة
    for (const t of trial) expect(t.page).toBe('ledgerReports');
    expect(kids.find(c => c.label === 'الأرباح والخسائر')?.page).toBe('ledgerReports');
    // الشاشات غير المستخدمة اتشالت من الشجرة بالكامل (قرار أحمد 5 ديسمبر)
    expect(kids.find(c => c.label === 'قيود اليومية')).toBeUndefined();
    expect(kids.find(c => c.label === 'الضرائب')).toBeUndefined();
    expect(accounts.settings?.label).toBe('إعدادات الحسابات');
  });
});
