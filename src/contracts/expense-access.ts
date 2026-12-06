import type { Permission } from './permissions';
import type { Role } from './types';

/** Fixed domain policy, never a mutable academy setting. Read does not imply write. */
const grants: readonly Permission[] = ['billing.read', 'billing.recordPayment'];
export const EXPENSE_ACCESS = {
  read: { roles: ['owner','admin','accountant'] as readonly Role[], grants },
  write: { roles: ['owner','admin'] as readonly Role[], grants },
} as const;
export function expenseAllowed(mode: keyof typeof EXPENSE_ACCESS, role: Role, scope: (p: Permission) => string | null | undefined): boolean {
  const policy = EXPENSE_ACCESS[mode];
  return policy.roles.includes(role) && policy.grants.every(p => scope(p) === 'all');
}
