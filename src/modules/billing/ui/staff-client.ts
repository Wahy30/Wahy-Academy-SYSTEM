// شاشة العاملين: قايمة الأقسام + بطاقات العاملين + إنشاء وتعديل بطاقة.
import { api, type Me } from '../../../web/api';
export type DepartmentView = { code: string; label_ar: string; active: number };
export type StaffMemberView = { id: string; user_id: string | null; teacher_id: string | null; display_label: string | null; department_code: string; department_label: string; active: number; phone: string | null; job_title: string | null; hire_date: string | null; version: number; anonymized_at: string | null };
export type StaffMemberBody = { department_code: string; display_label?: string | null; phone?: string | null; job_title?: string | null; hire_date?: string | null; active: number };
const array = (v: unknown, key: string) => (v && typeof v === 'object' && Array.isArray((v as Record<string, unknown>)[key]) ? (v as Record<string, unknown>)[key] as unknown[] : []);
export async function loadDepartments(_me: Me, signal?: AbortSignal): Promise<DepartmentView[]> {
  return array(await api<unknown>('GET', '/billing/departments', undefined, signal), 'departments') as DepartmentView[];
}
export async function loadStaff(_me: Me, department: string, signal?: AbortSignal): Promise<StaffMemberView[]> {
  return array(await api<unknown>('GET', '/billing/staff-members?department=' + encodeURIComponent(department), undefined, signal), 'members') as StaffMemberView[];
}
// QA 5 ديسمبر (P1): السيرفر بيطلب user_id و teacher_id صريحين (null = عامل مش مربوط بحساب ولا مدرس)،
// فالفورم اللي بيبعت الاسم والقسم بس كان هيرجع 400 «خانة مطلوبة» حتى بعد ما الـ403 اتصلح.
export const createStaffMember = (_me: Me, body: StaffMemberBody) => api<{ id: string; version: number }>('POST', '/billing/staff-members', { user_id: null, teacher_id: null, ...body });
export const reviseStaffMember = (_me: Me, id: string, version: number, body: Omit<StaffMemberBody, 'department_code'>) => api<{ id: string; version: number }>('PATCH', '/billing/staff-members/' + encodeURIComponent(id), { expected_version: version, ...body });
