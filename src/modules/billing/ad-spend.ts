// Phase G1. Billing owns normalized spend; no live API access or legacy Meta writes.
import type { Currency } from '../../contracts/types';
import { ulid } from '../../shared/ulid';
import { cairoToday } from '../../shared/time';
import type { Ctx } from './service';
import { fields,sourceId,code,date,flag,ledgerAuth,guardActor,ledgerConflict } from './ledger-common';
import { invalid,conflict } from './validation';
import { currency,correctionKey } from './correction-common';
import { isPeriodLocked } from './ledger-posting';
export interface AdAccount{id:string;platform:string;platform_account_id:string;currency:Currency;version:number;sync_start_date:string|null;active:number}
interface SpendKey{account_id:string;day:string;campaign_key:string;currency:Currency}
interface Observation extends SpendKey{id:string;account_version:number;amount:number;delta:number;previous_id:string|null;observed_at:string;idempotency_key_hash:string}
import { requireAccountingReason } from './accounting-reasons';
export interface AdSpendEntry extends SpendKey{id:string;account_version:number;amount:number;kind:'base'|'adjustment';source:'api'|'manual';reason_code:string|null;observation_id:string|null;observed_at:string;idempotency_key_hash:string;created_by:string}
const ACCOUNT='SELECT * FROM ad_spend_account_state WHERE id=?1';
const LATEST='SELECT * FROM ad_spend_observations WHERE account_id=?1 AND day=?2 AND campaign_key=?3 ORDER BY observed_at DESC LIMIT 1';
const BASE="SELECT * FROM ad_spend_entries WHERE account_id=?1 AND day=?2 AND campaign_key=?3 AND kind='base'";
const LEVEL="SELECT 1 FROM ad_spend_entries WHERE account_id=?1 AND day=?2 AND (campaign_key='account')<>(?3='account') LIMIT 1";
const KEY_ARGS=(v:SpendKey)=>[v.account_id,v.day,v.campaign_key];
const account=(db:D1Database,id:string)=>db.prepare(ACCOUNT).bind(id).first<AdAccount>();
export const adSpendConflict=(e:unknown)=>ledgerConflict(e)||/billing_ad_spend_conflict|billing_ad_spend_immutable|UNIQUE constraint failed: ad_spend_/i.test(String(e));
async function commit(ctx:Ctx){try{await ctx.tx.commit();}catch(e){if(adSpendConflict(e))return conflict('ad spend changed; retry exact request');throw e;}}
function opaque(v:unknown){if(typeof v!=='string'||!/^[a-zA-Z0-9_:-]{1,128}$/.test(v))return invalid('invalid opaque advertising reference');return v;}
function minor(v:unknown,min:number){if(typeof v!=='number'||!Number.isSafeInteger(v)||v<min||Object.is(v,-0))return invalid('invalid spend minor units');return v;}
function instant(v:unknown,now:Date){if(typeof v!=='string'||!Number.isFinite(Date.parse(v))||new Date(v).toISOString()!==v||v>now.toISOString())return invalid('invalid spend observation instant');return v;}
function day(ctx:Ctx,v:unknown){const d=date(v);if(d>cairoToday(ctx.now))return invalid('spend day is in the future');return d;}
function key(ctx:Ctx,v:Record<string,unknown>):SpendKey{return {account_id:sourceId(v.account_id),day:day(ctx,v.day),campaign_key:opaque(v.campaign_key),currency:currency(v.currency)};}
function sameKey(a:SpendKey,b:SpendKey){return a.account_id===b.account_id&&a.day===b.day&&a.campaign_key===b.campaign_key&&a.currency===b.currency;}
function apiDay(a:AdAccount,d:string){return a.sync_start_date!==null&&d>=a.sync_start_date;}
async function activeAccount(ctx:Ctx,k:SpendKey){const a=await account(ctx.db,k.account_id);if(!a||a.active!==1||a.currency!==k.currency)return conflict('ad spend account unavailable');return a;}
function guardAccount(ctx:Ctx,a:AdAccount){ctx.tx.assert('SELECT 1 FROM ad_spend_account_state WHERE id=?1 AND version=?2 AND active=?3',[a.id,a.version,a.active]);}
function history(ctx:Ctx,id:string,version:number,sync:string|null,active:number){
  const h=ulid();ctx.tx.run('INSERT INTO ad_spend_account_history(id,account_id,version,sync_start_date,active,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7)',[h,id,version,sync,active,ctx.now.toISOString(),ctx.tx.actor],{entity:'ad_spend_account_history',entityId:h,action:'configure',after:{account_id:id,version,sync_start_date:sync,active}});
}
export async function createAdSpendAccount(ctx:Ctx,input:unknown){
  const actor=await ledgerAuth(ctx),v=fields(input,['platform','platform_account_id','currency','sync_start_date','active']),platform=code(v.platform),external=opaque(v.platform_account_id),cur=currency(v.currency),sync=v.sync_start_date===null?null:date(v.sync_start_date),active=flag(v.active);
  guardActor(ctx,actor);const id=ulid();ctx.tx.run('INSERT INTO ad_spend_accounts(id,platform,platform_account_id,currency,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6)',[id,platform,external,cur,ctx.now.toISOString(),ctx.tx.actor],{entity:'ad_spend_accounts',entityId:id,action:'create',after:{platform,platform_account_id:external,currency:cur}});
  history(ctx,id,1,sync,active);await commit(ctx);return {account_id:id,version:1};
}
export async function configureAdSpendAccount(ctx:Ctx,input:unknown){
  const actor=await ledgerAuth(ctx),v=fields(input,['account_id','expected_version','sync_start_date','active']),id=sourceId(v.account_id),sync=v.sync_start_date===null?null:date(v.sync_start_date),active=flag(v.active),version=minor(v.expected_version,1),a=await account(ctx.db,id);
  if(!a||a.version!==version)return conflict('ad account version changed');
  if(a.sync_start_date!==null&&a.sync_start_date!==sync)return conflict('ad account cutover is fixed');
  if(sync!==null&&await ctx.db.prepare("SELECT 1 FROM ad_spend_entries WHERE account_id=?1 AND day>=?2 AND source='manual' AND kind='base' LIMIT 1").bind(id,sync).first())return conflict('cutover overlaps manual base');
  if(a.sync_start_date===sync&&a.active===active)return {account_id:id,version};
  if(!Number.isSafeInteger(version+1))return conflict('ad account version exhausted');
  guardActor(ctx,actor);guardAccount(ctx,a);history(ctx,id,version+1,sync,active);await commit(ctx);return {account_id:id,version:version+1};
}
async function guardLevel(ctx:Ctx,k:SpendKey){
  if(await ctx.db.prepare(LEVEL).bind(...KEY_ARGS(k)).first())return conflict('account and campaign totals cannot mix');
  ctx.tx.assert('SELECT 1 WHERE NOT EXISTS('+LEVEL+')',KEY_ARGS(k));
}
function stageEntry(ctx:Ctx,a:AdAccount,k:SpendKey,id:string,n:number,kind:AdSpendEntry['kind'],source:AdSpendEntry['source'],reason:string|null,obs:string|null,observed:string,hash:string){
  ctx.tx.run('INSERT INTO ad_spend_entries(id,account_id,account_version,day,campaign_key,currency,amount,kind,source,reason_code,observation_id,observed_at,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)',[id,k.account_id,a.version,k.day,k.campaign_key,k.currency,n,kind,source,reason,obs,observed,hash,ctx.now.toISOString(),ctx.tx.actor],{entity:'ad_spend_entries',entityId:id,action:kind,after:{...k,amount:n,kind,source,reason_code:reason,observation_id:obs,observed_at:observed}});
}
interface IngestResult{account_id:string;day:string;campaign_key:string;status:'recorded'|'unchanged'|'stale'|'replayed';entry_id:string|null}
/** Trusted normalized input only. Until integrator supplies scoped service authentication, owner/admin must invoke this pilot.
 * Max four distinct keys per atomic batch. Newer same-amount observations advance freshness but never create a financial entry.
 */
