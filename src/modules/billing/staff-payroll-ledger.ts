// م230/F3+F6: اعتماد وعكس ودفع مرتبات العاملين — نظير payroll-ledger.ts للمدرسين بالحرف.
// كل الحراس المالية في الـDB (0131 + 0172): الاعتماد والعكس مالك فقط، والدفعة على سجل معتمد بنفس العملة وبعد تاريخ الترحيل وبحد المتبقي.
import type { Currency } from '../../contracts/types';
import { ulid } from '../../shared/ulid';
import { cairoToday } from '../../shared/time';
import type { Ctx } from './service';
import { fields,sourceId,code,date,ledgerAuth,guardActor,guardDistinctConfirmer } from './ledger-common';
import { staffPayrollRowWithLabels } from './staff-payroll';
import { requireAccountingReason } from './accounting-reasons';
import { conflict } from './validation';
import { currency,amount,correctionKey,enabledSource } from './correction-common';
import { stageJournal,isPeriodLocked } from './ledger-posting';
import { expenseCategory } from './expenses';
import { stageExpenseAccrual,expenseAccount } from './expense-ledger';
import { staffPayrollState,type StaffPayrollState } from './staff-payroll';
import { payrollVersion } from './payroll';

const staffConflict=(e:unknown)=>/billing_staff_payroll_conflict|billing_staff_payroll_immutable|billing_payroll_conflict|billing_payroll_immutable|ledger_post_conflict|ledger_line_conflict|UNIQUE constraint failed: staff_payroll/i.test(String(e));
const result=(e:StaffPayrollState)=>({payroll_id:e.payroll_id,version:e.version,journal_id:e.journal_id});
function guardState(ctx:Ctx,e:StaffPayrollState){ctx.tx.assert('SELECT 1 FROM staff_payroll_state WHERE payroll_id=?1 AND id=?2 AND version=?3 AND status=?4',[e.payroll_id,e.id,e.version,e.status], 'staff_payroll_changed');}
/** سطر نسخة اعتماد/عكس: كل الحقائق متجمدة من المسودة، والاعتماد بيحمل طابعه (confirmed_at/by = created_at/by) زي ترايجر 0131. */
function stageSettlement(ctx:Ctx,id:string,version:number,status:'confirmed'|'voided',e:StaffPayrollState,journal:string|null,category:string|null,day:string|null,reason:string|null,soleOwner:boolean){
  if(!Number.isSafeInteger(version)||version<1)return conflict('staff payroll version exhausted');
  const h=ulid(),stamp=status==='confirmed'?ctx.now.toISOString():e.confirmed_at;
  ctx.tx.run('INSERT INTO staff_payroll_history(id,payroll_id,version,status,staff_member_id,staff_member_version,department_code,department_version,counts_as_acquisition_cost,category_code,pay_type,currency,amount,period_start,period_end,source_ref,journal_id,category_version_id,posting_date,reason_code,sole_owner_exception,confirmed_at,confirmed_by,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25)',
    [h,id,version,status,e.staff_member_id,e.staff_member_version,e.department_code,e.department_version,e.counts_as_acquisition_cost,e.category_code,e.pay_type,e.currency,e.amount,e.period_start,e.period_end,e.source_ref,journal,category,day,reason,soleOwner?1:null,stamp,status==='confirmed'?ctx.tx.actor:e.confirmed_by,ctx.now.toISOString(),ctx.tx.actor],
    {entity:'staff_payroll_history',entityId:h,action:status,after:{payroll_id:id,version,status,category_code:e.category_code,pay_type:e.pay_type,currency:e.currency,amount:e.amount,period_start:e.period_start,period_end:e.period_end,reason_code:reason}});
}
/** اعتماد استحقاق مرتب عامل: مالك بس (Gate PS + ledgerAuth ownerOnly + ترايجر settle_owner)، وقيد استحقاق مرحّل في نفس الترانزاكشن. */
export async function confirmStaffPayroll(ctx:Ctx,raw:unknown){
  const actor=await ledgerAuth(ctx,true);
  const v=fields(raw,['payroll_id','expected_version']),id=sourceId(v.payroll_id),version=payrollVersion(v.expected_version),e=await staffPayrollState(ctx.db,id);
  if(e?.status==='confirmed'&&e.version===version+1)return result(e);
  if(!e||e.status!=='draft'||e.version!==version||!e.pay_type)return conflict('staff payroll draft changed');
  const document=await ctx.db.prepare('SELECT created_by FROM staff_payroll_documents WHERE id=?1').bind(id).first<{created_by:string}>();
  if(!document)return conflict('staff payroll draft changed');
  const soleOwner=await guardDistinctConfirmer(ctx,document.created_by,e.created_by,'payroll');
  await enabledSource(ctx,'staff_payroll_accrual');
  if(e.period_end>cairoToday(ctx.now))return conflict('staff payroll date is in the future');
  if(await isPeriodLocked(ctx.db,e.period_end))return conflict('staff payroll period locked','period_locked');
  const category=await expenseCategory(ctx,e.category_code);
  guardActor(ctx,actor);guardState(ctx,e);
  const j=await stageExpenseAccrual(ctx,'staff_payroll_accrual',id,'confirm',e.period_end,e.currency,e.amount,category,'salary_payable');
  stageSettlement(ctx,id,version+1,'confirmed',e,j.journal_id,category.version_id,e.period_end,null,soleOwner);
  try{await ctx.tx.commit();}catch(err){if(!staffConflict(err))throw err;const winner=await staffPayrollState(ctx.db,id);if(winner?.status==='confirmed'&&winner.version===version+1){await ledgerAuth(ctx,true);return result(winner);}return conflict('staff payroll confirmation changed');}
  return {payroll_id:id,version:version+1,journal_id:j.journal_id};
}
interface OriginalLine{id:string;account_id:string;category_version_id:string|null;currency:Currency;debit:number;credit:number}
/** عكس اعتماد مرتب عامل: مالك بس، وممنوع لو فيه أي دفعة مسجلة (زي المدرس). */
export async function voidStaffPayroll(ctx:Ctx,raw:unknown){
  const actor=await ledgerAuth(ctx,true);
  const v=fields(raw,['payroll_id','expected_version','reason_code']),id=sourceId(v.payroll_id),version=payrollVersion(v.expected_version),reason=code(v.reason_code),e=await staffPayrollState(ctx.db,id);
  if(e?.status==='voided'&&e.version===version+1&&e.reason_code===reason)return result(e);
  if(!e||e.status!=='confirmed'||e.version!==version||!e.journal_id||!e.category_version_id||!e.posting_date)return conflict('confirmed staff payroll unavailable for void');
  requireAccountingReason('payroll_void',reason);
  if(await staffPayrollPaid(ctx.db,id)!==0)return conflict('paid staff payroll cannot be voided');
  await enabledSource(ctx,'journal_reversal');
  const day=cairoToday(ctx.now);
  if(day<e.posting_date||await isPeriodLocked(ctx.db,day))return conflict('staff payroll void period locked or unavailable');
  const originals=(await ctx.db.prepare('SELECT id,account_id,category_version_id,currency,debit,credit FROM journal_lines WHERE entry_id=?1 ORDER BY id').bind(e.journal_id).all<OriginalLine>()).results;
  if(originals.length!==2)return conflict('staff payroll journal shape unavailable');
  guardActor(ctx,actor);guardState(ctx,e);
  const j=await stageJournal(ctx,{source_type:'journal_reversal',source_id:e.journal_id,posting_kind:'reverse',posting_date:day,currency:e.currency,reversal_of:e.journal_id,lines:originals.map(l=>({account_id:l.account_id,category_version_id:l.category_version_id,currency:l.currency,debit:l.credit,credit:l.debit,reverses_line_id:l.id}))});
  // صف العكس بيحمل **قيد العكس** نفسه (ترايجر billing_staff_payroll_void_header بيقارن NEW.journal_id بالقيد العكسي)،
  // مش قيد الاعتماد الأصلي — عكس مرتب المدرس بيحمل الأصلي، ومرتب العامل مختلف في 0131.
  stageSettlement(ctx,id,version+1,'voided',e,j.journal_id,e.category_version_id,day,reason,false);
  try{await ctx.tx.commit();}catch(err){if(!staffConflict(err))throw err;const winner=await staffPayrollState(ctx.db,id);if(winner?.status==='voided'&&winner.version===version+1&&winner.reason_code===reason){await ledgerAuth(ctx,true);return result(winner);}return conflict('staff payroll void changed');}
  return {payroll_id:id,version:version+1,journal_id:j.journal_id};
}
export async function staffPayrollPaid(db:D1Database,id:string){
  const r=await db.prepare('SELECT COALESCE(SUM(amount),0) AS n FROM staff_payroll_payments WHERE payroll_id=?1').bind(id).first<{n:number}>();
  return r?.n??0;
}
export interface StaffPayrollPayment{id:string;payroll_id:string;currency:Currency;amount:number;payment_date:string;journal_id:string;created_by:string;created_at:string}
const PAYMENT_KEY='SELECT * FROM staff_payroll_payments WHERE idempotency_key_hash=?1';
const paymentByKey=(db:D1Database,key:string)=>db.prepare(PAYMENT_KEY).bind(key).first<StaffPayrollPayment>();
/** تسجيل صرف على استحقاق معتمد — مالك وأدمن (زي payroll_payments). النظام مبيحوّلش فلوس. */
export async function recordStaffPayrollPayment(ctx:Ctx,raw:unknown){
  const actor=await ledgerAuth(ctx);
  const v=fields(raw,['payroll_id','currency','amount','payment_date','idempotency_key']),id=sourceId(v.payroll_id),cur=currency(v.currency),n=amount(v.amount),day=date(v.payment_date),key=await correctionKey('staff_payroll_payment',v.idempotency_key);
  const old=await paymentByKey(ctx.db,key);
  if(old){
    if(old.payroll_id!==id||old.currency!==cur||old.amount!==n||old.payment_date!==day||old.created_by!==ctx.tx.actor)return conflict('staff payroll payment replay differs');
    return {staff_payroll_payment_id:old.id,journal_id:old.journal_id};
  }
  const e=await staffPayrollState(ctx.db,id);
  if(!e||e.status!=='confirmed'||e.currency!==cur||!e.posting_date||day<e.posting_date)return conflict('confirmed staff payroll unavailable for payment');
  const paid=await staffPayrollPaid(ctx.db,id);
  if(paid>e.amount||n>e.amount-paid)return conflict('المبلغ اللي بندفعه أكبر من المتبقي على استحقاق المرتب ده. راجع المتبقي قبل الدفع.','payroll_exceeds_outstanding');
  await enabledSource(ctx,'staff_payroll_payment');
  if(await isPeriodLocked(ctx.db,day))return conflict('staff payroll payment period locked');
  const payable=await expenseAccount(ctx,'salary_payable'),cash=await expenseAccount(ctx,'cash'),pid=ulid();
  guardActor(ctx,actor);
  const j=await stageJournal(ctx,{source_type:'staff_payroll_payment',source_id:pid,posting_kind:'pay',posting_date:day,currency:cur,reversal_of:null,lines:[{account_id:payable.id,category_version_id:null,currency:cur,debit:n,credit:0,reverses_line_id:null},{account_id:cash.id,category_version_id:null,currency:cur,debit:0,credit:n,reverses_line_id:null}]});
  ctx.tx.run('INSERT INTO staff_payroll_payments(id,payroll_id,currency,amount,payment_date,journal_id,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)',[pid,id,cur,n,day,j.journal_id,key,ctx.now.toISOString(),ctx.tx.actor],{entity:'staff_payroll_payments',entityId:pid,action:'pay',after:{payroll_id:id,currency:cur,amount:n,payment_date:day,journal_id:j.journal_id}});
  try{await ctx.tx.commit();}catch(err){if(!staffConflict(err))throw err;const winner=await paymentByKey(ctx.db,key);if(winner)return {staff_payroll_payment_id:winner.id,journal_id:winner.journal_id};return conflict('staff payroll payment changed');}
  return {staff_payroll_payment_id:pid,journal_id:j.journal_id};
}
/** تفاصيل مرتب عامل للسجل: الحالة + المصروف + الدفعات + تاريخ الترحيل. قراءة بس (Gate PR). */
export async function readStaffPayrollLedger(ctx:Ctx,id:string){
  const e=await staffPayrollRowWithLabels(ctx.db,id);
  if(!e)return conflict('staff payroll unavailable');
  const payments=(await ctx.db.prepare('SELECT id,payroll_id,currency,amount,payment_date,journal_id,created_at,created_by FROM staff_payroll_payments WHERE payroll_id=?1 ORDER BY payment_date,id LIMIT 101').bind(id).all<StaffPayrollPayment>()).results;
  if(payments.length>100)return conflict('staff payroll payments require reviewed export');
  const paid=await staffPayrollPaid(ctx.db,id);
  if(paid>e.amount||(e.status!=='confirmed'&&e.status!=='voided'&&paid!==0))return conflict('staff payroll balance invalid');
  return {payroll:e,paid_amount:paid,outstanding:e.status==='confirmed'?e.amount-paid:0,payments};
}
