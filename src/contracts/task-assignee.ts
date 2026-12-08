// H (6 ديسمبر): مين يقدر يستلم مهمة — قاعدة واحدة للسيرفر (تحقق الكتابة) ولقايمة المرشحين في الواجهة.
// الدور لازم يكون من الأدوار اللي بتشتغل على المهام، ومعاه tasks.read في المصفوفة الفعلية (بعد تعديلات المالك)،
// مش في المصفوفة الافتراضية — عشان القايمة متعرضش حد السيرفر هيرفضه بعد تعديل الصلاحيات، ومتخبيش حد اتضاف.
import type { Role } from './types';
import type { Permission, Scope } from './permissions';

export const TASK_ASSIGNEE_ROLES = ['owner', 'admin', 'sales', 'coordinator'] as const satisfies readonly Role[];
export function canReceiveTasks(role: Role, grants: Partial<Record<Permission, Scope>>): boolean {
  return (TASK_ASSIGNEE_ROLES as readonly Role[]).includes(role) && !!grants['tasks.read'];
}
