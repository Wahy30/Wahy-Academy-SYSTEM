// Phase F: manually entered teacher compensation; no rate or hours calculation.
import type { Currency } from '../../contracts/types';
import { ulid } from '../../shared/ulid';
import { cairoToday } from '../../shared/time';
import type { Ctx } from './service';
import { fields,sourceId,code,date,ledgerAuth,guardActor,ledgerConflict } from './ledger-common';
import { ledgerMakerAuth } from './ledger-common';
import { guardDraftApprovalLock } from './finance-approvals';
import { requireAccountingReason,historyReason } from './accounting-reasons';
import { invalid,conflict } from './validation';
import { expenseCategory } from './expenses';
import { TEACHER_EXISTS_SQL } from '../teachers/queries';
import { amount,currency,correctionKey } from './correction-common';
export interface PayrollFacts{category_code:string;currency:Currency;amount:number;period_end:string;teacher_id:string;period_start:string}
export interface PayrollState extends PayrollFacts{id:string;payroll_id:string;version:number;status:'draft'|'confirmed'|'cancelled'|'voided';journal_id:string|null;category_version_id:string|null;posting_date:string|null;reason_code:string|null;created_by:string;created_at:string}
export interface PayrollPayment{id:string;payroll_id:string;currency:Currency;amount:number;payment_date:string;journal_id:string;created_by:string;created_at:string}
const FACTS=['category_code','currency','amount','period_end','teacher_id','period_start'] as const;
export const PAYROLL_STATE='SELECT * FROM payroll_state WHERE payroll_id=?1';
export const payrollState=(db:D1Database,id:string)=>db.prepare(PAYROLL_STATE).bind(id).first<PayrollState>();
export const payrollConflict=(e:unknown)=>ledgerConflict(e)||/billing_payroll_conflict|billing_payroll_immutable|UNIQUE constraint failed: payroll/i.test(String(e));
export async function commitPayroll(ctx:Ctx){try{await ctx.tx.commit();}catch(e){if(payrollConflict(e))return conflict('payroll changed; retry exact request','record_changed');throw e;}}
export function payrollVersion(v:unknown){return amount(v);}
export function payrollDay(ctx:Ctx,v:unknown){const d=date(v);if(d>cairoToday(ctx.now))return invalid('payroll date is in the future');return d;}
export function payrollFacts(ctx:Ctx,input:unknown):PayrollFacts{
  const v=fields(input,FACTS),period_start=date(v.period_start),period_end=payrollDay(ctx,v.period_end);
  if(period_start>period_end)return invalid('invalid payroll period');
  return {category_code:code(v.category_code),currency:currency(v.currency),amount:amount(v.amount),period_start,period_end,teacher_id:sourceId(v.teacher_id)};
}
export async function guardPayrollTeacher(ctx:Ctx,id:string){
  if(!await ctx.db.prepare(TEACHER_EXISTS_SQL).bind(id).first())return conflict('payroll teacher unavailable');
  ctx.tx.assert(TEACHER_EXISTS_SQL,[id]);
}
export function guardPayroll(ctx:Ctx,e:PayrollState){ctx.tx.assert('SELECT 1 FROM payroll_state WHERE payroll_id=?1 AND id=?2 AND version=?3 AND status=?4',[e.payroll_id,e.id,e.version,e.status]);}
export function stagePayrollHistory(ctx:Ctx,id:string,version:number,status:PayrollState['status'],f:PayrollFacts,journal:string|null=null,category:string|null=null,day:string|null=null,reason:string|null=null,soleOwner=false){
  if(!Number.isSafeInteger(version)||version<1)return conflict('payroll version exhausted');
  const h=ulid();ctx.tx.run('INSERT INTO payroll_history(id,payroll_id,version,status,category_code,currency,amount,period_end,teacher_id,period_start,journal_id,category_version_id,posting_date,reason_code,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)',[h,id,version,status,f.category_code,f.currency,f.amount,f.period_end,f.teacher_id,f.period_start,journal,category,day,reason,ctx.now.toISOString(),ctx.tx.actor],{entity:'payroll_history',entityId:h,action:status,after:{payroll_id:id,version,status,category_code:f.category_code,currency:f.currency,amount:f.amount,period_start:f.period_start,period_end:f.period_end,journal_id:journal,category_version_id:category,posting_date:day,reason_code:reason,...(soleOwner?{confirmation_exception:'sole owner exception'}:{})}});
}
const firstByKey=(db:D1Database,key:string)=>db.prepare('SELECT h.* FROM payroll_documents e JOIN payroll_history h ON h.payroll_id=e.id AND h.version=1 WHERE e.idempotency_key_hash=?1').bind(key).first<PayrollState>();
function sameFacts(a:PayrollFacts,b:PayrollFacts){return FACTS.every(k=>a[k]===b[k]);}
function replayCreate(e:PayrollState,f:PayrollFacts,actor:string){if(!sameFacts(e,f)||e.created_by!==actor)return conflict('payroll replay differs','record_changed');return {payroll_id:e.payroll_id,version:1};}
export async function createPayroll(ctx:Ctx,input:unknown){
  const actor=await ledgerMakerAuth(ctx),v=fields(input,['payroll','idempotency_key']),f=payrollFacts(ctx,v.payroll),key=await correctionKey('payroll',v.idempotency_key),old=await firstByKey(ctx.db,key);
  if(old)return replayCreate(old,f,ctx.tx.actor);
  await guardPayrollTeacher(ctx,f.teacher_id);await expenseCategory(ctx,f.category_code);guardActor(ctx,actor);
  const id=ulid();ctx.tx.run('INSERT INTO payroll_documents(id,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,?3,?4)',[id,key,ctx.now.toISOString(),ctx.tx.actor],{entity:'payroll_documents',entityId:id,action:'create',after:{category_code:f.category_code,currency:f.currency,amount:f.amount}});
  stagePayrollHistory(ctx,id,1,'draft',f);
  try{await ctx.tx.commit();}catch(e){if(!payrollConflict(e))throw e;const winner=await firstByKey(ctx.db,key);if(winner){await ledgerAuth(ctx);return replayCreate(winner,f,ctx.tx.actor);}return conflict('payroll changed','record_changed');}
  return {payroll_id:id,version:1};
}
export async function revisePayroll(ctx:Ctx,input:unknown){
  const actor=await ledgerMakerAuth(ctx),v=fields(input,['payroll_id','expected_version','payroll']),id=sourceId(v.payroll_id),version=payrollVersion(v.expected_version),f=payrollFacts(ctx,v.payroll),e=await payrollState(ctx.db,id);
  if(!e||e.status!=='draft'||e.version!==version)return conflict('payroll draft changed','record_changed');
  await guardDraftApprovalLock(ctx,'payroll',id,version);
  await guardPayrollTeacher(ctx,f.teacher_id);await expenseCategory(ctx,f.category_code);if(sameFacts(e,f))return {payroll_id:id,version};
  guardActor(ctx,actor);guardPayroll(ctx,e);stagePayrollHistory(ctx,id,version+1,'draft',f);await commitPayroll(ctx);return {payroll_id:id,version:version+1};
}
export async function cancelPayroll(ctx:Ctx,input:unknown){
  const actor=await ledgerMakerAuth(ctx),v=fields(input,['payroll_id','expected_version','reason_code']),id=sourceId(v.payroll_id),version=payrollVersion(v.expected_version),why=code(v.reason_code),e=await payrollState(ctx.db,id);
  if(e?.status==='cancelled'&&e.version===version+1&&e.reason_code===why)return {payroll_id:id,version:e.version};
  if(!e||e.status!=='draft'||e.version!==version)return conflict('payroll draft changed','record_changed');
  requireAccountingReason('payroll_cancel',why);
  guardActor(ctx,actor);guardPayroll(ctx,e);stagePayrollHistory(ctx,id,version+1,'cancelled',e,null,null,null,why);await commitPayroll(ctx);return {payroll_id:id,version:version+1};
}
export async function payrollPaid(db:D1Database,id:string){
  const p=await db.prepare('SELECT COALESCE(SUM(amount),0) AS amount FROM payroll_payments WHERE payroll_id=?1').bind(id).first<{amount:number}>();
  const n=p?.amount??0;if(!Number.isSafeInteger(n)||n<0)return conflict('invalid payroll payment total');return n;
}
export function guardPayrollPaid(ctx:Ctx,id:string,n:number){ctx.tx.assert('SELECT 1 WHERE (SELECT COALESCE(SUM(amount),0) FROM payroll_payments WHERE payroll_id=?1)=?2',[id,n]);}
export function payrollPaymentInput(ctx:Ctx,input:unknown){
  const v=fields(input,['payroll_id','currency','amount','payment_date','idempotency_key']);
  return {payroll_id:sourceId(v.payroll_id),currency:currency(v.currency),amount:amount(v.amount),payment_date:payrollDay(ctx,v.payment_date),idempotency_key:v.idempotency_key};
}
export function visiblePayrollState(e:PayrollState):PayrollState{return {...e,reason_code:historyReason('payroll',e.status,e.reason_code)};}
export async function readPayrollDraft(ctx:Ctx,input:unknown){
  await ledgerMakerAuth(ctx);const e=await payrollState(ctx.db,sourceId(input));if(!e)return conflict('payroll unavailable','invalid_state');return visiblePayrollState(e);
}
