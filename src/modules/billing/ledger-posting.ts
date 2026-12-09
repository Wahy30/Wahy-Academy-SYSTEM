// Phase A only: no automatic posting, no legacy service changes, no public route.
import type { HandlerTx } from '../../contracts/module';
import { CURRENCIES,type Currency } from '../../contracts/types';
import { ulid } from '../../shared/ulid';
import { invalid,conflict } from './validation';
import type { Ctx } from './service';
import { fields,code,ref,sourceId,date,ledgerAuth,guardActor,ledgerConflict } from './ledger-common';

export const MAX_JOURNAL_LINES=20;
interface Line{account_id:string;category_version_id:string|null;currency:Currency;debit:number;credit:number;reverses_line_id:string|null}
interface Posting{source_type:string;source_id:string;posting_kind:string;posting_date:string;currency:Currency;reversal_of:string|null;lines:Line[]}
interface Entry{id:string;source_type:string;source_id:string;posting_kind:string;posting_date:string;currency:Currency;reversal_of:string|null;status:string}
interface LineRow extends Line{id:string}
export interface LedgerStageCtx{db:D1Database;tx:HandlerTx;now:Date}
function currency(v:unknown):Currency{if(!CURRENCIES.includes(v as Currency))return invalid('explicit supported currency required');return v as Currency;}
function minor(v:unknown):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<0||Object.is(v,-0))return invalid('nonnegative integer minor units required');return v;}
const nullable=(v:unknown,parse:(v:unknown)=>string)=>v===null?null:parse(v);
const canonical=(lines:readonly Line[])=>lines.map(l=>({account_id:l.account_id,category_version_id:l.category_version_id,currency:l.currency,debit:l.debit,credit:l.credit,reverses_line_id:l.reverses_line_id})).sort((a,b)=>{const x=JSON.stringify(a),y=JSON.stringify(b);return x<y?-1:x>y?1:0;});
function normalize(input:unknown):Posting{
  const v=fields(input,['source_type','source_id','posting_kind','posting_date','currency','reversal_of','lines']),cur=currency(v.currency),reversal=nullable(v.reversal_of,sourceId);
  if(!Array.isArray(v.lines)||v.lines.length<2||v.lines.length>MAX_JOURNAL_LINES)return invalid('expected 2–20 journal lines','field_invalid_format','lines');
  let debit=0,credit=0;
  const lines=Array.from(v.lines,(raw:unknown):Line=>{
    const l=fields(raw,['account_id','category_version_id','currency','debit','credit','reverses_line_id']),d=minor(l.debit),c=minor(l.credit),lc=currency(l.currency),r=nullable(l.reverses_line_id,sourceId);
    if(lc!==cur||(d>0)===(c>0)||(reversal===null)!==(r===null))return invalid('invalid journal line','field_invalid_format','lines');
    debit+=d;credit+=c;if(!Number.isSafeInteger(debit)||!Number.isSafeInteger(credit))return invalid('journal total exceeds safe integer');
    return {account_id:ref(l.account_id),category_version_id:nullable(l.category_version_id,ref),currency:lc,debit:d,credit:c,reverses_line_id:r};
  });
  if(debit!==credit||debit<=0)return invalid('unbalanced journal','field_invalid_format','lines');
  return {source_type:code(v.source_type),source_id:sourceId(v.source_id),posting_kind:code(v.posting_kind),posting_date:date(v.posting_date),currency:cur,reversal_of:reversal,lines:canonical(lines)};
}
const find=(db:D1Database,v:Posting)=>db.prepare('SELECT id,source_type,source_id,posting_kind,posting_date,currency,reversal_of,status FROM journal_entries WHERE source_type=?1 AND source_id=?2 AND posting_kind=?3').bind(v.source_type,v.source_id,v.posting_kind).first<Entry>();
const linesFor=async(db:D1Database,id:string)=>(await db.prepare('SELECT id,account_id,category_version_id,currency,debit,credit,reverses_line_id FROM journal_lines WHERE entry_id=?1 ORDER BY id').bind(id).all<LineRow>()).results;
async function replay(db:D1Database,v:Posting,old:Entry){
  if(old.status!=='posted'||old.currency!==v.currency||old.posting_date!==v.posting_date||old.reversal_of!==v.reversal_of||JSON.stringify(canonical(await linesFor(db,old.id)))!==JSON.stringify(v.lines))return conflict('journal source conflicts with existing posting');
  return {journal_id:old.id};
}
async function stage(ctx:LedgerStageCtx,v:Posting){
  const old=await find(ctx.db,v);if(old)return replay(ctx.db,v,old);
  const month=v.posting_date.slice(0,7);
  if(!await ctx.db.prepare(NO_LATER_LOCK_SQL).bind(month).first())return conflict('this or a later accounting period is closed; reopen that period first','period_locked');
  ctx.tx.assert(NO_LATER_LOCK_SQL,[month], 'period_changed');
  const id=ulid(),at=ctx.now.toISOString(),actor=ctx.tx.actor;
  ctx.tx.run("INSERT INTO journal_entries(id,source_type,source_id,posting_kind,posting_date,currency,reversal_of,status,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,'draft',?8,?9,?8)",[id,v.source_type,v.source_id,v.posting_kind,v.posting_date,v.currency,v.reversal_of,at,actor],{entity:'journal_entries',entityId:id,action:'create',after:{source_type:v.source_type,source_id:v.source_id,posting_kind:v.posting_kind,posting_date:v.posting_date,currency:v.currency,reversal_of:v.reversal_of,status:'draft'}});
  for(const l of v.lines){
    const lineId=ulid();
    ctx.tx.run('INSERT INTO journal_lines(id,entry_id,currency,account_id,category_version_id,debit,credit,reverses_line_id,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)',[lineId,id,l.currency,l.account_id,l.category_version_id,l.debit,l.credit,l.reverses_line_id,at,actor],{entity:'journal_lines',entityId:lineId,action:'create',after:{entry_id:id,...l}});
  }
  ctx.tx.run("UPDATE journal_entries SET status='posted',posted_at=?2,updated_at=?2 WHERE id=?1 AND status='draft'",[id,at],{entity:'journal_entries',entityId:id,action:'post',before:{status:'draft'},after:{status:'posted',posted_at:at}});
  return {journal_id:id};
}
/** Trusted billing adapter primitive: caller owns the Tx and commit, validates source existence/facts.
 * One source posting per batch per key; never expose arbitrary posting input as HTTP.
 * Same-transaction source creation and journal posting supported; dispatcher commits its own handler Tx.
 */
