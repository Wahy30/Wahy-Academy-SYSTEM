// وحدة trials (CLAUDE.md §٨): الحجز من الأوقات المتاحة بتوقيتين، الجروب، الحضور / عدم الحضور / إعادة الحجز، تقرير المدرس، العرض.
// ملكية البيانات: الكاتب الوحيد لـ trials (privacy.ts: subject family — report_plan شخصي بيتمسح بإخفاء الأسرة).
// الدمج والإخفاء: handlers.ts. المهام (التذكيرات ٢٤س/ساعة، مهلة الجروب، العرض، إعادة الحجز) في وحدة tasks من الأحداث.
// المراحل: pipeline بتسمع trial.booked / trial.attended.
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// الصلاحيات: المبيعات trials.read/write = all (قرار المالك، TASKS.md:96 و src/contracts/permissions.ts:124-126)؛ own مؤجل لحين قرار جديد. المدرس: trials.read/report = own.
import type { ModuleDef, ModuleImpl } from '../../contracts/module';
import * as api from './api';
import { onFamilyAnonymized, onFamilyMerged } from './handlers';

export const def: ModuleDef = {
  name: 'trials',
  routes: [
    { method: 'GET', path: '/trials', handler: 'list', permission: 'trials.read' },
    // الأوقات الفاضية للحجز: ?teacher_id=&from=YYYY-MM-DD&days=&duration_min=&client_tz=|family_id=
    { method: 'GET', path: '/trials/slots', handler: 'slots', permission: 'trials.read' },
    { method: 'GET', path: '/trials/:id', handler: 'get', permission: 'trials.read' },
    { method: 'POST', path: '/trials', handler: 'book', permission: 'trials.write' },
    { method: 'POST', path: '/trials/:id/rebook', handler: 'rebook', permission: 'trials.write' },
    { method: 'POST', path: '/trials/:id/attendance', handler: 'attendance', permission: 'trials.write' },
    { method: 'POST', path: '/trials/:id/group', handler: 'group', permission: 'trials.write' },
    { method: 'POST', path: '/trials/:id/cancel', handler: 'cancel', permission: 'trials.write' },
    { method: 'POST', path: '/trials/:id/offer', handler: 'offer', permission: 'trials.write' },
    { method: 'POST', path: '/trials/:id/report', handler: 'report', permission: 'trials.report' },
  ],
  tables: ['trials'],
  emits: ['family.mergeAuditRedaction', 'trial.booked', 'trial.rescheduled', 'trial.attended', 'trial.noShow', 'trial.reportReady', 'trial.cancelled', 'trial.groupJoined', 'trial.offerSent'],
  handles: {
    'family.merged': 'onFamilyMerged',
    'family.anonymized': 'onFamilyAnonymized',
  },
};

export const module: ModuleImpl = { def, api, handlers: { onFamilyMerged, onFamilyAnonymized } };
