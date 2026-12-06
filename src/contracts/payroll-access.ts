import type { Permission } from './permissions';
import type { Role } from './types';

// سياسة المرتبات الواحدة (F5) — قرار مالك ثابت مش إعداد قابل للتغيير.
// قرار المالك 6 ديسمبر 2026 4:57 ص: «Accountant on payroll: READ ONLY. Add accountant to the read set in the
// shared policy file, and nowhere else.» فالمحاسب موجود في `read` بس، ومش موجود في أي وضع تاني.
const grants: readonly Permission[] = ['payroll.read', 'billing.recordPayment'];
export const PAYROLL_ACCESS = {
  /** PR: قراءة المرتبات ومرتبات العاملين (شاشات القراءة والتفاصيل بس). */
  read: { roles: ['owner', 'admin', 'accountant'] as readonly Role[], grants },
  /** PW: إنشاء/تعديل/إلغاء مسودات المرتبات ومسودات مرتبات العاملين. */
  manage: { roles: ['owner', 'admin'] as readonly Role[], grants: [...grants, 'payroll.manage'] as readonly Permission[] },
  /** اعتماد أو عكس: مرتب العامل مالك بس (زي ترايجر billing_staff_payroll_settle_owner في 0131)، وعكس اعتماد المدرس مالك بس كمان. */
  settle: { roles: ['owner'] as readonly Role[], grants },
  /** تسجيل صرف على سجل معتمد: مالك وأدمن، زي payroll_payments وbilling_staff_payroll_payments_actor. */
  pay: { roles: ['owner', 'admin'] as readonly Role[], grants },
} as const;
export function payrollAllowed(mode: keyof typeof PAYROLL_ACCESS, role: Role, scope: (p: Permission) => string | null | undefined): boolean {
  const policy = PAYROLL_ACCESS[mode];
  return policy.roles.includes(role) && policy.grants.every(p => scope(p) === 'all');
}
