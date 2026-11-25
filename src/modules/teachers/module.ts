// وحدة teachers (CLAUDE.md §٨): الملف وربطه بحساب، الإتاحة بوقت محلي + منطقة IANA، الأجور (القيمة TODO).
// ملكية البيانات: الكاتب الوحيد لـ teachers و teacher_availability و teacher_rates (مسجلين في privacy.ts بـ subject: teacher).
// مفيش family_id في الجداول دي ← مفيش تعامل مع family.merged / family.anonymized.
// الأحداث: مفيش في المهمة دي. تنبيه حد الساعات (teacher.nearCapacity) بييجي مع الجداول في مهمة ٧.
import type { ModuleDef, ModuleImpl } from '../../contracts/module';
import * as api from './api';

export const def: ModuleDef = {
  name: 'teachers',
  routes: [
    // القراءة بالنطاق في الـ query نفسه: المدرس ← ملفه بس (user_id = :me).
    { method: 'GET', path: '/teachers', handler: 'list', permission: 'teachers.read' },
    { method: 'GET', path: '/teachers/me', handler: 'mine', permission: 'teachers.read' },
    { method: 'GET', path: '/teachers/:id', handler: 'get', permission: 'teachers.read' },
    { method: 'POST', path: '/teachers', handler: 'create', permission: 'teachers.write' },
    { method: 'PATCH', path: '/teachers/:id', handler: 'update', permission: 'teachers.write' },
    // الإتاحة: مواعيد فعلية لكل تاريخ بتوقيت مصر + العميل (?from=YYYY-MM-DD&days=&client_tz= أو family_id=)
    { method: 'GET', path: '/teachers/:id/availability', handler: 'occurrences', permission: 'teachers.read' },
    { method: 'POST', path: '/teachers/:id/availability', handler: 'addSlot', permission: 'teachers.write' },
    { method: 'PATCH', path: '/teachers/:id/availability/:slotId', handler: 'updateSlot', permission: 'teachers.write' },
    { method: 'DELETE', path: '/teachers/:id/availability/:slotId', handler: 'removeSlot', permission: 'teachers.write' },
    // الأجور (CLAUDE.md §١١): الإدارة كامل، المدرس أجره بس.
    { method: 'GET', path: '/teachers/:id/rates', handler: 'rates', permission: 'payroll.read' },
    { method: 'POST', path: '/teachers/:id/rates', handler: 'addRate', permission: 'payroll.manage' },
  ],
  tables: ['teachers', 'teacher_availability', 'teacher_rates'],
  emits: [],
  handles: {},
};

export const module: ModuleImpl = { def, api };
