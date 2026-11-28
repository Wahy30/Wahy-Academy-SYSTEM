// Partial Task 12, manual/CSV and fake-only daily pull, UNREVIEWED.
import type { ModuleDef, ModuleImpl } from '../../contracts/module';
import * as api from './api';
import { META_PULL_JOB, scheduleMetaPull, runMetaPull, type MetaPullConfig } from './daily-pull';
export const def: ModuleDef = {
  name: 'meta',
  routes: [
    { method: 'GET', path: '/meta/spend', handler: 'list', permission: 'adSpend.read' },
    { method: 'POST', path: '/meta/spend', handler: 'manual', permission: 'adSpend.manage' },
    { method: 'POST', path: '/meta/spend/import', handler: 'importCsv', permission: 'adSpend.manage' },
  ],
  tables: ['ad_spend_daily'], emits: [], handles: {},
};
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// No runtime configuration or live adapter is installed. Only isolated local tests may inject a fake.
export function createMetaModule(config?: MetaPullConfig): ModuleImpl {
  return {def,api,daily:{async pullSpend(ctx){const status=await scheduleMetaPull(ctx,config);if(status==='not configured'||status==='blocked: accounting cutover')console.info('meta daily spend: '+status);}},jobs:{[META_PULL_JOB]:(job,ctx)=>runMetaPull(job,ctx,config)}};
}
export const module: ModuleImpl = createMetaModule();
