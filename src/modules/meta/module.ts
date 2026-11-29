// Task 12: manual/CSV, credential-backed pull, live transport gated pending deployment.
import type { ModuleDef, ModuleImpl } from '../../contracts/module';
import * as api from './api';
import { META_PULL_JOB, scheduleMetaPull, runMetaPull, type MetaPullConfig } from './daily-pull';
import { META_CONNECTION_JOB, runConnectionTest, storedPullConfig } from './connection';
import type { MetaCredentialClientFactory } from '../../integrations/meta-graph';
export const def: ModuleDef = {
  name: 'meta',
  routes: [
    { method: 'GET', path: '/meta/spend', handler: 'list', permission: 'adSpend.read' },
    { method: 'POST', path: '/meta/spend', handler: 'manual', permission: 'adSpend.manage' },
    { method: 'POST', path: '/meta/spend/import', handler: 'importCsv', permission: 'adSpend.manage' },
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    { method: 'GET', path: '/meta/spend/sync', handler: 'syncStatus', permission: 'settings.manage' },
    { method: 'GET', path: '/meta/spend/period', handler: 'period', permission: 'settings.manage' },
    { method: 'POST', path: '/meta/spend/snapshot', handler: 'snapshot', permission: 'settings.manage' },
    { method: 'GET', path: '/meta/connection', handler: 'connectionGet', permission: 'settings.manage' },
    { method: 'POST', path: '/meta/connection', handler: 'connectionSave', permission: 'settings.manage' },
    { method: 'POST', path: '/meta/connection/test', handler: 'connectionTest', permission: 'settings.manage' },
    { method: 'DELETE', path: '/meta/connection', handler: 'connectionDisconnect', permission: 'settings.manage' },
  ],
  tables: ['ad_spend_daily','integration_credentials'], emits: [], handles: {},
};
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Preserve existing local-only fake injection; production resolves stored credentials, never an injected fake.
export function createMetaModule(config?: MetaPullConfig,fake?:MetaCredentialClientFactory): ModuleImpl {
  const resolve=(ctx:Parameters<typeof storedPullConfig>[0])=>config&&ctx.env.APP_ENV==='local'?Promise.resolve(config):storedPullConfig(ctx,fake);
  return {def,api,daily:{async pullSpend(ctx){const status=await scheduleMetaPull(ctx,await resolve(ctx));if(status==='not configured'||status==='blocked: accounting cutover')console.info('meta daily spend: '+status);}},jobs:{[META_PULL_JOB]:async(job,ctx)=>runMetaPull(job,ctx,await resolve(ctx)),[META_CONNECTION_JOB]:(job,ctx)=>runConnectionTest(job,ctx,fake)}};
}
export const module: ModuleImpl = createMetaModule();
