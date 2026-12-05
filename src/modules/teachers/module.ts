// وحدة teachers (CLAUDE.md §٨): الملف وربطه بحساب، الإتاحة بوقت محلي + منطقة IANA، الأجور (القيمة TODO).
// ملكية البيانات: الكاتب الوحيد لـ teachers و teacher_availability و teacher_rates (مسجلين في privacy.ts بـ subject: teacher).
// مفيش family_id في الجداول دي ← مفيش تعامل مع family.merged / family.anonymized.
// الأحداث: teacher.suspended (تعليق الطوارئ). تنبيه حد الساعات (teacher.nearCapacity) بيطلع من subscriptions.
import type { ModuleDef, ModuleImpl } from '../../contracts/module';
import * as api from './api';
import { stageTeacher, teacherImportStatus, importTeacher, teacherImportCleanup } from './import-service';

export const def: ModuleDef = {
  name: 'teachers',
  routes: [
    { method: 'POST', path: '/imports/:importId/teachers', handler: 'stageTeacher', permission: 'imports.manage' },
    { method: 'GET', path: '/imports/teachers/:id', handler: 'teacherImportStatus', permission: 'imports.manage' },
    // القراءة بالنطاق في الـ query نفسه: المدرس ← ملفه بس (user_id = :me).
    { method: 'GET', path: '/teachers', handler: 'list', permission: 'teachers.read' },
    { method: 'GET', path: '/teachers/me', handler: 'mine', permission: 'teachers.read' },
    { method: 'GET', path: '/teachers/:id', handler: 'get', permission: 'teachers.read' },
    { method: 'POST', path: '/teachers', handler: 'create', permission: 'teachers.write' },
    { method: 'PATCH', path: '/teachers/:id', handler: 'update', permission: 'teachers.write' },
    // M-06: تعليق طوارئ (الإدارة/المالك) — بيوقف الوصول والحجز الجديد فورًا ويسيب الحجوزات للتوزيع.
    { method: 'POST', path: '/teachers/:id/suspend', handler: 'suspend', permission: 'teachers.write' },
    { method: 'GET', path: '/teachers/:id/suspensions', handler: 'suspensions', permission: 'teachers.write' },
    // الإتاحة: المدرس يعدّل إتاحته هو بس (own)، والتنسيق والإدارة الكل. الملف نفسه teachers.write (الإدارة بس).
    // الإتاحة: مواعيد فعلية لكل تاريخ بتوقيت مصر + العميل (?from=YYYY-MM-DD&days=&client_tz= أو family_id=)
    { method: 'GET', path: '/teachers/:id/availability', handler: 'occurrences', permission: 'teachers.read' },
    { method: 'POST', path: '/teachers/:id/availability', handler: 'addSlot', permission: 'teachers.availability.write' },
    { method: 'POST', path: '/teachers/:id/default-join-url', handler: 'defaultJoinUrl', permission: 'teachers.availability.write' },
    { method: 'PATCH', path: '/teachers/:id/availability/:slotId', handler: 'updateSlot', permission: 'teachers.availability.write' },
    { method: 'DELETE', path: '/teachers/:id/availability/:slotId', handler: 'removeSlot', permission: 'teachers.availability.write' },
    // الأجور (CLAUDE.md §١١): الإدارة كامل، المدرس أجره بس.
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    { method: 'GET', path: '/teachers/:id/hours', handler: 'hours', permission: 'teachers.hours.read' },
    { method: 'GET', path: '/teachers/:id/rates', handler: 'rates', permission: 'payroll.read' },
    { method: 'POST', path: '/teachers/:id/rates', handler: 'addRate', permission: 'payroll.manage' },
  ],
  tables: ['teachers', 'teacher_availability', 'teacher_rates', 'teacher_suspensions', 'import_teacher_rows'],
  emits: ['teacher.suspended'],
  handles: {},
};

export const module: ModuleImpl = { def, api: { ...api, stageTeacher, teacherImportStatus }, jobs: { 'imports.teacher': importTeacher }, every5m: { importCleanup: teacherImportCleanup } };
