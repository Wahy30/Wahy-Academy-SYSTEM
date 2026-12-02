// Task 12: manual/CSV, credential-backed pull, live transport gated pending deployment.
import type { ModuleDef, ModuleImpl } from '../../contracts/module';
import * as api from './api';
import { META_PULL_JOB, scheduleMetaPull, runMetaPull, type MetaPullConfig } from './daily-pull';
import { META_CONNECTION_JOB, runConnectionTest, storedPullConfig } from './connection';
import type { MetaCredentialClientFactory } from '../../integrations/meta-graph';
import { AUDIENCE_REMOVE_JOB, AUDIENCE_SYNC_JOB, CAPI_SEND_JOB, CAPI_TEST_JOB, audienceWeekly, metaEvery5m, onFamilyAnonymized, onFamilyMerged, onOptOutAudience, onPaymentRecorded, onQualified, onTrialAttended, onTrialBooked, runAudienceRemove, runAudienceSync, runCapiSend, runCapiTest } from './capi';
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
    // المرحلة ٣: CAPI والجماهير (الربط من الإعدادات — قاعدة v2.3، للمالك بس).
    { method: 'GET', path: '/meta/capi', handler: 'capiGet', permission: 'settings.manage' },
    { method: 'POST', path: '/meta/capi', handler: 'capiSave', permission: 'settings.manage' },
    { method: 'POST', path: '/meta/capi/test', handler: 'capiTest', permission: 'settings.manage' },
    { method: 'POST', path: '/meta/capi/retry', handler: 'capiRetry', permission: 'settings.manage' },
    { method: 'POST', path: '/meta/capi/audiences/:key/sync', handler: 'audienceSync', permission: 'settings.manage' },
    { method: 'DELETE', path: '/meta/capi', handler: 'capiDisconnect', permission: 'settings.manage' },
  ],
  tables: ['ad_spend_daily','integration_credentials','meta_capi_credentials','meta_events','meta_audience_runs','meta_audience_members','meta_pending_removals'], emits: [],
  handles: {
    'family.qualified': 'onQualified', 'trial.booked': 'onTrialBooked', 'trial.attended': 'onTrialAttended', 'payment.recorded': 'onPaymentRecorded',
    'family.merged': 'onFamilyMerged', 'family.anonymized': 'onFamilyAnonymized', 'family.optOutRequested': 'onOptOutAudience', 'family.updated': 'onOptOutAudience',
  },
};
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Preserve existing local-only fake injection; production resolves stored credentials, never an injected fake.
export function createMetaModule(config?: MetaPullConfig,fake?:MetaCredentialClientFactory): ModuleImpl {
  const resolve=(ctx:Parameters<typeof storedPullConfig>[0])=>config&&ctx.env.APP_ENV==='local'?Promise.resolve(config):storedPullConfig(ctx,fake);
  return {def,api,handlers:{onQualified,onTrialBooked,onTrialAttended,onPaymentRecorded,onFamilyMerged,onFamilyAnonymized,onOptOutAudience},every5m:{metaEvery5m},daily:{audienceWeekly,async pullSpend(ctx){const status=await scheduleMetaPull(ctx,await resolve(ctx));if(status==='not configured'||status==='blocked: accounting cutover')console.info('meta daily spend: '+status);}},jobs:{[META_PULL_JOB]:async(job,ctx)=>runMetaPull(job,ctx,await resolve(ctx)),[META_CONNECTION_JOB]:(job,ctx)=>runConnectionTest(job,ctx,fake),[CAPI_SEND_JOB]:runCapiSend,[CAPI_TEST_JOB]:runCapiTest,[AUDIENCE_SYNC_JOB]:runAudienceSync,[AUDIENCE_REMOVE_JOB]:runAudienceRemove}};
}
export const module: ModuleImpl = createMetaModule();
