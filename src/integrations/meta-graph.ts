import { productionOutboundOnly } from './outbound-guard';
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Read-only dormant Graph transport. No real-service test: pending deployment.
// Explicit version/action semantics, no inferred leads, no FX, no token in URL or errors.
import type { Env } from '../worker/env';
import type { MetaDailySpend, MetaInsightsClient } from './meta-insights';
import { addDays, canonicalZone, isIanaZone, isIsoDate, localDate } from '../shared/time';
import { sha256Hex } from '../shared/crypto';
import { META_SPEND_MAX_DAYS, validMetaSpendPeriod } from '../contracts/meta-connection';
import { readJsonObject } from '../shared/body';
export type MetaCredential={account_id:string;access_token:string};
export interface MetaConnectionClient extends MetaInsightsClient {
  testConnection(date: string): Promise<void>;
  fetchSpendPeriod?(from: string, to: string): Promise<{date: string; spend: number}[]>;
}
export type MetaCredentialClientFactory=(credential:MetaCredential)=>MetaConnectionClient;
export function validMetaCredential(v:unknown):v is MetaCredential{
  if(!v||typeof v!=='object'||Array.isArray(v))return false;
  const r=v as Record<string,unknown>;
  return Object.keys(r).length===2&&typeof r.account_id==='string'&&/^[0-9]{1,32}$/.test(r.account_id)&&typeof r.access_token==='string'&&r.access_token.length>=8&&r.access_token.length<=4096&&/^[A-Za-z0-9._~+/-]+={0,}$/.test(r.access_token);
}
type Mapping={version:string;conversation:string;lead:string;windows:string[];reportTime:string};
function mapping(env:Env):Mapping|null{
  const version=env.META_GRAPH_VERSION,conversation=env.META_CONVERSATION_ACTION,lead=env.META_LEAD_ACTION,reportTime=env.META_ACTION_REPORT_TIME,windows=env.META_ACTION_ATTRIBUTION_WINDOWS?.split(',');
  const action=(s:unknown):s is string=>typeof s==='string'&&/^[A-Za-z0-9_.]{1,100}$/.test(s);
  if(!version||!/^v[1-9][0-9]{0,2}\.0$/.test(version)||!action(conversation)||!action(lead)||lead===conversation||!reportTime||!['impression','conversion','mixed'].includes(reportTime)||!windows?.length||windows.length>4||new Set(windows).size!==windows.length||windows.some(w=>!['1d_click','7d_click','28d_click','1d_view','7d_view','28d_view','1d_ev'].includes(w)))return null;
  return {version,conversation,lead,windows,reportTime};
}
export const metaLiveReadReady=(env:Env)=>env.META_LIVE_READ_ENABLED==='true'&&mapping(env)!==null&&productionOutboundOnly(env); // Meta إنتاج-بس: staging مقفول حتى مع السويتش (Dot 14)
export const metaLivePullReady=(env:Env)=>metaLiveReadReady(env)&&env.META_LIVE_PULL_ENABLED==='true';
// Nonsecret deployment semantics only; a changed mapping requires a new test.
export const metaMappingFingerprint=(env:Env)=>sha256Hex(JSON.stringify([env.APP_ENV,env.APP_ENV==='local'?'fake-v1':mapping(env)]));
const bad=():never=>{throw Error('meta connection unavailable');};
function object(v:unknown):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v))return bad();return v as Record<string,unknown>;}
function safe(n:bigint):number{if(n<0n||n>BigInt(Number.MAX_SAFE_INTEGER))return bad();return Number(n);}
function count(v:unknown):number{if(typeof v!=='string'||!/^(0|[1-9][0-9]{0,15})$/.test(v))return bad();return safe(BigInt(v));}
function minor(v:unknown):number{
  if(typeof v!=='string'||!/^(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?$/.test(v))return bad();
  const [whole,fraction='']=v.split('.');return safe(BigInt(whole!)*100n+BigInt(fraction.padEnd(2,'0')));
}
function actionCount(v:unknown,key:string):number{
  // Meta omits `actions`, or an action type, when its count is zero; that is a real zero. Malformed or duplicate rows still fail closed.
  if(v===undefined)return 0;
  if(!Array.isArray(v))return bad();const rows=v.map(object).filter(r=>r.action_type===key);
  if(rows.length===0)return 0;
  if(rows.length!==1)return bad();return count(rows[0]!.value);
}
type GraphStage = 'account' | 'insights';
type GraphFailure =
  | 'credentials_changed' | 'timeout' | 'network' | 'http' | 'redirect' | 'invalid_response'
  | 'provider_error' | 'account_mismatch' | 'currency_mismatch' | 'invalid_timezone';

export class MetaGraphError extends Error {
  constructor(stage: GraphStage, reason: GraphFailure, status?: number, provider?: unknown) {
    const details = provider && typeof provider === 'object' ? provider as Record<string, unknown> : {};
    const code = Number.isSafeInteger(details.code) ? ` code=${details.code}` : '';
    const subcode = Number.isSafeInteger(details.error_subcode) ? ` subcode=${details.error_subcode}` : '';
    super(`meta graph ${stage}: ${reason}${status === undefined ? '' : ` http=${status}`}${code}${subcode}`);
  }
}
async function readBounded(response:Response):Promise<unknown>{
  if(!response.body)return bad();
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:false});let length=0,body='';
  try{for(;;){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>64*1024){void reader.cancel().catch(()=>{});return bad();}body+=decoder.decode(value,{stream:true});}return await readJsonObject(new Request('https://wahy.invalid/local-response',{method:'POST',headers:{'content-type':'application/json'},body:body+decoder.decode()}));}finally{reader.releaseLock();}
}
export function graphMetaClient(env:Env,credential:MetaCredential,stillCurrent?:()=>Promise<boolean>):MetaConnectionClient{
  const m=mapping(env);if(!metaLiveReadReady(env)||!m||!validMetaCredential(credential))return bad();
  const get = async (stage: GraphStage, params: Record<string, string>) => {
    if (stillCurrent && !await stillCurrent()) throw new MetaGraphError(stage, 'credentials_changed');
    const suffix = stage === 'insights' ? '/insights' : '';
    const url = new URL('https://graph.facebook.com/' + m.version + '/act_' + credential.account_id + suffix);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    let status: number | undefined;
    try {
      const response = await fetch(url.toString(), {
        method: 'GET', redirect: 'manual', signal: controller.signal,
        headers: {Authorization: 'Bearer ' + credential.access_token, Accept: 'application/json'},
      });
      status = response.status;
      if (status >= 300 && status < 400) {
        await response.body?.cancel().catch(() => {});
        throw new MetaGraphError(stage, 'redirect', status);
      }
      let payload: Record<string, unknown>;
      try {
        payload = object(await readBounded(response));
      } catch {
        const reason = controller.signal.aborted ? 'timeout' : response.ok ? 'invalid_response' : 'http';
        throw new MetaGraphError(stage, reason, status);
      }
      if ('error' in payload) throw new MetaGraphError(stage, 'provider_error', status, payload.error);
      if (!response.ok) throw new MetaGraphError(stage, 'http', status);
      return payload;
    } catch (error) {
      if (error instanceof MetaGraphError) throw error;
      throw new MetaGraphError(stage, controller.signal.aborted ? 'timeout' : 'network', status);
    } finally {
      clearTimeout(timer);
    }
  };
  const loadAccountZone = async (): Promise<string> => {
    const account = await get('account', {fields: 'account_id,currency,timezone_name'});
    if (account.account_id !== credential.account_id) throw new MetaGraphError('account', 'account_mismatch');
    if (account.currency !== 'USD') throw new MetaGraphError('account', 'currency_mismatch');
    if (!isIanaZone(account.timezone_name)) throw new MetaGraphError('account', 'invalid_timezone');
    return canonicalZone(account.timezone_name);
  };
  let accountZone: Promise<string> | undefined;
  const getAccountZone = () => accountZone ??= loadAccountZone();
  const daily=async(date:string):Promise<MetaDailySpend|null>=>{
    if(!isIsoDate(date))return bad();
    const r=await get('insights',{level:'account',fields:'account_id,account_currency,date_start,date_stop,spend,impressions,actions',time_range:JSON.stringify({since:date,until:date}),time_increment:'1',limit:'2',action_attribution_windows:JSON.stringify(m.windows),action_report_time:m.reportTime});
    try {
      if(!Array.isArray(r.data)||r.data.length>1||(r.paging!==undefined&&object(r.paging).next))return bad();
      if(!r.data.length)return null;
      const d=object(r.data[0]);if(d.account_id!==credential.account_id||d.account_currency!=='USD'||d.date_start!==date||d.date_stop!==date)return bad();
      return {amount_minor:minor(d.spend),currency:'USD',impressions:count(d.impressions),conversations:actionCount(d.actions,m.conversation),leads:actionCount(d.actions,m.lead)};
    } catch {
      throw new MetaGraphError('insights', 'invalid_response');
    }
  };
  return {
    async fetchSpendPeriod(from, to) {
      if (!validMetaSpendPeriod(from, to)) return bad();
      await getAccountZone();
      const r = await get('insights', {
        level: 'account',
        fields: 'account_id,account_currency,date_start,date_stop,spend',
        time_range: JSON.stringify({since: from, until: to}),
        time_increment: '1',
        limit: String(META_SPEND_MAX_DAYS + 1),
      });
      try {
        if (!Array.isArray(r.data) || r.data.length > META_SPEND_MAX_DAYS ||
            (r.paging !== undefined && object(r.paging).next)) return bad();
        const dates = new Set<string>();
        return r.data.map(row => {
          const data = object(row);
          const date = data.date_start;
          if (!isIsoDate(date) || date < from || date > to || dates.has(date) ||
              data.date_stop !== date || data.account_id !== credential.account_id ||
              data.account_currency !== 'USD') return bad();
          dates.add(date);
          return {date, spend: minor(data.spend)};
        });
      } catch {
        throw new MetaGraphError('insights', 'invalid_response');
      }
    },
    async fetchDailySpend(account, date) {
      if (account !== 'usd') return bad();
      try {
        await getAccountZone();
        return await daily(date);
      } catch {
        return bad();
      }
    },
    async latestCompletedDay(now) {
      return addDays(localDate(now, await getAccountZone()), -1);
    },
    async testConnection(date) {
      await getAccountZone();
      await daily(date);
    },
  };
}
