// RBAC (CLAUDE.md §١١): قرار السماح لكل route من مصفوفة ROLE_GRANTS بس.
import { ApiError, type Authorization, type Principal } from '../contracts/api';
import { PUBLIC, scopeFor, type RoutePermission } from '../contracts/permissions';

/** بيرجع Authorization أو بيرمي 401/403. على الـ PUBLIC بيرجع null. */
export function authorize(principal: Principal | null, permission: RoutePermission): Authorization | null {
  if (permission === PUBLIC) return null;
  if (!principal) throw new ApiError('unauthorized', 'login required');
  if (principal.kind === 'user') {
    const scope = scopeFor(principal.role, permission);
    if (!scope) throw new ApiError('forbidden', `role "${principal.role}" lacks "${permission}"`);
    return { principal, permission, scope };
  }
  if (!principal.scopes.includes(permission)) throw new ApiError('forbidden', `token lacks "${permission}"`);
  return { principal, permission, scope: 'all' };
}
