// Phase E: immutable expense drafts, no payment execution outside the posting adapter.
import { hasControl } from '../../shared/text';
import type { Currency } from '../../contracts/types';
import { ulid } from '../../shared/ulid';
import { cairoToday } from '../../shared/time';
import type { Ctx } from './service';
import { fields,sourceId,code,date,label,ledgerAuth,expenseWriteAuth,expenseActorForbidden,guardActor,ledgerConflict } from './ledger-common';
import { requireAccountingReason,historyReason } from './accounting-reasons';
import { newExpenseFacts,safeExpenseMetadata,normalizeExpenseReceipt } from './expense-labels';
import { invalid,conflict } from './validation';
import { ApiError } from '../../contracts/api';
import { amount,currency,correctionKey } from './correction-common';
export interface ExpenseFacts{category_code:string;currency:Currency;amount:number;expense_date:string;payee_label:string;description:string;receipt_ref:string|null}
export interface ExpenseState extends ExpenseFacts{id:string;expense_id:string;version:number;status:'draft'|'confirmed'|'cancelled'|'voided';journal_id:string|null;category_version_id:string|null;posting_date:string|null;reason_code:string|null;created_by:string;created_at:string}
export interface ExpensePayment{id:string;expense_id:string;currency:Currency;amount:number;payment_date:string;journal_id:string;created_by:string;created_at:string}
const FACTS=['category_code','currency','amount','expense_date','payee_label','description','receipt_ref'] as const;
export const EXPENSE_STATE='SELECT * FROM expense_state WHERE expense_id=?1';
export const expenseState=(db:D1Database,id:string)=>db.prepare(EXPENSE_STATE).bind(id).first<ExpenseState>();
export const expenseConflict=(e:unknown)=>ledgerConflict(e)||/billing_expense_conflict|billing_expense_immutable|UNIQUE constraint failed: expense/i.test(String(e));
export async function commitExpense(ctx:Ctx){try{await ctx.tx.commit();}catch(e){if(expenseConflict(e))return conflict('expense changed; retry exact request','record_changed');throw e;}}
export function expenseVersion(v:unknown){return amount(v);}
export function expenseDay(ctx:Ctx,v:unknown){const d=date(v);if(d>cairoToday(ctx.now))return invalid('expense date is in the future','field_invalid_format');return d;}
function textField(v:unknown,max:number){if(typeof v!=='string'||v.trim()!==v||v.length>max||hasControl(v))return invalid('invalid non-personal expense description','field_invalid_format');return v;}
function receipt(v:unknown){if(v===null)return null;if(typeof v!=='string'||!/^[a-zA-Z0-9_:-]{1,128}$/.test(v))return invalid('invalid opaque receipt reference','field_invalid_format');return v;}
export function expenseFacts(ctx:Ctx,input:unknown):ExpenseFacts{
  const v=fields(input,FACTS);return {category_code:code(v.category_code),currency:currency(v.currency),amount:amount(v.amount),expense_date:expenseDay(ctx,v.expense_date),payee_label:label(v.payee_label),description:textField(v.description,500),receipt_ref:receipt(v.receipt_ref)};
}
const CATEGORY_FROM=" FROM financial_categories c JOIN financial_category_history h ON h.category_id=c.id JOIN ledger_accounts a ON a.id=h.account_id WHERE ";
const CATEGORY_ACTIVE="c.category_type='expense' AND a.account_type='expense' AND a.active=1 AND h.active=1 AND h.version=(SELECT MAX(x.version) FROM financial_category_history x WHERE x.category_id=c.id)";
const CATEGORY="SELECT h.id AS version_id,h.account_id"+CATEGORY_FROM+"c.code=?1 AND "+CATEGORY_ACTIVE;
/** Same canonical active-mapping predicate as expenseCategory; bounded list (caller rejects >500, no silent truncation). */
export const EXPENSE_CATEGORY_LIST_SQL="SELECT c.code,h.label,a.number AS number"+CATEGORY_FROM+CATEGORY_ACTIVE+" ORDER BY a.number,c.code LIMIT 501";
export async function expenseCategory(ctx:Ctx,key:string){
  const c=await ctx.db.prepare(CATEGORY).bind(key).first<{version_id:string;account_id:string}>();
  if(!c)return conflict('expense category unavailable','invalid_state');
  ctx.tx.assert('SELECT 1 FROM ('+CATEGORY+') WHERE version_id=?2 AND account_id=?3',[key,c.version_id,c.account_id]);return c;
}
export function guardExpense(ctx:Ctx,e:ExpenseState){ctx.tx.assert('SELECT 1 FROM expense_state WHERE expense_id=?1 AND id=?2 AND version=?3 AND status=?4',[e.expense_id,e.id,e.version,e.status]);}
/** حقول المصروف اللي بتتسجل «قبل» — نفس الحقول اللي بتتسجل «بعد»، فالفرق في الساتر بيبان كامل. */
export function expenseSnapshot(e:ExpenseState){
  return {status:e.status,category_code:e.category_code,currency:e.currency,amount:e.amount,expense_date:e.expense_date,payee_label:e.payee_label,description:e.description,receipt_ref:e.receipt_ref,journal_id:e.journal_id,posting_date:e.posting_date,reason_code:e.reason_code};
}
/** `prev` = لقطة الصف قبل الكتابة (مقروءة بره والـguard بيثبّتها جوّه الترانزاكشن). من غيرها السطر بيبقى إنشاء. */
export function stageExpenseHistory(ctx:Ctx,id:string,version:number,status:ExpenseState['status'],f:ExpenseFacts,journal:string|null=null,category:string|null=null,day:string|null=null,reason:string|null=null,soleOwner=false,prev:ExpenseState|null=null){
  if(!Number.isSafeInteger(version)||version<1)return conflict('expense version exhausted','record_changed');
  const stored=status==='draft'?f:{...f,...safeExpenseMetadata(f,id)};
  const h=ulid();ctx.tx.run('INSERT INTO expense_history(id,expense_id,version,status,category_code,currency,amount,expense_date,payee_label,description,receipt_ref,journal_id,category_version_id,posting_date,reason_code,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17)',[h,id,version,status,f.category_code,f.currency,f.amount,f.expense_date,stored.payee_label,stored.description,stored.receipt_ref,journal,category,day,reason,ctx.now.toISOString(),ctx.tx.actor],{entity:'expense_history',entityId:h,action:status,...(prev?{before:expenseSnapshot(prev)}:{}),after:{expense_id:id,version,status,category_code:f.category_code,currency:f.currency,amount:f.amount,expense_date:f.expense_date,journal_id:journal,category_version_id:category,posting_date:day,reason_code:reason,...(soleOwner?{confirmation_exception:'sole owner exception'}:{})}});
}
const firstByKey=(db:D1Database,key:string)=>db.prepare('SELECT h.* FROM expenses e JOIN expense_history h ON h.expense_id=e.id AND h.version=1 WHERE e.idempotency_key_hash=?1').bind(key).first<ExpenseState>();
function sameFacts(a:ExpenseFacts,b:ExpenseFacts){return FACTS.every(k=>a[k]===b[k]);}
function replayCreate(e:ExpenseState,f:ExpenseFacts,actor:string){if((!sameFacts(e,f)&&!sameFacts(e,normalizeExpenseReceipt(f,e.expense_id)))||e.created_by!==actor)return conflict('expense replay differs','record_changed');return {expense_id:e.expense_id,version:1};}
export async function createExpense(ctx:Ctx,input:unknown){
  // بوابة المصروفات مش بوابة الدفتر العامة: المحاسب بيسجّل مصروف (قرار ٧ ديسمبر ٢٠٢٦).
  const actor=await expenseWriteAuth(ctx),v=fields(input,['expense','idempotency_key']),f=expenseFacts(ctx,v.expense),key=await correctionKey('expense',v.idempotency_key),old=await firstByKey(ctx.db,key);
  if(old)return replayCreate(old,f,ctx.tx.actor);
  const id=ulid(),stored=newExpenseFacts(f,id);await expenseCategory(ctx,f.category_code);guardActor(ctx,actor);
  ctx.tx.run('INSERT INTO expenses(id,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,?3,?4)',[id,key,ctx.now.toISOString(),ctx.tx.actor],{entity:'expenses',entityId:id,action:'create',after:{category_code:f.category_code,currency:f.currency,amount:f.amount}});
  stageExpenseHistory(ctx,id,1,'draft',stored);
  try{await ctx.tx.commit();}catch(e){
    // الفاعل الغلط ≠ تعارض: التريجر كان بيرمي نفس كود التكرار فالموظف يقرا «حد تاني عدّل السجل».
    if(expenseActorForbidden(e))throw new ApiError('forbidden','expense write requires owner, admin or accountant','expense_writer_not_permitted');
    if(!expenseConflict(e))throw e;const winner=await firstByKey(ctx.db,key);if(winner){await expenseWriteAuth(ctx);return replayCreate(winner,f,ctx.tx.actor);}return conflict('expense changed','record_changed');}
  return {expense_id:id,version:1};
}
/** QA-I33: a confirmed expense is not a "changed draft" — name the real path (void with a reason). */
function expenseNotDraft(e:ExpenseState|null,version:number):never{
  if(e?.status==='confirmed')return conflict('confirmed expense can only be voided with a reason','invalid_state');
  if(e?.status==='voided')return conflict('voided expense is final','invalid_state');
  if(e?.status==='cancelled')return conflict('expense already cancelled','invalid_state');
  // Literal call: expense-conflict-source.test.tsx pins this exact message in this file.
  return conflict('expense draft changed','record_changed');
}
export async function reviseExpense(ctx:Ctx,input:unknown){
  // تعديل المسودة صلاحية كتابة مصروف مش إدارة دفتر (قرار 9 ديسمبر 2026، خلية ٧): المحاسب بيعدّل مسودة، والمرحّل بيتقفل.
  const actor=await expenseWriteAuth(ctx),v=fields(input,['expense_id','expected_version','expense']),id=sourceId(v.expense_id),version=expenseVersion(v.expected_version),f=expenseFacts(ctx,v.expense),e=await expenseState(ctx.db,id);
  if(!e||e.status!=='draft'||e.version!==version)return expenseNotDraft(e,version);
  await expenseCategory(ctx,f.category_code);if(sameFacts(e,f))return {expense_id:id,version};
  const stored=newExpenseFacts(f,id,true);if(sameFacts(e,stored))return {expense_id:id,version};
  guardActor(ctx,actor);guardExpense(ctx,e);stageExpenseHistory(ctx,id,version+1,'draft',stored,null,null,null,null,false,e);await commitExpense(ctx);return {expense_id:id,version:version+1};
}
export async function cancelExpense(ctx:Ctx,input:unknown){
  // إلغاء مسودة = نفس سياسة تعديل المسودة (قرار ٩ ديسمبر ٢٠٢٦). المصروف المرحّل يفضل على ledgerAuth (مالك/أدمن).
  const v=fields(input,['expense_id','expected_version','reason_code']),id=sourceId(v.expense_id),version=expenseVersion(v.expected_version),why=code(v.reason_code),e=await expenseState(ctx.db,id);
  const actor=await expenseWriteAuth(ctx);
  // إعادة نفس طلب الإلغاء بعد نجاحه بترجّع نفس النتيجة — قبل التصعيد لـledgerAuth، وإلا المحاسب اللي ألغى
  // مسودته بنجاح ياخد 403 على إعادة المحاولة ويفتكر إن الإلغاء فشل (قرار ٩ ديسمبر ٢٠٢٦).
  if(e?.status==='cancelled'&&e.version===version+1&&e.reason_code===why)return {expense_id:id,version:e.version};
  if(!e||e.status!=='draft')await ledgerAuth(ctx);
  if(!e||e.status!=='draft'||e.version!==version)return expenseNotDraft(e,version);
  requireAccountingReason('expense_cancel',why);
  guardActor(ctx,actor);guardExpense(ctx,e);stageExpenseHistory(ctx,id,version+1,'cancelled',e,null,null,null,why,false,e);await commitExpense(ctx);return {expense_id:id,version:version+1};
}
export async function expensePaid(db:D1Database,id:string){
  const p=await db.prepare('SELECT COALESCE(SUM(amount),0) AS amount FROM expense_payments WHERE expense_id=?1').bind(id).first<{amount:number}>();
  const n=p?.amount??0;if(!Number.isSafeInteger(n)||n<0)return conflict('invalid expense payment total','invalid_state');return n;
}
export function guardExpensePaid(ctx:Ctx,id:string,n:number){ctx.tx.assert('SELECT 1 WHERE (SELECT COALESCE(SUM(amount),0) FROM expense_payments WHERE expense_id=?1)=?2',[id,n]);}
export function expensePaymentInput(ctx:Ctx,input:unknown){
  const v=fields(input,['expense_id','currency','amount','payment_date','idempotency_key']);
  return {expense_id:sourceId(v.expense_id),currency:currency(v.currency),amount:amount(v.amount),payment_date:expenseDay(ctx,v.payment_date),idempotency_key:v.idempotency_key};
}
export function visibleExpenseState(e:ExpenseState):ExpenseState{return {...e,...safeExpenseMetadata(e,e.expense_id),reason_code:historyReason('expense',e.status,e.reason_code)};}
export async function readExpenseDraft(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx);const e=await expenseState(ctx.db,sourceId(input));if(!e)return conflict('expense unavailable','invalid_state');return visibleExpenseState(e);
}
