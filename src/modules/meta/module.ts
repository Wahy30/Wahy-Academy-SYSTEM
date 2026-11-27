// Partial Task 12, manual/CSV only, UNREVIEWED.
import type { ModuleDef, ModuleImpl } from '../../contracts/module';
import * as api from './api';
export const def: ModuleDef = {
  name: 'meta',
  routes: [
    { method: 'GET', path: '/meta/spend', handler: 'list', permission: 'adSpend.read' },
    { method: 'POST', path: '/meta/spend', handler: 'manual', permission: 'adSpend.manage' },
    { method: 'POST', path: '/meta/spend/import', handler: 'importCsv', permission: 'adSpend.manage' },
  ],
  tables: ['ad_spend_daily','ad_analytics_dimensions','ad_analytics_fixture_monthly'], emits: [], handles: {},
};
export const module: ModuleImpl = { def, api };
