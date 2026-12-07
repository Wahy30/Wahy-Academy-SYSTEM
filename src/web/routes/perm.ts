import { scopeFor, type Permission } from '../../contracts/permissions';
import type { Role } from '../../contracts/types';
import type { Me } from '../api';

// أساس الصلاحية في الواجهة — كان في access.ts، واتنقل هنا عشان جدول المسارات يستخدمه من غير دايرة استيراد.
export const can = (me: Me, permission: Permission): boolean => me.permissions.includes(permission);
export const permissionScope = (me: Me, permission: Permission) => can(me, permission) ? (me.scopes === undefined ? scopeFor(me.user.role, permission) : me.scopes[permission] ?? null) : null;

/** بوابة تاب/سجل مكتوبة كبيانات في سطر المسار (فوق بوابة الصفحة نفسها): الدور، ومفاتيح لازم تكون موجودة، ومفاتيح لازم نطاقها all. */
export type Gate = { roles?: readonly Role[]; has?: readonly Permission[]; all?: readonly Permission[] };
export const passesGate = (me: Me, gate: Gate | undefined): boolean => !gate || (
  (!gate.roles || gate.roles.includes(me.user.role))
  && (gate.has ?? []).every(p => can(me, p))
  && (gate.all ?? []).every(p => permissionScope(me, p) === 'all'));
