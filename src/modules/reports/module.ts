// Partial Task 10 — UNREVIEWED. Read-only reports; no tables, events, or jobs.
import type { ModuleDef, ModuleImpl } from '../../contracts/module';
import * as api from './api';

export const def: ModuleDef = {
  name: 'reports',
  routes: [
    { method: 'GET', path: '/reports/funnel', handler: 'funnel', permission: 'reports.read' },
    { method: 'GET', path: '/reports/acquisition', handler: 'acquisition', permission: 'reports.read' },
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    { method: 'GET', path: '/reports/decision-metrics', handler: 'decisionMetrics', permission: 'reports.read' },
    { method: 'GET', path: '/reports/hours', handler: 'hours', permission: 'reports.read' },
    { method: 'GET', path: '/reports/stop-reasons', handler: 'stopReasons', permission: 'reports.read' },
  ],
  tables: [], emits: [], handles: {},
};
export const module: ModuleImpl = { def, api };
