import { canOpenPage, type Page } from '../access';
import type { Me } from '../api';
import type { PageArgs } from '../hash-route';

// أقسام الشل المشترك (مواصفة أحمد، 4 ديسمبر 2026): كل قسم ليه قائمة أفقية معرّفة هنا كبيانات،
// مش مكتوبة جوه الصفحات. ترتيب العناصر بترتيب الاستخدام اليومي، وأول 6 ظاهرين والباقي في «المزيد».
export type SectionKey = 'dashboard' | 'sales' | 'education' | 'accounts' | 'reports' | 'settings';
export type MenuItem = { label: string; page: Page; args?: PageArgs };
export type Section = { key: SectionKey; label: string; home: Page; items: MenuItem[]; settings?: MenuItem };

export const SECTIONS: Section[] = [
  // الرئيسية = أيقونة البيت بس: مفيش تاب ولا عنوان جنب اسم القسم (قرار أحمد 4 ديسمبر)
  { key: 'dashboard', label: 'الداشبورد', home: 'home', items: [] },
  {
    key: 'sales', label: 'المبيعات والعملاء', home: 'families', items: [
      { label: 'الأسر والعملاء', page: 'families' },
      { label: 'مراحل المبيعات', page: 'pipeline' },
      { label: 'المحادثات', page: 'conversations' },
      { label: 'الإرسال لشريحة', page: 'broadcasts' },
      { label: 'التجارب', page: 'trials' },
      { label: 'المهام', page: 'tasks' },
    ],
  },
  {
    key: 'education', label: 'التعليم', home: 'teachers', items: [
      { label: 'المدرسين', page: 'teachers' },
      { label: 'الاشتراكات', page: 'subscriptions' },
      { label: 'الحصص', page: 'lessons' },
      { label: 'تقارير التقدم', page: 'progressReports' },
    ],
  },
  {
    key: 'accounts', label: 'الحسابات', home: 'billing', items: [
      { label: 'الفواتير', page: 'billing' },
      { label: 'المدفوعات', page: 'billing', args: { tab: 'payments' } },
      { label: 'طلبات الدفع', page: 'billing', args: { tab: 'requests' } },
      { label: 'المتأخرات', page: 'corrections' },
      { label: 'التقارير', page: 'ledgerReports' },
      { label: 'المصروفات', page: 'expenses' },
      { label: 'المرتبات', page: 'payroll' },
      { label: 'استحقاقات المدرسين', page: 'payrollRead' },
      { label: 'مرتباتي', page: 'payrollOwn' },
      { label: 'الباقات والأسعار', page: 'prices' },
      { label: 'إصدار فاتورة', page: 'issueInvoice' },
      { label: 'الحسابات المالية', page: 'ledgerAccounts' },
      { label: 'الأرصدة والتحويلات', page: 'ledgerTreasury' },
      { label: 'أسعار الصرف', page: 'exchangeRates' },
      { label: 'مصدر سعر الصرف', page: 'fxSettings' },
      { label: 'سجل التغييرات المحاسبية', page: 'ledgerAudit' },
    ],
    settings: { label: 'الإعدادات', page: 'financeSettings' },
  },
  {
    key: 'reports', label: 'التقارير', home: 'reports', items: [
      { label: 'التقارير', page: 'reports' },
      { label: 'لوحة القرارات', page: 'decisionMetrics' },
    ],
  },
  {
    key: 'settings', label: 'الإعدادات', home: 'settings', items: [
      { label: 'الإعدادات', page: 'settings' },
      { label: 'المستخدمين', page: 'users' },
      { label: 'صحة السيستم', page: 'systemHealth' },
      { label: 'الاستيراد', page: 'imports' },
      { label: 'حسابي', page: 'account' },
    ],
  },
];

const tabOf = (args: PageArgs | undefined) => (args?.tab ?? '');
export const sameItem = (item: MenuItem, page: Page, args: PageArgs) => item.page === page && tabOf(item.args) === tabOf(args);

/** القسم اللي الصفحة الحالية بتاعته — بالتاب الأول لو الصفحة مكررة في أكتر من عنصر. */
export function sectionForRoute(page: Page, args: PageArgs): Section {
  const exact = SECTIONS.find(s => s.items.some(i => sameItem(i, page, args)));
  if (exact) return exact;
  return SECTIONS.find(s => s.items.some(i => i.page === page) || s.settings?.page === page) ?? SECTIONS[0]!;
}
export const visibleItems = (me: Me, section: Section) => section.items.filter(i => canOpenPage(me, i.page));
export const sectionSettings = (me: Me, section: Section) => (section.settings && canOpenPage(me, section.settings.page) ? section.settings : null);