export async function ingestAdSpend(ctx:Ctx,input:unknown):Promise<IngestResult[]>{
  const actor=await ledgerAuth(ctx);
  if(!Array.isArray(input)||input.length<1||input.length>4)return invalid('expected 1–4 spend observations');
  guardActor(ctx,actor);const out:IngestResult[]=[],seen=new Set<string>(),levels=new Map<string,boolean>(),hashes=new Set<string>();
  for(const raw of input){
    const v=fields(raw,['account_id','day','campaign_key','currency','amount','observed_at','idempotency_key']),k=key(ctx,v),n=minor(v.amount,0),observed=instant(v.observed_at,ctx.now),hash=await correctionKey('ad_api',v.idempotency_key),a=await activeAccount(ctx,k);
    const dayKey=JSON.stringify([k.account_id,k.day]),logical=JSON.stringify(KEY_ARGS(k)),aggregate=k.campaign_key==='account';
    if(seen.has(logical)||hashes.has(hash))return invalid('duplicate spend observation in batch');
    if(levels.has(dayKey)&&levels.get(dayKey)!==aggregate)return conflict('account and campaign totals cannot mix');
    seen.add(logical);hashes.add(hash);levels.set(dayKey,aggregate);
    if(!apiDay(a,k.day))return conflict('ad day is manual only');
    const old=await ctx.db.prepare('SELECT * FROM ad_spend_observations WHERE idempotency_key_hash=?1').bind(hash).first<Observation>();
    const response={account_id:k.account_id,day:k.day,campaign_key:k.campaign_key};
    if(old){if(!sameKey(old,k)||old.amount!==n||old.observed_at!==observed)return conflict('ad observation replay differs');
      const e=await ctx.db.prepare('SELECT id FROM ad_spend_entries WHERE observation_id=?1').bind(old.id).first<{id:string}>();
      if(!e&&(old.previous_id===null||old.delta!==0))return conflict('ad observation incomplete');
      out.push({...response,status:'replayed',entry_id:e?.id??null});continue;}
    const latest=await ctx.db.prepare(LATEST).bind(...KEY_ARGS(k)).first<Observation>();
    if(latest&&observed<latest.observed_at){out.push({...response,status:'stale',entry_id:null});continue;}
    if(latest&&observed===latest.observed_at){if(n!==latest.amount)return conflict('same observation instant differs');out.push({...response,status:'unchanged',entry_id:null});continue;}
    await guardLevel(ctx,k);guardAccount(ctx,a);
    ctx.tx.assert('SELECT 1 WHERE ('+LATEST.replace('SELECT *','SELECT id')+') IS ?4',[...KEY_ARGS(k),latest?.id??null]);
    const delta=n-(latest?.amount??0),id=ulid();
    if(!Number.isSafeInteger(delta))return conflict('spend delta exceeds safe integer');
    ctx.tx.run('INSERT INTO ad_spend_observations(id,account_id,account_version,day,campaign_key,currency,amount,delta,previous_id,observed_at,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)',[id,k.account_id,a.version,k.day,k.campaign_key,k.currency,n,delta,latest?.id??null,observed,hash,ctx.now.toISOString(),ctx.tx.actor],{entity:'ad_spend_observations',entityId:id,action:'observe',after:{...k,amount:n,delta,previous_id:latest?.id??null,observed_at:observed}});
    const entry=!latest||delta!==0?ulid():null;
    if(entry)stageEntry(ctx,a,k,entry,delta,latest?'adjustment':'base','api',latest?'platform_restatement':null,id,observed,hash);
    out.push({...response,status:entry?'recorded':'unchanged',entry_id:entry});
  }
  if(ctx.tx.pending>0)await commit(ctx);return out;
}
/** opts.requireOpenPeriod (HTTP route AD-02 only): closed spend-day period = 409, checked before staging and asserted in the batch. Direct callers keep the prior behaviour. */
export async function enterManualAdSpend(ctx:Ctx,input:unknown,opts:{requireOpenPeriod?:boolean}={}){
  const actor=await ledgerAuth(ctx),v=fields(input,['account_id','day','campaign_key','currency','amount','kind','reason_code','idempotency_key']),k=key(ctx,v),kind=v.kind,hash=await correctionKey('ad_manual',v.idempotency_key);
  if(kind!=='base'&&kind!=='adjustment')return invalid('explicit spend entry kind required');
  const n=minor(v.amount,kind==='base'?0:-Number.MAX_SAFE_INTEGER),reason=v.reason_code===null?null:code(v.reason_code),a=await activeAccount(ctx,k);
  if(kind==='adjustment'&&(n===0||reason===null))return invalid('nonzero adjustment and reason required');
  const old=await ctx.db.prepare('SELECT * FROM ad_spend_entries WHERE idempotency_key_hash=?1').bind(hash).first<AdSpendEntry>();
  if(old){if(!sameKey(old,k)||old.amount!==n||old.kind!==kind||old.source!=='manual'||old.reason_code!==reason||old.created_by!==ctx.tx.actor)return conflict('manual spend replay differs','record_changed');return {entry_id:old.id};}
  if(kind==='base'){if(reason!==null)return invalid('base spend must not have a reason');}else requireAccountingReason('ad_manual',reason);
  if(opts.requireOpenPeriod&&await isPeriodLocked(ctx.db,k.day))return conflict('ad spend period locked','period_locked');
  const base=await ctx.db.prepare(BASE).bind(...KEY_ARGS(k)).first<AdSpendEntry>();
  if(kind==='base'&&base)return conflict('manual base already recorded for this day: use an adjustment','duplicate_record');
  if(kind==='base'&&apiDay(a,k.day))return conflict('manual base not permitted','not_permitted');
  if(kind==='adjustment'&&(!base||(apiDay(a,k.day)&&base.source!=='api')))return conflict('adjustment requires existing base','invalid_state');
  await guardLevel(ctx,k);guardActor(ctx,actor);guardAccount(ctx,a);
  ctx.tx.assert('SELECT 1 WHERE ('+BASE.replace('SELECT *','SELECT id')+') IS ?4',[...KEY_ARGS(k),base?.id??null]);
  if(opts.requireOpenPeriod)ctx.tx.assert('SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM ledger_effective_period_locks WHERE period=?1)',[k.day.slice(0,7)]);
  const id=ulid();stageEntry(ctx,a,k,id,n,kind,'manual',reason,null,ctx.now.toISOString(),hash);await commit(ctx);return {entry_id:id};
}
export async function readAdSpendAccount(ctx:Ctx,input:unknown){await ledgerAuth(ctx);const a=await account(ctx.db,sourceId(input));if(!a)return conflict('ad account unavailable');return a;}
