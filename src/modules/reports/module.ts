// Partial Task 10 — UNREVIEWED. Read-only reports routes; local warning storage plus mandatory privacy lifecycle only.
import type { ModuleDef, ModuleImpl } from '../../contracts/module';
import * as api from './api';
import { onWarningFamilyMerged,onWarningFamilyAnonymized } from './reschedule-warning-privacy';

export const def: ModuleDef = {
  name: 'reports',
  routes: [
    { method: 'GET', path: '/reports/funnel', handler: 'funnel', permission: 'reports.read' },
    { method: 'GET', path: '/reports/hours', handler: 'hours', permission: 'reports.read' },
    { method: 'GET', path: '/reports/stop-reasons', handler: 'stopReasons', permission: 'reports.read' },
  ],
  tables: ['family_reschedule_warnings'], emits: [], handles: {'family.merged':'onWarningFamilyMerged','family.anonymized':'onWarningFamilyAnonymized'},
};
export const module: ModuleImpl = { def, api, handlers:{onWarningFamilyMerged,onWarningFamilyAnonymized} };
