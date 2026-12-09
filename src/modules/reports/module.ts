// Partial Task 10 — UNREVIEWED. HTTP reports remain read-only; scheduled summary writer only.
import type { ModuleDef, ModuleImpl } from '../../contracts/module';
import * as api from './api';
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { DAILY_STATS_JOB, COHORT_STATS_JOB, refreshCurrentFunnel, refreshCurrentCohort, runFunnelBackfill, runCohortBackfill, scheduleFunnelBackfill, scheduleCohortBackfill } from './daily-stats';

export const def: ModuleDef = {
  name: 'reports',
  routes: [
    { method: 'GET', path: '/reports/funnel', handler: 'funnel', permission: 'reports.read' },
    { method: 'GET', path: '/reports/funnel/families', handler: 'funnelFamilies', permission: 'reports.read' },
    { method: 'GET', path: '/reports/acquisition', handler: 'acquisition', permission: 'reports.executive' },
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    { method: 'GET', path: '/reports/decision-metrics', handler: 'decisionMetrics', permission: 'reports.executive' },
    // المرحلة ٣: مؤشرات الإعلانات ومطابقة ميتا بالأكاديمية (بتاريخ أول محادثة).
    { method: 'GET', path: '/reports/marketing-revenue', handler: 'marketingRevenueRoute', permission: 'reports.read' },
    // حكم Claude: سطح التسويق الإعلاني فقط (من غير CAC ولا تكلفة مبيعات)، كوهورت شهري ثابت بحد k.
    { method: 'GET', path: '/reports/marketing-ads', handler: 'marketingAdsRoute', permission: 'reports.read' },
    { method: 'GET', path: '/reports/revenue-series', handler: 'revenueSeries', permission: 'reports.read' },
    { method: 'GET', path: '/reports/ads', handler: 'ads', permission: 'reports.read' },
    { method: 'GET', path: '/reports/hours', handler: 'hours', permission: 'reports.read' },
    { method: 'GET', path: '/reports/stop-reasons', handler: 'stopReasons', permission: 'reports.read' },
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    { method: 'GET', path: '/reports/weekly', handler: 'weekly', permission: 'reports.read' },
    { method: 'GET', path: '/reports/monthly', handler: 'monthly', permission: 'reports.read' },
    { method: 'GET', path: '/reports/system-health', handler: 'systemHealth', permission: 'system.health' },
  ],
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  tables: ['daily_stats'], emits: [], handles: {},
};
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export const module: ModuleImpl = { def, api, daily: { stats: scheduleFunnelBackfill, cohort: scheduleCohortBackfill }, every5m: { stats: refreshCurrentFunnel, cohort: refreshCurrentCohort }, jobs: { [DAILY_STATS_JOB]: runFunnelBackfill, [COHORT_STATS_JOB]: runCohortBackfill } };
