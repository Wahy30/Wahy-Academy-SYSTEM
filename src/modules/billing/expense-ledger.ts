import { categoryLabel } from './account-labels';
import { REASON_TEXT } from '../../shared/reason-text';
// Phase E2. Atomic expense recognition, cash settlement and exact historical void.
import type { Currency } from '../../contracts/types';
import { ulid } from '../../shared/ulid';
import { cairoToday } from '../../shared/time';
import type { Ctx } from './service';
import { fields,sourceId,code,date,ledgerAuth,guardActor,guardDistinctConfirmer,SOLE_OWNER_SELF_APPROVAL } from './ledger-common';
import { ApiError } from '../../contracts/api';
import { expenseAllowed } from '../../contracts/expense-access';
import { effectiveScope } from '../../contracts/effective-grants';
import { requireAccountingReason } from './accounting-reasons';
import { conflict,invalid } from './validation';
import { currency,correctionKey,enabledSource } from './correction-common';
import { stageJournal,isPeriodLocked } from './ledger-posting';
import { deferralDay } from './ledger-deferral';
import { visibleExpenseState,expenseState,expenseVersion,expenseCategory,expensePaid,guardExpense,guardExpensePaid,stageExpenseHistory,expenseConflict,expensePaymentInput,type ExpenseState,type ExpensePayment } from './expenses';
interface ExpenseAccount{id:string}
export async function expenseAccount(ctx:Ctx,role:'expense_payable'|'salary_payable'|'cash'){
  const a=await ctx.db.prepare('SELECT id FROM ledger_accounts WHERE code=?1 AND account_type=?2 AND active=1').bind(role,role==='cash'?'asset':'liability').first<ExpenseAccount>();
  if(!a)return conflict('expense accounting mapping unavailable','invalid_state');return a;
}
/** Trusted caller must authorize, guard immutable source and commit its matching receipt atomically. Reusable for later accruals. */
export async function stageExpenseAccrual(ctx:Ctx,source_type:string,source_id:string,posting_kind:string,posting_date:string,cur:Currency,n:number,category:{version_id:string;account_id:string},payableRole:'expense_payable'|'salary_payable'='expense_payable'){
  const payable=await expenseAccount(ctx,payableRole);
  return stageJournal(ctx,{source_type,source_id,posting_kind,posting_date,currency:cur,reversal_of:null,lines:[{account_id:category.account_id,category_version_id:category.version_id,currency:cur,debit:n,credit:0,reverses_line_id:null},{account_id:payable.id,category_version_id:null,currency:cur,debit:0,credit:n,reverses_line_id:null}]});
}
const expenseResult=(e:ExpenseState)=>({expense_id:e.expense_id,version:e.version,journal_id:e.journal_id});
const VALID="SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM ledger_expense_issues WHERE source_id=?1)";
const ORIGINAL="SELECT 1 FROM journal_entries j WHERE j.id=?1 AND j.source_type='expense' AND j.source_id=?2 AND j.posting_kind='confirm' AND j.status='posted' AND j.currency=?3 AND j.posting_date=?4 AND j.reversal_of IS NULL";
const NO_REVERSE="SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM journal_entries WHERE reversal_of=?1)";
async function guardOriginal(ctx:Ctx,e:ExpenseState,unreversed=true){
  if(!e.journal_id||!e.posting_date||!e.category_version_id)return conflict('expense posting unavailable','invalid_state');
  const args=[e.journal_id,e.expense_id,e.currency,e.posting_date];
  if(!await ctx.db.prepare(ORIGINAL).bind(...args).first()||!await ctx.db.prepare(VALID).bind(e.expense_id).first())return conflict('expense does not reconcile','invalid_state');
  ctx.tx.assert(ORIGINAL,args, 'ledger_entry_changed');ctx.tx.assert(VALID,[e.expense_id], 'ledger_entry_changed');
  if(unreversed){if(!await ctx.db.prepare(NO_REVERSE).bind(e.journal_id).first())return conflict('expense already reversed','duplicate_record');ctx.tx.assert(NO_REVERSE,[e.journal_id], 'ledger_entry_changed');}
}
async function readReplay(ctx:Ctx,e:ExpenseState){if(!await ctx.db.prepare(VALID).bind(e.expense_id).first())return conflict('expense does not reconcile','invalid_state');return expenseResult(e);}
export async function confirmExpense(ctx:Ctx,input:unknown){
  const actor=await ledgerAuth(ctx),v=fields(input,['expense_id','expected_version','deferral_reason']),id=sourceId(v.expense_id),version=expenseVersion(v.expected_version),reason=v.deferral_reason===null?null:code(v.deferral_reason),e=await expenseState(ctx.db,id);
  if(e?.status==='confirmed'&&e.version===version+1&&e.reason_code===reason)return readReplay(ctx,e);
  if(!e||e.status!=='draft'||e.version!==version)return conflict('expense draft changed','record_changed');
  // t21: the creator or last editor cannot confirm their own draft (sole-owner exception OFF in ledger-common).
  const draftAuthor="SELECT created_by FROM expense_history WHERE expense_id=?1 AND version=?2 AND status='draft'";
  const editor=await ctx.db.prepare(draftAuthor).bind(id,version).first<{created_by:string}>();
  const creator=await ctx.db.prepare('SELECT created_by FROM expenses WHERE id=?1').bind(id).first<{created_by:string}>();
  if(!editor||!creator)return conflict('expense draft changed','record_changed');
  let soleOwner=false;
  if(creator.created_by===ctx.tx.actor||editor.created_by===ctx.tx.actor){
    if(!SOLE_OWNER_SELF_APPROVAL)throw new ApiError('forbidden','المنشئ لا يعتمد بنفسه','maker_checker');
    soleOwner=await guardDistinctConfirmer(ctx,creator.created_by,editor.created_by);
  }
  ctx.tx.assert("SELECT 1 FROM expense_history WHERE expense_id=?1 AND version=?2 AND status='draft' AND created_by=?3",[id,version,editor.created_by], 'expense_changed');
  ctx.tx.assert("SELECT 1 FROM expenses WHERE id=?1 AND created_by=?2",[id,creator.created_by], 'expense_changed');
  if(reason!==null)requireAccountingReason('expense_defer',reason);
  await enabledSource(ctx,'expense');const today=cairoToday(ctx.now);
  if(e.expense_date>today)return conflict('expense date is in the future','field_invalid_format');
  if(reason===null&&await isPeriodLocked(ctx.db,e.expense_date))return conflict('expense period locked; explicit deferral required','period_locked');
  const day=reason===null?e.expense_date:await deferralDay(ctx,e.expense_date),category=await expenseCategory(ctx,e.category_code);
  guardActor(ctx,actor);guardExpense(ctx,e);
  const j=await stageExpenseAccrual(ctx,'expense',id,'confirm',day,e.currency,e.amount,category);
  stageExpenseHistory(ctx,id,version+1,'confirmed',e,j.journal_id,category.version_id,day,reason,soleOwner,e);
  try{await ctx.tx.commit();}catch(err){if(!expenseConflict(err))throw err;const winner=await expenseState(ctx.db,id);if(winner?.status==='confirmed'&&winner.version===version+1&&winner.posting_date===day&&winner.reason_code===reason){await ledgerAuth(ctx);return readReplay(ctx,winner);}return conflict('expense confirmation changed','record_changed');}
  return {expense_id:id,version:version+1,journal_id:j.journal_id};
}
const PAYMENT_KEY='SELECT * FROM expense_payments WHERE idempotency_key_hash=?1';
const paymentByKey=(db:D1Database,key:string)=>db.prepare(PAYMENT_KEY).bind(key).first<ExpensePayment>();
const paymentResult=(p:ExpensePayment)=>({expense_payment_id:p.id,journal_id:p.journal_id});
async function paymentReplay(ctx:Ctx,p:ExpensePayment,v:ReturnType<typeof expensePaymentInput>){
  if(p.expense_id!==v.expense_id||p.currency!==v.currency||p.amount!==v.amount||p.payment_date!==v.payment_date||p.created_by!==ctx.tx.actor)return conflict('expense payment replay differs','record_changed');
  if(await ctx.db.prepare('SELECT 1 FROM ledger_expense_payment_issues WHERE source_id=?1 LIMIT 1').bind(p.id).first())return conflict('expense payment does not reconcile','invalid_state');
  return paymentResult(p);
}
export async function recordExpensePayment(ctx:Ctx,input:unknown){
  const actor=await ledgerAuth(ctx),v=expensePaymentInput(ctx,input),key=await correctionKey('expense_payment',v.idempotency_key),old=await paymentByKey(ctx.db,key);
  if(old)return paymentReplay(ctx,old,v);
  const e=await expenseState(ctx.db,v.expense_id);
  if(!e||e.status!=='confirmed'||e.currency!==v.currency||!e.posting_date||v.payment_date<e.posting_date)return conflict('confirmed expense unavailable for payment','invalid_state');
  const paid=await expensePaid(ctx.db,e.expense_id);if(paid>e.amount||v.amount>e.amount-paid)return conflict('expense payment exceeds outstanding','invalid_state');
  await guardOriginal(ctx,e);await enabledSource(ctx,'expense_payment');
  if(await isPeriodLocked(ctx.db,v.payment_date))return conflict('expense payment period locked','period_locked');
  const payable=await expenseAccount(ctx,'expense_payable'),cash=await expenseAccount(ctx,'cash'),id=ulid(),cur=v.currency;
  guardActor(ctx,actor);guardExpense(ctx,e);guardExpensePaid(ctx,e.expense_id,paid);
  const j=await stageJournal(ctx,{source_type:'expense_payment',source_id:id,posting_kind:'pay',posting_date:v.payment_date,currency:cur,reversal_of:null,lines:[{account_id:payable.id,category_version_id:null,currency:cur,debit:v.amount,credit:0,reverses_line_id:null},{account_id:cash.id,category_version_id:null,currency:cur,debit:0,credit:v.amount,reverses_line_id:null}]});
  ctx.tx.run('INSERT INTO expense_payments(id,expense_id,currency,amount,payment_date,journal_id,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)',[id,e.expense_id,cur,v.amount,v.payment_date,j.journal_id,key,ctx.now.toISOString(),ctx.tx.actor],{entity:'expense_payments',entityId:id,action:'pay',after:{expense_id:e.expense_id,currency:cur,amount:v.amount,payment_date:v.payment_date,journal_id:j.journal_id}});
  try{await ctx.tx.commit();}catch(err){if(!expenseConflict(err))throw err;const winner=await paymentByKey(ctx.db,key);if(winner){await ledgerAuth(ctx);return paymentReplay(ctx,winner,v);}return conflict('expense payment changed','record_changed');}
  return {expense_payment_id:id,journal_id:j.journal_id};
}
interface OriginalLine{id:string;account_id:string;category_version_id:string|null;currency:Currency;debit:number;credit:number}
export async function voidExpense(ctx:Ctx,input:unknown){
  const actor=await ledgerAuth(ctx),v=fields(input,['expense_id','expected_version','reason_code']),id=sourceId(v.expense_id),version=expenseVersion(v.expected_version),reason=code(v.reason_code),e=await expenseState(ctx.db,id);
  if(e?.status==='voided'&&e.version===version+1&&e.reason_code===reason)return readReplay(ctx,e);
  if(!e||e.status!=='confirmed'||e.version!==version||!e.journal_id||!e.category_version_id||!e.posting_date)return conflict('confirmed expense unavailable for void','invalid_state');
  requireAccountingReason('expense_void',reason);
  if(await expensePaid(ctx.db,id)!==0)return conflict('paid expense cannot be voided','invalid_state');
  await guardOriginal(ctx,e);await enabledSource(ctx,'journal_reversal');
  const day=cairoToday(ctx.now);if(day<e.posting_date||await isPeriodLocked(ctx.db,day))return conflict('expense void period locked or unavailable','period_locked');
  const originals=(await ctx.db.prepare('SELECT id,account_id,category_version_id,currency,debit,credit FROM journal_lines WHERE entry_id=?1 ORDER BY id').bind(e.journal_id).all<OriginalLine>()).results;
  if(originals.length!==2)return conflict('expense journal shape unavailable','invalid_state');
  // tip review (6:18 relay; ruling 6:36): the confirmer cannot void the expense; the creator may. Sole-owner exception stays OFF.
  const confirmer=await ctx.db.prepare("SELECT created_by FROM expense_history WHERE expense_id=?1 AND version=?2 AND status='confirmed'").bind(id,version).first<{created_by:string}>();
  if(!confirmer)return conflict('expense confirmation changed','record_changed');
  if(confirmer.created_by===ctx.tx.actor){
    if(!SOLE_OWNER_SELF_APPROVAL)throw new ApiError('forbidden', REASON_TEXT.maker_checker, 'maker_checker');
    await guardDistinctConfirmer(ctx,confirmer.created_by,confirmer.created_by);
  }
  ctx.tx.assert("SELECT 1 FROM expense_history WHERE expense_id=?1 AND version=?2 AND status='confirmed' AND created_by=?3",[id,version,confirmer.created_by], 'expense_changed');
  guardActor(ctx,actor);guardExpense(ctx,e);guardExpensePaid(ctx,id,0);
  const j=await stageJournal(ctx,{source_type:'journal_reversal',source_id:e.journal_id,posting_kind:'reverse',posting_date:day,currency:e.currency,reversal_of:e.journal_id,lines:originals.map(l=>({account_id:l.account_id,category_version_id:l.category_version_id,currency:l.currency,debit:l.credit,credit:l.debit,reverses_line_id:l.id}))});
  stageExpenseHistory(ctx,id,version+1,'voided',e,j.journal_id,e.category_version_id,day,reason,false,e);
  try{await ctx.tx.commit();}catch(err){if(!expenseConflict(err))throw err;const winner=await expenseState(ctx.db,id);if(winner?.status==='voided'&&winner.version===version+1&&winner.reason_code===reason&&winner.posting_date===day){await ledgerAuth(ctx);return readReplay(ctx,winner);}return conflict('expense void changed','record_changed');}
  return {expense_id:id,version:version+1,journal_id:j.journal_id};
}
function balance(e:ExpenseState,paid:number){
  if(paid>e.amount||e.status!=='confirmed'&&paid!==0)return conflict('expense balance invalid','invalid_state');
  return {paid_amount:paid,outstanding:e.status==='confirmed'?e.amount-paid:0,payment_status:e.status!=='confirmed'?'not_payable':paid===e.amount?'paid':paid===0?'unpaid':'partial'};
}
/** Separate least-privilege detail read; the original ledger drill-down and every write retain ledgerAuth. */
export async function requireExpenseRead(ctx: Ctx) {
  const p=ctx.auth.principal;
  if(p.kind!=='user'||!expenseAllowed('read',p.role,permission=>effectiveScope(p,permission))) throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  await ledgerAuth(ctx,false,false,true);
}
export async function readExpenseDocument(ctx: Ctx,input: unknown) {
  await requireExpenseRead(ctx);
  const id=sourceId(input),e=await ctx.db.prepare('SELECT s.*, (SELECT COALESCE(SUM(p.amount),0) FROM expense_payments p WHERE p.expense_id=s.expense_id) AS paid FROM expense_state s WHERE s.expense_id=?1').bind(id).first<ExpenseState & {paid:number}>();
  if(!e) return conflict('expense unavailable','invalid_state');
  const {paid,...facts}=e;
  if(!Number.isSafeInteger(paid)||paid<0) return conflict('expense balance invalid','invalid_state');
  return {expense:visibleExpenseState(facts),...balance(facts,paid)};
}
/** Restricted drill-down; non-personal text is not emitted to audit or aggregate reads. */
export async function readExpense(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx);const id=sourceId(input),e=await expenseState(ctx.db,id);if(!e)return conflict('expense unavailable','invalid_state');
  const history=(await ctx.db.prepare('SELECT * FROM expense_history WHERE expense_id=?1 ORDER BY version LIMIT 501').bind(id).all<ExpenseState>()).results;
  const payments=(await ctx.db.prepare('SELECT id,expense_id,currency,amount,payment_date,journal_id,created_at,created_by FROM expense_payments WHERE expense_id=?1 ORDER BY payment_date,id LIMIT 501').bind(id).all<ExpensePayment>()).results;
  if(history.length>500||payments.length>500)return conflict('expense drill-down requires reviewed export','too_many_matches');
  const journals=(await ctx.db.prepare(`SELECT j.id,j.source_type,j.source_id,j.posting_kind,j.posting_date,j.currency,j.status,j.reversal_of
    FROM journal_entries j WHERE j.id IN (SELECT h.journal_id FROM expense_history h WHERE h.expense_id=?1) OR j.id IN (SELECT p.journal_id FROM expense_payments p WHERE p.expense_id=?1) ORDER BY j.posting_date,j.id LIMIT 1001`).bind(id).all()).results;
  const lines=(await ctx.db.prepare(`SELECT l.id,l.entry_id,l.account_id,l.category_version_id,l.currency,l.debit,l.credit,l.reverses_line_id FROM journal_lines l
    WHERE l.entry_id IN (SELECT h.journal_id FROM expense_history h WHERE h.expense_id=?1) OR l.entry_id IN (SELECT p.journal_id FROM expense_payments p WHERE p.expense_id=?1) ORDER BY l.entry_id,l.id LIMIT 2001`).bind(id).all()).results;
  if(journals.length>1000||lines.length>2000)return conflict('expense drill-down requires reviewed export','too_many_matches');
  return {expense:visibleExpenseState(e),...balance(e,await expensePaid(ctx.db,id)),history:history.map(visibleExpenseState),payments,journals,lines};
}
interface Movement{journal_id:string;expense_id:string;source_type:string;source_id:string;posting_date:string;currency:Currency;category_code:string;category_version_id:string;category_label:string;expense_date:string;recognized_amount:number;paid_amount:number}
function add(a:number,b:number){const n=a+b;if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||!Number.isSafeInteger(n))return conflict('expense period total exceeds safe integer','invalid_state');return n;}
/** Ledger posting-date report (inclusive start/end), per explicit currency; draft and original service dates are not GL dates. */
export async function readExpensesByPeriod(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx);const v=fields(input,['period_start','period_end','currency','category_code']),start=date(v.period_start),end=date(v.period_end),cur=currency(v.currency),category=v.category_code===null?null:code(v.category_code);
  if(end<start)return invalid('invalid expense report period','field_invalid_format');
  const movements=(await ctx.db.prepare(`SELECT j.id AS journal_id,c.expense_id,j.source_type,j.source_id,j.posting_date,j.currency,c.category_code,c.category_version_id,k.label AS category_label,c.expense_date,
    CASE WHEN h.status='confirmed' THEN c.amount WHEN h.status='voided' THEN -c.amount ELSE 0 END AS recognized_amount,COALESCE(p.amount,0) AS paid_amount
    FROM journal_entries j LEFT JOIN expense_history h ON h.journal_id=j.id LEFT JOIN expense_payments p ON p.journal_id=j.id
    JOIN expense_history c ON c.expense_id=COALESCE(h.expense_id,p.expense_id) AND c.status='confirmed'
    JOIN financial_category_history k ON k.id=c.category_version_id
    WHERE j.status='posted' AND j.currency=?1 AND j.posting_date>=?2 AND j.posting_date<=?3 AND (?4 IS NULL OR c.category_code=?4)
    ORDER BY j.posting_date,j.id LIMIT 501`).bind(cur,start,end,category).all<Movement>()).results;
  if(movements.length>500)return conflict('expense period requires a narrower selection','too_many_matches');
  const groups=new Map<string,{category_code:string;recognized_amount:number;paid_amount:number;movements:Movement[]}>();
  let recognized=0,paid=0;
  for(const m of movements){m.category_label=categoryLabel(m.category_code,m.category_label) as string;let g=groups.get(m.category_code);if(!g){g={category_code:m.category_code,recognized_amount:0,paid_amount:0,movements:[]};groups.set(m.category_code,g);}g.recognized_amount=add(g.recognized_amount,m.recognized_amount);g.paid_amount=add(g.paid_amount,m.paid_amount);g.movements.push(m);recognized=add(recognized,m.recognized_amount);paid=add(paid,m.paid_amount);}
  return {period_start:start,period_end:end,currency:cur,recognized_amount:recognized,paid_amount:paid,categories:[...groups.values()].sort((a,b)=>a.category_code<b.category_code?-1:a.category_code>b.category_code?1:0)};
}
