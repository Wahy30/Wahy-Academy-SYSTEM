import type { Permission } from './permissions';
import type { Role } from './types';

/** Fixed domain policy, never a mutable academy setting. Read does not imply write. */
const grants: readonly Permission[] = ['billing.read', 'billing.recordPayment'];
export const EXPENSE_ACCESS = {
  read: { roles: ['owner','admin','accountant'] as readonly Role[], grants },
  // قرار ٧ ديسمبر ٢٠٢٦ (بند أحمد ٤): المحاسب بيسجّل المصروف. السياسة هنا هي المصدر الوحيد،
  // والسيرفر والواجهة بيقروا منها — مفيش بوابة تانية بتقرر لوحدها.
  write: { roles: ['owner','admin','accountant'] as readonly Role[], grants },
  // قرار ٩ ديسمبر ٢٠٢٦ (خلية ٧): «يسجّل» بقى إنشاء **وتعديل مسودة** — المحاسب بيعدّل مسودة زي أودو.
  // الاعتماد والدفع والإلغاء والإبطال لسه على `manage` (مالك/أدمن)، والمرحّل بيتقفل بـ409 مش بـ403.
  manage: { roles: ['owner','admin'] as readonly Role[], grants },
} as const;
export function expenseAllowed(mode: keyof typeof EXPENSE_ACCESS, role: Role, scope: (p: Permission) => string | null | undefined): boolean {
  const policy = EXPENSE_ACCESS[mode];
  return policy.roles.includes(role) && policy.grants.every(p => scope(p) === 'all');
}
