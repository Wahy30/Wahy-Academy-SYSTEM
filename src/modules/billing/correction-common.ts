// Phase D pilot helpers. Unconfirmed accounting mapping; reviewed by ChatGPT only.
import { ulid } from '../../shared/ulid';
import { CURRENCIES,type Currency } from '../../contracts/types';
import { cairoToday } from '../../shared/time';
import { conflict,invalid,sha256,IDEMPOTENCY_KEY_TEXT } from './validation';
import { ledgerConflict } from './ledger-common';
import type { Ctx } from './service';
import { stageJournal,isPeriodLocked } from './ledger-posting';
// T-3/T-1 (QA 4 Dec 2026): كل رفض في المسار ده بيسمّي السبب والخانة، والواجهة بتعرض نص السبب العربي.
export function currency(v:unknown):Currency{if(!CURRENCIES.includes(v as Currency))return invalid('explicit currency required','field_invalid_format','currency');return v as Currency;}
export function amount(v:unknown):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<=0)return invalid('positive integer minor units required','field_invalid_format','amount');return v;}
export async function correctionKey(prefix:string,v:unknown){if(typeof v!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v))return invalid(IDEMPOTENCY_KEY_TEXT,'field_invalid_format','idempotency_key');return sha256(prefix+':'+v.toLowerCase());}
export const correctionConflict=(e:unknown)=>ledgerConflict(e)||/billing_credit_conflict|billing_credit_immutable|UNIQUE constraint failed: (credit_notes|credit_note_history|credit_ledger|payment_reversals|payment_allocation_reversals|payment_reversal_receipts|credit_applications)/i.test(String(e));
/** QA-I20: the refusal names the source that is actually off. Only credit notes keep the old "correction" wording. */
export async function enabledSource(ctx:Ctx,type:string){
  if(await ctx.db.prepare('SELECT 1 FROM financial_source_types WHERE code=?1 AND active=1').bind(type).first())return;
  switch(type){
    case 'expense':return conflict('expense ledger source disabled','invalid_state');
    case 'expense_payment':return conflict('expense_payment ledger source disabled','invalid_state');
    case 'payroll_accrual':return conflict('payroll_accrual ledger source disabled','invalid_state');
    case 'payroll_payment':return conflict('payroll_payment ledger source disabled','invalid_state');
    case 'journal_reversal':return conflict('journal_reversal ledger source disabled','invalid_state');
    case 'ad_spend':return conflict('ad_spend ledger source disabled','invalid_state');
    default:return conflict('correction ledger source disabled','invalid_state');
  }
}
export async function openDay(ctx:Ctx){
  const day=cairoToday(ctx.now);if(!await isPeriodLocked(ctx.db,day))return day;
  if(await ctx.db.prepare('SELECT 1 FROM ledger_effective_period_locks WHERE period=?1').bind(day.slice(0,7)).first())return conflict('correction accounting period locked','period_locked');
  return conflict('a later accounting period is closed; reopen that period first');
}
export type RoleLine={role:'returns'|'receivable'|'family_credit'|'cash';debit:number;credit:number;account_id?:string|null};
export async function stageCorrection(ctx:Ctx,type:string,id:string,kind:string,cur:Currency,roles:RoleLine[]){
  await enabledSource(ctx,type);const day=await openDay(ctx);
  const lines=await Promise.all(roles.filter(l=>l.debit||l.credit).map(async l=>{
    // Explicit receiving account (Codex on PR #22): a cash correction credits the account that received the payment.
    if(l.account_id!==undefined&&l.account_id!==null){
      const a=await ctx.db.prepare("SELECT id AS account_id,NULL AS category_version_id FROM ledger_accounts WHERE id=?1 AND active=1 AND is_cash_type=1 AND account_type='asset'").bind(l.account_id).first<{account_id:string;category_version_id:string|null}>();
      if(!a)return conflict('correction accounting mapping unavailable');
      return {...a,currency:cur,debit:l.debit,credit:l.credit,reverses_line_id:null};
    }
    const sql=l.role==='returns'?"SELECT a.id AS account_id,h.id AS category_version_id FROM financial_categories c JOIN financial_category_history h ON h.category_id=c.id JOIN ledger_accounts a ON a.id=h.account_id WHERE c.code=?1 AND h.active=1 AND a.active=1 AND a.account_type=c.category_type AND h.version=(SELECT MAX(x.version) FROM financial_category_history x WHERE x.category_id=c.id)":"SELECT id AS account_id,NULL AS category_version_id FROM ledger_accounts WHERE code=?1 AND active=1 AND account_type=?2";
    const a=await ctx.db.prepare(sql).bind(...(l.role==='returns'?[l.role]:[l.role,l.role==='family_credit'?'liability':'asset'])).first<{account_id:string;category_version_id:string|null}>();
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

/** 0140 (دوت 11:43 م، نقطة ٣): تعارض رقم الإشعار/الفاتورة بيظهر كخطأ فهرس فريد — والفهرس هو الضمان الصارم.
 *  المسار بيعيد المحاولة عليه (ومحتاج tx جديد بعد فشل الـ batch)، فالخدمة لازم تسيبه يطلع مش تبلعه كتعارض تصحيح. */
export const isCreditNoteNumberRace=(e:unknown)=>/UNIQUE constraint failed.*(uq_credit_notes_journal_reference|credit_notes\.journal)/i.test(String(e));
export const isInvoiceNumberRace=(e:unknown)=>/UNIQUE constraint failed.*(uq_invoices_journal_reference|invoices\.journal)/i.test(String(e));
