import { categoryLabel } from './account-labels';
// Phase F2. Atomic manual payroll recognition, settlement and historical void.
import type { Currency } from '../../contracts/types';
import { ulid } from '../../shared/ulid';
import { cairoToday } from '../../shared/time';
import type { Ctx } from './service';
import { fields,sourceId,code,date,ledgerAuth,guardActor,guardDistinctConfirmer } from './ledger-common';
import { approveWithinLimit } from './finance-approvals';
import { requireAccountingReason } from './accounting-reasons';
import { conflict,invalid } from './validation';
import { currency,correctionKey,enabledSource } from './correction-common';
import { stageJournal,isPeriodLocked } from './ledger-posting';
import { deferralDay } from './ledger-deferral';
import { expenseCategory } from './expenses';
import { visiblePayrollState,guardPayrollTeacher,payrollState,payrollVersion,payrollPaid,guardPayroll,guardPayrollPaid,stagePayrollHistory,payrollConflict,payrollPaymentInput,type PayrollState,type PayrollPayment } from './payroll';
import { stageExpenseAccrual,expenseAccount } from './expense-ledger';
/** AC-PAY-OVERLAP canonical predicate (inclusive endpoints, same teacher, other confirmed non-voided documents). Args: teacher_id,payroll_id,period_end,period_start. */
export const PAYROLL_OVERLAP_SQL="SELECT 1 FROM payroll_history h WHERE h.teacher_id=?1 AND h.payroll_id<>?2 AND h.status='confirmed' AND h.period_start<=?3 AND h.period_end>=?4 AND NOT EXISTS(SELECT 1 FROM payroll_history v WHERE v.payroll_id=h.payroll_id AND v.status='voided')";
const payrollResult=(e:PayrollState)=>({payroll_id:e.payroll_id,version:e.version,journal_id:e.journal_id});
const VALID="SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM ledger_payroll_accrual_issues WHERE source_id=?1)";
const ORIGINAL="SELECT 1 FROM journal_entries j WHERE j.id=?1 AND j.source_type='payroll_accrual' AND j.source_id=?2 AND j.posting_kind='confirm' AND j.status='posted' AND j.currency=?3 AND j.posting_date=?4 AND j.reversal_of IS NULL";
const NO_REVERSE="SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM journal_entries WHERE reversal_of=?1)";
async function guardOriginal(ctx:Ctx,e:PayrollState,unreversed=true){
  if(!e.journal_id||!e.posting_date||!e.category_version_id)return conflict('payroll posting unavailable');
  const args=[e.journal_id,e.payroll_id,e.currency,e.posting_date];
  if(!await ctx.db.prepare(ORIGINAL).bind(...args).first()||!await ctx.db.prepare(VALID).bind(e.payroll_id).first())return conflict('payroll does not reconcile');
  ctx.tx.assert(ORIGINAL,args);ctx.tx.assert(VALID,[e.payroll_id]);
  if(unreversed){if(!await ctx.db.prepare(NO_REVERSE).bind(e.journal_id).first())return conflict('payroll already reversed');ctx.tx.assert(NO_REVERSE,[e.journal_id]);}
}
async function readReplay(ctx:Ctx,e:PayrollState){if(!await ctx.db.prepare(VALID).bind(e.payroll_id).first())return conflict('payroll does not reconcile');return payrollResult(e);}
export async function confirmPayroll(ctx:Ctx,input:unknown){
  const { approval_reason, ...rest } = (input && typeof input==='object' && !Array.isArray(input) ? input : {}) as Record<string,unknown>;
  const actor=await ledgerAuth(ctx),v=fields(rest,['payroll_id','expected_version','deferral_reason']),id=sourceId(v.payroll_id),version=payrollVersion(v.expected_version),reason=v.deferral_reason===null?null:code(v.deferral_reason),e=await payrollState(ctx.db,id);
  if(e?.status==='confirmed'&&e.version===version+1&&e.reason_code===reason)return readReplay(ctx,e);
  if(!e||e.status!=='draft'||e.version!==version)return conflict('payroll draft changed');
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // payrollState is the latest history row; guardPayroll pins its immutable version at commit.
  const document=await ctx.db.prepare('SELECT created_by FROM payroll_documents WHERE id=?1').bind(id).first<{created_by:string}>();
  if(!document)return conflict('payroll draft changed');
  const soleOwner=await guardDistinctConfirmer(ctx,document.created_by,e.created_by,'payroll');
  // قرار 3 و4 (6 ديسمبر 2026): الاعتماد بيسجّل طلب موافقة بسعر صرف مثبّت ويطبّق حد المالك على إجمالي الاستحقاق.
  await approveWithinLimit(ctx,{operation_type:'payroll',operation_id:id,operation_version:version+1,currency:e.currency,amount_minor:e.amount,prepared_by:document.created_by,on_date:e.period_end,reason_text:typeof approval_reason==='string'?approval_reason:null});
  if(reason!==null)requireAccountingReason('payroll_defer',reason);
  await enabledSource(ctx,'payroll_accrual');const today=cairoToday(ctx.now);
  if(e.period_end>today)return conflict('payroll date is in the future');
  if(reason===null&&await isPeriodLocked(ctx.db,e.period_end))return conflict('payroll period locked; explicit deferral required','period_locked');
  const day=reason===null?e.period_end:await deferralDay(ctx,e.period_end),category=await expenseCategory(ctx,e.category_code);
  await guardPayrollTeacher(ctx,e.teacher_id);
  const overlap=PAYROLL_OVERLAP_SQL;
  const args=[e.teacher_id,id,e.period_end,e.period_start];
  if(await ctx.db.prepare(overlap).bind(...args).first())return conflict('payroll period overlaps confirmed document','duplicate_record');
  ctx.tx.assert('SELECT 1 WHERE NOT EXISTS('+overlap+')',args);
  guardActor(ctx,actor);guardPayroll(ctx,e);
  const j=await stageExpenseAccrual(ctx,'payroll_accrual',id,'confirm',day,e.currency,e.amount,category,'salary_payable');
  stagePayrollHistory(ctx,id,version+1,'confirmed',e,j.journal_id,category.version_id,day,reason,soleOwner);
  try{await ctx.tx.commit();}catch(err){if(!payrollConflict(err))throw err;const winner=await payrollState(ctx.db,id);if(winner?.status==='confirmed'&&winner.version===version+1&&winner.posting_date===day&&winner.reason_code===reason){await ledgerAuth(ctx);return readReplay(ctx,winner);}return conflict('payroll confirmation changed');}
  return {payroll_id:id,version:version+1,journal_id:j.journal_id};
}
const PAYMENT_KEY='SELECT * FROM payroll_payments WHERE idempotency_key_hash=?1';
const paymentByKey=(db:D1Database,key:string)=>db.prepare(PAYMENT_KEY).bind(key).first<PayrollPayment>();
const paymentResult=(p:PayrollPayment)=>({payroll_payment_id:p.id,journal_id:p.journal_id});
async function paymentReplay(ctx:Ctx,p:PayrollPayment,v:ReturnType<typeof payrollPaymentInput>){
  if(p.payroll_id!==v.payroll_id||p.currency!==v.currency||p.amount!==v.amount||p.payment_date!==v.payment_date||p.created_by!==ctx.tx.actor)return conflict('payroll payment replay differs');
  if(await ctx.db.prepare('SELECT 1 FROM ledger_payroll_payment_issues WHERE source_id=?1 LIMIT 1').bind(p.id).first())return conflict('payroll payment does not reconcile');
  return paymentResult(p);
}
export async function recordPayrollPayment(ctx:Ctx,input:unknown){
  const actor=await ledgerAuth(ctx),v=payrollPaymentInput(ctx,input),key=await correctionKey('payroll_payment',v.idempotency_key),old=await paymentByKey(ctx.db,key);
  if(old)return paymentReplay(ctx,old,v);
  const e=await payrollState(ctx.db,v.payroll_id);
  if(!e||e.status!=='confirmed'||e.currency!==v.currency||!e.posting_date||v.payment_date<e.posting_date)return conflict('confirmed payroll unavailable for payment');
  const paid=await payrollPaid(ctx.db,e.payroll_id);if(paid>e.amount||v.amount>e.amount-paid)return conflict('payroll payment exceeds outstanding');
  await guardOriginal(ctx,e);await enabledSource(ctx,'payroll_payment');
  if(await isPeriodLocked(ctx.db,v.payment_date))return conflict('payroll payment period locked');
  const payable=await expenseAccount(ctx,'salary_payable'),cash=await expenseAccount(ctx,'cash'),id=ulid(),cur=v.currency;
  guardActor(ctx,actor);guardPayroll(ctx,e);guardPayrollPaid(ctx,e.payroll_id,paid);
  const j=await stageJournal(ctx,{source_type:'payroll_payment',source_id:id,posting_kind:'pay',posting_date:v.payment_date,currency:cur,reversal_of:null,lines:[{account_id:payable.id,category_version_id:null,currency:cur,debit:v.amount,credit:0,reverses_line_id:null},{account_id:cash.id,category_version_id:null,currency:cur,debit:0,credit:v.amount,reverses_line_id:null}]});
  ctx.tx.run('INSERT INTO payroll_payments(id,payroll_id,currency,amount,payment_date,journal_id,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)',[id,e.payroll_id,cur,v.amount,v.payment_date,j.journal_id,key,ctx.now.toISOString(),ctx.tx.actor],{entity:'payroll_payments',entityId:id,action:'pay',after:{payroll_id:e.payroll_id,currency:cur,amount:v.amount,payment_date:v.payment_date,journal_id:j.journal_id}});
  try{await ctx.tx.commit();}catch(err){if(!payrollConflict(err))throw err;const winner=await paymentByKey(ctx.db,key);if(winner){await ledgerAuth(ctx);return paymentReplay(ctx,winner,v);}return conflict('payroll payment changed');}
  return {payroll_payment_id:id,journal_id:j.journal_id};
}
interface OriginalLine{id:string;account_id:string;category_version_id:string|null;currency:Currency;debit:number;credit:number}
export async function voidPayroll(ctx:Ctx,input:unknown){
  const actor=await ledgerAuth(ctx),v=fields(input,['payroll_id','expected_version','reason_code']),id=sourceId(v.payroll_id),version=payrollVersion(v.expected_version),reason=code(v.reason_code),e=await payrollState(ctx.db,id);
  if(e?.status==='voided'&&e.version===version+1&&e.reason_code===reason)return readReplay(ctx,e);
  if(!e||e.status!=='confirmed'||e.version!==version||!e.journal_id||!e.category_version_id||!e.posting_date)return conflict('confirmed payroll unavailable for void');
  requireAccountingReason('payroll_void',reason);
  if(await payrollPaid(ctx.db,id)!==0)return conflict('paid payroll cannot be voided');
  await guardOriginal(ctx,e);await enabledSource(ctx,'journal_reversal');
  const day=cairoToday(ctx.now);if(day<e.posting_date||await isPeriodLocked(ctx.db,day))return conflict('payroll void period locked or unavailable');
  const originals=(await ctx.db.prepare('SELECT id,account_id,category_version_id,currency,debit,credit FROM journal_lines WHERE entry_id=?1 ORDER BY id').bind(e.journal_id).all<OriginalLine>()).results;
  if(originals.length!==2)return conflict('payroll journal shape unavailable');
  guardActor(ctx,actor);guardPayroll(ctx,e);guardPayrollPaid(ctx,id,0);
  const j=await stageJournal(ctx,{source_type:'journal_reversal',source_id:e.journal_id,posting_kind:'reverse',posting_date:day,currency:e.currency,reversal_of:e.journal_id,lines:originals.map(l=>({account_id:l.account_id,category_version_id:l.category_version_id,currency:l.currency,debit:l.credit,credit:l.debit,reverses_line_id:l.id}))});
  stagePayrollHistory(ctx,id,version+1,'voided',e,j.journal_id,e.category_version_id,day,reason);
  try{await ctx.tx.commit();}catch(err){if(!payrollConflict(err))throw err;const winner=await payrollState(ctx.db,id);if(winner?.status==='voided'&&winner.version===version+1&&winner.reason_code===reason&&winner.posting_date===day){await ledgerAuth(ctx);return readReplay(ctx,winner);}return conflict('payroll void changed');}
  return {payroll_id:id,version:version+1,journal_id:j.journal_id};
}
function balance(e:PayrollState,paid:number){
  if(paid>e.amount||e.status!=='confirmed'&&paid!==0)return conflict('payroll balance invalid');
  return {paid_amount:paid,outstanding:e.status==='confirmed'?e.amount-paid:0,payment_status:e.status!=='confirmed'?'not_payable':paid===e.amount?'paid':paid===0?'unpaid':'partial'};
}
/** Restricted payroll drill-down; teacher ID only, no identity or rate information. */
export async function readPayroll(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx);const id=sourceId(input),e=await payrollState(ctx.db,id);if(!e)return conflict('payroll unavailable');
  const history=(await ctx.db.prepare('SELECT * FROM payroll_history WHERE payroll_id=?1 ORDER BY version LIMIT 501').bind(id).all<PayrollState>()).results;
  const payments=(await ctx.db.prepare('SELECT id,payroll_id,currency,amount,payment_date,journal_id,created_at,created_by FROM payroll_payments WHERE payroll_id=?1 ORDER BY payment_date,id LIMIT 501').bind(id).all<PayrollPayment>()).results;
  if(history.length>500||payments.length>500)return conflict('payroll drill-down requires reviewed export');
  const journals=(await ctx.db.prepare(`SELECT j.id,j.source_type,j.source_id,j.posting_kind,j.posting_date,j.currency,j.status,j.reversal_of
    FROM journal_entries j WHERE j.id IN (SELECT h.journal_id FROM payroll_history h WHERE h.payroll_id=?1) OR j.id IN (SELECT p.journal_id FROM payroll_payments p WHERE p.payroll_id=?1) ORDER BY j.posting_date,j.id LIMIT 1001`).bind(id).all()).results;
  const lines=(await ctx.db.prepare(`SELECT l.id,l.entry_id,l.account_id,l.category_version_id,l.currency,l.debit,l.credit,l.reverses_line_id FROM journal_lines l
    WHERE l.entry_id IN (SELECT h.journal_id FROM payroll_history h WHERE h.payroll_id=?1) OR l.entry_id IN (SELECT p.journal_id FROM payroll_payments p WHERE p.payroll_id=?1) ORDER BY l.entry_id,l.id LIMIT 2001`).bind(id).all()).results;
  if(journals.length>1000||lines.length>2000)return conflict('payroll drill-down requires reviewed export');
  return {payroll:visiblePayrollState(e),...balance(e,await payrollPaid(ctx.db,id)),history:history.map(visiblePayrollState),payments,journals,lines};
}
interface Movement{journal_id:string;payroll_id:string;source_type:string;source_id:string;posting_date:string;currency:Currency;category_code:string;category_version_id:string;category_label:string;period_start:string;period_end:string;teacher_id:string;recognized_amount:number;paid_amount:number}
function add(a:number,b:number){const n=a+b;if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||!Number.isSafeInteger(n))return conflict('payroll period total exceeds safe integer');return n;}
/** Ledger posting-date report (inclusive start/end), per explicit currency; draft and original service dates are not GL dates. */
export async function readPayrollByPeriod(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx);const v=fields(input,['period_start','period_end','currency','category_code']),start=date(v.period_start),end=date(v.period_end),cur=currency(v.currency),category=v.category_code===null?null:code(v.category_code);
  if(end<start)return invalid('invalid payroll report period');
  const movements=(await ctx.db.prepare(`SELECT j.id AS journal_id,c.payroll_id,j.source_type,j.source_id,j.posting_date,j.currency,c.category_code,c.category_version_id,k.label AS category_label,c.period_start,c.period_end,c.teacher_id,
    CASE WHEN h.status='confirmed' THEN c.amount WHEN h.status='voided' THEN -c.amount ELSE 0 END AS recognized_amount,COALESCE(p.amount,0) AS paid_amount
    FROM journal_entries j LEFT JOIN payroll_history h ON h.journal_id=j.id LEFT JOIN payroll_payments p ON p.journal_id=j.id
    JOIN payroll_history c ON c.payroll_id=COALESCE(h.payroll_id,p.payroll_id) AND c.status='confirmed'
    JOIN financial_category_history k ON k.id=c.category_version_id
    WHERE j.status='posted' AND j.currency=?1 AND j.posting_date>=?2 AND j.posting_date<=?3 AND (?4 IS NULL OR c.category_code=?4)
    ORDER BY j.posting_date,j.id LIMIT 501`).bind(cur,start,end,category).all<Movement>()).results;
  if(movements.length>500)return conflict('payroll period requires a narrower selection');
  const groups=new Map<string,{category_code:string;recognized_amount:number;paid_amount:number;movements:Movement[]}>();
  let recognized=0,paid=0;
  for(const m of movements){m.category_label=categoryLabel(m.category_code,m.category_label) as string;let g=groups.get(m.category_code);if(!g){g={category_code:m.category_code,recognized_amount:0,paid_amount:0,movements:[]};groups.set(m.category_code,g);}g.recognized_amount=add(g.recognized_amount,m.recognized_amount);g.paid_amount=add(g.paid_amount,m.paid_amount);g.movements.push(m);recognized=add(recognized,m.recognized_amount);paid=add(paid,m.paid_amount);}
  return {period_start:start,period_end:end,currency:cur,recognized_amount:recognized,paid_amount:paid,categories:[...groups.values()].sort((a,b)=>a.category_code<b.category_code?-1:a.category_code>b.category_code?1:0)};
}
