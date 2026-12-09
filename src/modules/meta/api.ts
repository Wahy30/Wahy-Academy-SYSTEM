import { ApiError } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import type { RouteHandler } from '../../contracts/module';
import * as s from './service';
import { csvRows, normalize, readBody } from './validation';
import { readJson, readJsonObject } from '../../shared/body';
import { connectionStatus, saveConnection, queueConnectionTest, disconnectConnection, syncStatus as loadSyncStatus, spendSnapshot, spendPeriod } from './connection';
type C=Parameters<RouteHandler>[0];
const ctx=(c:C):s.Ctx=>{
  if(!c.var.auth) throw new ApiError('unauthorized', REASON_TEXT.sign_in_again, 'sign_in_again');
  return {db:c.env.DB,tx:c.var.tx,auth:c.var.auth,now:new Date()};
};
export const list:RouteHandler=async c=>c.json(await s.list(ctx(c),c.req.queries()));
export const manual:RouteHandler=async c=>{
  const x=ctx(c); s.requireScope(x.auth,'adSpend.manage');
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const data=await readJson(c.req.raw,'meta');
  return c.json(await s.ingest(x,[normalize(data,1)]));
};
export const importCsv:RouteHandler=async c=>{
  const x=ctx(c); s.requireScope(x.auth,'adSpend.manage');
  return c.json(await s.ingest(x,csvRows(await readBody(c.req.raw,'text/csv'))));
};
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fixed errors only; never pass transport, DB, validation inputs or crypto exceptions to app logging.
const secure=(run:RouteHandler, allowed: readonly string[] = []):RouteHandler=>async c=>{
  try {
    if (Object.entries(c.req.queries()).some(([key, values]) => !allowed.includes(key) || values?.length !== 1)) {
      throw new ApiError('validation', REASON_TEXT.client_out_of_date, 'client_out_of_date');
    }
    return await run(c);
  } catch(e) {
    if (e instanceof ApiError) throw new ApiError(e.code,'meta connection unavailable','unexpected');
    throw new ApiError('internal',REASON_TEXT.meta_connection_unavailable, 'meta_connection_unavailable');
  }
};
const empty=async(c:C)=>{if(c.req.raw.body&&Object.keys(await readJsonObject(c.req.raw)).length)throw new ApiError('validation',REASON_TEXT.client_out_of_date, 'client_out_of_date');};
export const connectionGet=secure(async c=>c.json(await connectionStatus(ctx(c),c.env)));
export const connectionSave=secure(async c=>c.json(await saveConnection(ctx(c),c.env,await readJsonObject(c.req.raw,'meta'))));
export const connectionTest=secure(async c=>{await empty(c);return c.json(await queueConnectionTest(ctx(c),c.env),202);});
export const connectionDisconnect=secure(async c=>{await empty(c);return c.json(await disconnectConnection(ctx(c)));});

export const syncStatus=secure(async c=>{
  c.header('Cache-Control', 'no-store');
  return c.json(await loadSyncStatus(ctx(c),c.env));
});
export const snapshot=secure(async c=>{
  await empty(c);
  c.header('Cache-Control', 'no-store');
  return c.json(await spendSnapshot(ctx(c),c.env));
});

export const period=secure(async c=>{
  c.header('Cache-Control', 'no-store');
  return c.json(await spendPeriod(ctx(c), c.env, c.req.query('from') ?? '', c.req.query('to') ?? ''));
}, ['from', 'to']);

// ===== المرحلة ٣: CAPI والجماهير =====
import { capiStatus, saveCapi, queueCapiTest, retryFailed, queueAudienceSync, disconnectCapi } from './capi';
const capiSecure=(run:RouteHandler):RouteHandler=>async c=>{c.header('Cache-Control','no-store');return run(c);};
export const capiGet=capiSecure(async c=>c.json(await capiStatus(ctx(c),c.env)));
export const capiSave=capiSecure(async c=>c.json(await saveCapi(ctx(c),c.env,await readJsonObject(c.req.raw,'meta'))));
export const capiTest=capiSecure(async c=>{await empty(c);return c.json(await queueCapiTest(ctx(c),c.env),202);});
export const capiRetry=capiSecure(async c=>{await empty(c);return c.json(await retryFailed(ctx(c),c.env),202);});
export const audienceSync=capiSecure(async c=>{await empty(c);return c.json(await queueAudienceSync(ctx(c),c.env,c.req.param('key')),202);});
export const capiDisconnect=capiSecure(async c=>{await empty(c);return c.json(await disconnectCapi(ctx(c),c.env));});
