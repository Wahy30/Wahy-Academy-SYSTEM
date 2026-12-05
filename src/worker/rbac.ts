// RBAC (CLAUDE.md §١١): قرار السماح لكل route من مصفوفة ROLE_GRANTS بس.
import { ApiError, type Authorization, type Principal } from '../contracts/api';
import { PUBLIC, PUBLIC_GUARDED, scopeFor, type RoutePermission } from '../contracts/permissions';

/** بيرجع Authorization أو بيرمي 401/403. على الـ public والـ public_guarded بيرجع null (الـ guard شغله في app.ts). */
export function authorize(principal: Principal | null, permission: RoutePermission): Authorization | null {
  if (permission === PUBLIC || permission === PUBLIC_GUARDED) return null;
  if (!principal) throw new ApiError('unauthorized', 'login required');
  if (principal.kind === 'user') {
    // شاشة صلاحيات الأدوار (أحمد 6 ديسمبر): الـ principal بيوصله الافتراضي + تعديلات المالك،
    // فالمصفوفة اللي المالك بيشوفها في الإعدادات هي اللي بتتحكم فعلًا. من غير grants بنرجع للمصفوفة الثابتة.
    const scope = principal.grants ? principal.grants[permission] ?? null : scopeFor(principal.role, permission);
    if (!scope) throw new ApiError('forbidden', `role "${principal.role}" lacks "${permission}"`, 'not_permitted');
    return { principal, permission, scope };
  }
  if (permission === 'users.manage') throw new ApiError('forbidden', 'service token cannot administer user accounts'); // حسابات المستخدمين بجلسة بشرية بس
  if (!principal.scopes.includes(permission)) throw new ApiError('forbidden', `token lacks "${permission}"`);
  return { principal, permission, scope: 'all' };
}
