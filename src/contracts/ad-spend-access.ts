// سياسة الصرف الإعلاني (Phase G) — الملف الوحيد اللي فيه أسماء أدوار لهذا النوع من المستندات.
// الخطة المعتمدة: قراءة للمالك والأدمن والمحاسب والتسويق، والمبيعات مستثناة؛ الكتابة والترحيل للمالك بس.
// أي شرط على الدور في أي مكان تاني (سيرفر أو واجهة) لازم يقرأ من هنا.
import type { Permission } from './permissions';
import type { Role } from './types';

const readGrants: readonly Permission[] = ['adSpend.read'];
const writeGrants: readonly Permission[] = ['adSpend.read', 'adSpend.manage'];

export const AD_SPEND_ACCESS = {
  /** قراءة المستندات وأيام الصرف والتقارير. */
  read: { roles: ['owner', 'admin', 'accountant', 'marketing'] as readonly Role[], grants: readGrants, ownerOnly: false },
  /** تسجيل الصرف اليدوي وترحيله وتأجيله: مالك بس، والترحيل بيرحّل قيد في الدفتر. */
  write: { roles: ['owner'] as readonly Role[], grants: writeGrants, ownerOnly: true },
} as const;

export type AdSpendMode = keyof typeof AD_SPEND_ACCESS;

export function adSpendAllowed(mode: AdSpendMode, role: Role, scope: (p: Permission) => string | null | undefined): boolean {
  const policy = AD_SPEND_ACCESS[mode];
  return policy.roles.includes(role) && policy.grants.every((p) => scope(p) === 'all');
}