export async function stageJournal(ctx:LedgerStageCtx,input:unknown){return stage(ctx,normalize(input));}
/** Internal service-only pilot primitive; NEVER expose as an HTTP route. Generic posting bypasses stagePaymentLedger and source lifecycle/evidence checks. Use the specific domain service or authorized backfill. */
export async function postJournal(ctx:Ctx,input:unknown){
  const actor=await ledgerAuth(ctx),v=normalize(input),old=await find(ctx.db,v);if(old)return replay(ctx.db,v,old);
  guardActor(ctx,actor);const result=await stage(ctx,v);
  try{await ctx.tx.commit();}catch(e){
    if(!ledgerConflict(e))throw e;
    const winner=await find(ctx.db,v);
    if(winner){await ledgerAuth(ctx);return replay(ctx.db,v,winner);}
    return conflict('journal posting conflicts with existing records','record_changed');
  }
  return result;
}
/** Exact full reversal only; historical category/account versions are deliberately preserved.
 * Internal service only: NEVER expose as a route or use for operational payment reversal. Bypasses domain settlement, deferral evidence and correction rules. Use reversePayment for payments. Reversal source is the original journal ID; one reversal per original.
 */
export async function reverseJournal(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx);const v=fields(input,['journal_id','posting_date']),id=sourceId(v.journal_id),day=date(v.posting_date);
  const original=await ctx.db.prepare('SELECT id,currency,status,reversal_of FROM journal_entries WHERE id=?1').bind(id).first<{id:string;currency:Currency;status:string;reversal_of:string|null}>();
  if(!original||original.status!=='posted'||original.reversal_of!==null)return conflict('original journal unavailable','invalid_state');
  const lines=(await linesFor(ctx.db,id)).map(l=>({account_id:l.account_id,category_version_id:l.category_version_id,currency:l.currency,debit:l.credit,credit:l.debit,reverses_line_id:l.id}));
  return postJournal(ctx,{source_type:'journal_reversal',source_id:id,posting_kind:'reverse',posting_date:day,currency:original.currency,reversal_of:id,lines});
}
/** Read-only effective lock state, including versioned Phase B close/reopen actions.
 * Ahmed, 29 Nov 2026 (closed months stay untouched): a day can take postings only when its month AND every later month are open.
 * A reopened month with a closed month after it stays locked for posting, so closed months' cumulative balances never move.
 */
export async function isPeriodLocked(db:D1Database,day:unknown):Promise<boolean>{
  return !!await db.prepare('SELECT 1 FROM ledger_effective_period_locks WHERE period>=?1 LIMIT 1').bind(date(day).slice(0,7)).first();
}
export const NO_LATER_LOCK_SQL='SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM ledger_effective_period_locks WHERE period>=?1)';
