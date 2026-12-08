import type { Page } from '../access';

// صفحات الليست (طلب أحمد 7 ديسمبر: «الليست بكامل الشاشة زي أودو»): الصفحة اللي محتواها الأساسي سجل صفوف.
// على الصفحات دي الشل بيشيل حواف المحتوى والكروت، والجدول بياخد عرض الشاشة كله تحت شريط التحكم.
// صفحات الإعداد والتقارير والنماذج مش هنا — شكلها زي ما هو.
export const LIST_LAYOUT_PAGES: ReadonlySet<Page> = new Set<Page>([
  'billing', 'families', 'conversations', 'teachers', 'trials', 'subscriptions', 'lessons',
  'progressReports', 'tasks', 'expenses', 'users', 'ledgerAudit', 'ledgerReports',
]);

/** سجل مفتوح (familyId في المسار) أو الشريط بيقول «نموذج» = مش ليست. */
export function isListLayout(page: Page, familyId: string | undefined, viewMode: string | undefined): boolean {
  return LIST_LAYOUT_PAGES.has(page) && !familyId && viewMode !== 'form';
}
