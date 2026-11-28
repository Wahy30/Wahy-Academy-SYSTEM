// Partial Task 10 — UNREVIEWED. Read-only HTTP reports; service-only spend seal writer.
import type { ModuleDef, ModuleImpl } from '../../contracts/module';
import * as api from './api';

export const def: ModuleDef = {
  name: 'reports',
  routes: [
    { method: 'GET', path: '/reports/funnel', handler: 'funnel', permission: 'reports.read' },
    { method: 'GET', path: '/reports/acquisition', handler: 'acquisition', permission: 'reports.read' },
    { method: 'GET', path: '/reports/hours', handler: 'hours', permission: 'reports.read' },
    { method: 'GET', path: '/reports/stop-reasons', handler: 'stopReasons', permission: 'reports.read' },
  ],
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  tables: ['acquisition_spend_month_seals'], emits: [], handles: {},
};
export const module: ModuleImpl = { def, api };
