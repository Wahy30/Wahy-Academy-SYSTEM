// Phase D pilot helpers. Unconfirmed accounting mapping; reviewed by ChatGPT only.
import { ulid } from '../../shared/ulid';
import { CURRENCIES,type Currency } from '../../contracts/types';
import { cairoToday } from '../../shared/time';
import { conflict,invalid,sha256 } from './validation';
import { ledgerConflict } from './ledger-common';
import type { Ctx } from './service';
import { stageJournal,isPeriodLocked } from './ledger-posting';
export function currency(v:unknown):Currency{if(!CURRENCIES.includes(v as Currency))return invalid('explicit currency required');return v as Currency;}
export function amount(v:unknown):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<=0)return invalid('positive integer minor units required');return v;}
export async function correctionKey(prefix:string,v:unknown){if(typeof v!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v))return invalid('UUID v4 required');return sha256(prefix+':'+v.toLowerCase());}
export const correctionConflict=(e:unknown)=>ledgerConflict(e)||/billing_credit_conflict|billing_credit_immutable|UNIQUE constraint failed: (credit_notes|credit_note_history|credit_ledger|payment_reversals|payment_allocation_reversals|payment_reversal_receipts|credit_applications)/i.test(String(e));
export async function enabledSource(ctx:Ctx,type:string){if(!await ctx.db.prepare('SELECT 1 FROM financial_source_types WHERE code=?1 AND active=1').bind(type).first())return conflict('correction ledger source disabled');}
export async function openDay(ctx:Ctx){const day=cairoToday(ctx.now);if(await isPeriodLocked(ctx.db,day))return conflict('correction accounting period locked');return day;}
/** Canonical correction role → account mapping (same SQL stageCorrection posts with). Read only; null = mapping unavailable. */
export function correctionMapping(role:RoleLine['role']){
  const sql=role==='returns'?"SELECT a.id AS account_id,h.id AS category_version_id FROM financial_categories c JOIN financial_category_history h ON h.category_id=c.id JOIN ledger_accounts a ON a.id=h.account_id WHERE c.code=?1 AND h.active=1 AND a.active=1 AND a.account_type=c.category_type AND h.version=(SELECT MAX(x.version) FROM financial_category_history x WHERE x.category_id=c.id)":"SELECT id AS account_id,NULL AS category_version_id FROM ledger_accounts WHERE code=?1 AND active=1 AND account_type=?2";
  return {sql,args:role==='returns'?[role]:[role,role==='family_credit'?'liability':'asset']};
}
export async function correctionAccount(db:D1Database,role:RoleLine['role']){const m=correctionMapping(role);return db.prepare(m.sql).bind(...m.args).first<{account_id:string;category_version_id:string|null}>();}
export type RoleLine={role:'returns'|'receivable'|'family_credit'|'cash';debit:number;credit:number};
export async function stageCorrection(ctx:Ctx,type:string,id:string,kind:string,cur:Currency,roles:RoleLine[]){
  await enabledSource(ctx,type);const day=await openDay(ctx);
  const lines=await Promise.all(roles.filter(l=>l.debit||l.credit).map(async l=>{
    const a=await correctionAccount(ctx.db,l.role);
    if(!a)return conflict('correction accounting mapping unavailable');return {...a,currency:cur,debit:l.debit,credit:l.credit,reverses_line_id:null};
  }));
  return stageJournal(ctx,{source_type:type,source_id:id,posting_kind:kind,posting_date:day,currency:cur,reversal_of:null,lines});
}

export interface CreditLot{id:string;source_type:string;source_id:string;family_id:string;currency:Currency;original_amount:number;balance:number}
export const creditLot=(db:D1Database,id:string)=>db.prepare('SELECT * FROM credit_balance_lots WHERE id=?1').bind(id).first<CreditLot>();
export function stageCreditEntry(ctx:Ctx,type:'credit_note'|'payment_reversal'|'credit_application'|'refund',id:string,origin:string|null,cur:Currency,value:number){
  const lot=ulid();ctx.tx.run('INSERT INTO credit_ledger(id,source_type,source_id,origin_id,currency,amount,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)',[lot,type,id,origin,cur,value,ctx.now.toISOString(),ctx.tx.actor],{entity:'credit_ledger',entityId:lot,action:'create',after:{source_type:type,source_id:id,origin_id:origin,currency:cur,amount:value}});
  return lot;
}
