// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Money logic reviewed by ChatGPT only, not an independent human review.
// Draft-only staff backend; teacher payroll remains unchanged. No journal or settlement operation.
import type { Currency } from '../../contracts/types';
import { REASON_TEXT } from '../../shared/reason-text';
import { ulid } from '../../shared/ulid';
import type { Ctx } from './service';
import { ApiError } from '../../contracts/api';
import { fields,sourceId,code,date,label,guardActor,ledgerConflict } from './ledger-common';
import { amount,currency,correctionKey } from './correction-common';
import { payrollDay,payrollVersion } from './payroll';
import { expenseCategory } from './expenses';
import { requireAccountingReason,historyReason } from './accounting-reasons';
import { invalid,conflict } from './validation';
import { payrollAllowed } from '../../contracts/payroll-access';
import { effectiveScope } from '../../contracts/effective-grants';

// قرارات المنسق (رِلي 3:21:01 م): بند 4 — نطاق مستقل payroll.* بدل billing.recordPayment؛ بند 2 — الأدمن مسودة بس (إنشاء/تعديل/إلغاء/قراءة)، والاعتماد/العكس/الصرف للمالك والمحاسب في م230.
// قرار المنسق 3:26:36 م: م230 يمشي بالمالك بس للاعتماد/العكس/الصرف — دور «accountant» مش موجود في ROLES وإضافته مؤجلة لصف م233 لحد وجود محاسب فعلي.
function staffScope(ctx:Ctx,permission:'payroll.read'|'payroll.manage'){if(ctx.auth.permission!==permission||ctx.auth.scope!=='all')throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');}
async function staffPayrollWrite(ctx:Ctx){
  staffScope(ctx,'payroll.manage');
  const p=ctx.auth.principal;
  if(p.kind!=='user'||!payrollAllowed('manage',p.role,q=>effectiveScope(p,q))||ctx.tx.actor!=='user:'+p.userId)throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  const args=[p.userId,p.role];
  if(!await ctx.db.prepare("SELECT 1 FROM users WHERE id=?1 AND role=?2 AND active=1 AND deleted_at IS NULL").bind(...args).first())throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  return args;
}
async function staffPayrollRead(ctx:Ctx){
  staffScope(ctx,'payroll.read');
  const p=ctx.auth.principal;
  if(p.kind!=='user'||!payrollAllowed('read',p.role,q=>effectiveScope(p,q)))throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
}
// 0068 (قرار المنسق 3:34:20 م): نوع الاستحقاق — حصص/مرتب ثابت/عمولة/مكافأة. التصنيف بيتحدد من (القسم، pay_type) عبر staff_pay_categories.
export const STAFF_PAY_TYPES=['sessions','fixed_salary','commission','bonus'] as const;
export type StaffPayType=typeof STAFF_PAY_TYPES[number];
const payType=(v:unknown):StaffPayType=>{if(typeof v!=='string'||!(STAFF_PAY_TYPES as readonly string[]).includes(v))return invalid('invalid staff payroll pay type');return v as StaffPayType;};
export interface StaffPayrollInput{staff_member_id:string;pay_type:StaffPayType;currency:Currency;amount:number;period_start:string;period_end:string;source_ref:string|null}
interface Membership{staff_member_version:number;department_code:string;department_version:number;counts_as_acquisition_cost:number;category_code:string}
export type StaffPayrollFacts=StaffPayrollInput&Membership;
export interface StaffPayrollState extends StaffPayrollFacts{id:string;payroll_id:string;version:number;status:'draft'|'cancelled'|'confirmed'|'voided';journal_id:string|null;category_version_id:string|null;posting_date:string|null;reason_code:string|null;created_at:string;created_by:string;confirmed_at:string|null;confirmed_by:string|null;sole_owner_exception:number|null}
const INPUT=['staff_member_id','pay_type','currency','amount','period_start','period_end','source_ref'] as const;
const CONFIG=['staff_member_version','department_code','department_version','counts_as_acquisition_cost','category_code'] as const;
const STATE='SELECT * FROM staff_payroll_state WHERE payroll_id=?1';
export const staffPayrollState=(db:D1Database,id:string)=>db.prepare(STATE).bind(id).first<StaffPayrollState>();
// تسمية العضو والقسم للعرض، في مكان واحد: القايمة والتفاصيل بيقروا نفس التعبير، فالعميل عمره ما بيشوف
// كود قسم ('administration') ولا معرّف عامل خام — ولا واحد من الاتنين بيتحسب في الواجهة.
export interface StaffPayrollLabels{member_label:string|null;department_label:string|null}
const LABELS=`CASE WHEN m.anonymized_at IS NOT NULL THEN NULL WHEN u.name IS NOT NULL THEN u.name ELSE m.display_label END AS member_label, d.label_ar AS department_label`;
const LABEL_JOINS=`JOIN staff_members m ON m.id=s.staff_member_id LEFT JOIN users u ON u.id=m.user_id AND u.deleted_at IS NULL LEFT JOIN departments d ON d.code=s.department_code`;
/** صف واحد بالتسميات — نفس الشكل اللي القايمة بترجعه، عشان التفاصيل والقايمة مايختلفوش أبدًا. */
export const staffPayrollRowWithLabels=(db:D1Database,id:string)=>db.prepare(`SELECT s.*, ${LABELS} FROM staff_payroll_state s ${LABEL_JOINS} WHERE s.payroll_id=?1`).bind(id).first<StaffPayrollState&StaffPayrollLabels>();
const firstByKey=(db:D1Database,key:string)=>db.prepare('SELECT h.* FROM staff_payroll_documents d JOIN staff_payroll_history h ON h.payroll_id=d.id AND h.version=1 WHERE d.idempotency_key_hash=?1').bind(key).first<StaffPayrollState>();
const isConflict=(e:unknown)=>ledgerConflict(e)||/billing_staff_payroll_(conflict|immutable)|UNIQUE constraint failed: staff_payroll_/i.test(String(e));
async function commit(ctx:Ctx){try{await ctx.tx.commit();}catch(e){if(isConflict(e))return conflict('staff payroll changed; reload');throw e;}}
function input(ctx:Ctx,raw:unknown):StaffPayrollInput{
  // source_ref اختياري (كودكس 1): بيتملى null لو غايب عشان يفضل الشكل ثابت للتكرار والمقارنة.
  const o=raw!==null&&typeof raw==='object'&&!Array.isArray(raw)?{...(raw as Record<string,unknown>)}:raw;
  if(o!==null&&typeof o==='object'&&!Object.prototype.hasOwnProperty.call(o,'source_ref'))(o as Record<string,unknown>).source_ref=null;
  const v=fields(o,INPUT),period_start=date(v.period_start),period_end=payrollDay(ctx,v.period_end);
  if(period_start>period_end||period_start.slice(0,7)!==period_end.slice(0,7))return invalid('invalid staff payroll month');
  const source_ref=v.source_ref===null?null:label(v.source_ref);
  return {staff_member_id:sourceId(v.staff_member_id),pay_type:payType(v.pay_type),currency:currency(v.currency),amount:amount(v.amount),period_start,period_end,source_ref};
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Department and category are derived from the canonical staff identity, not supplied by the client.
const MEMBER="SELECT s.version AS staff_member_version,d.code AS department_code,d.version AS department_version,d.counts_as_acquisition_cost,pc.category_code AS category_code FROM staff_members s JOIN departments d ON d.code=s.department_code JOIN staff_pay_categories pc ON pc.department_code=d.code AND pc.pay_type=?2 WHERE s.id=?1 AND s.anonymized_at IS NULL AND s.teacher_id IS NULL AND d.payroll_backend='staff' AND d.active=1 AND (s.user_id IS NULL OR EXISTS(SELECT 1 FROM users u WHERE u.id=s.user_id AND u.deleted_at IS NULL)) AND NOT EXISTS(SELECT 1 FROM teachers t WHERE t.user_id=s.user_id AND t.deleted_at IS NULL)";
// دوت (رِلي المنسق 4:11:23 م): مرجع المصدر مش نص حر — لازم دفعة أو فاتورة حقيقية بنفس العملة، وبيتراجع عند الكوميت.
const SOURCE_OK="SELECT 1 FROM payments p WHERE p.id=?1 AND p.kind='payment' AND p.currency=?2 AND p.deleted_at IS NULL UNION ALL SELECT 1 FROM invoices i WHERE i.id=?1 AND i.currency=?2 AND i.deleted_at IS NULL";
async function guardSourceRef(ctx:Ctx,v:StaffPayrollInput):Promise<void>{
  if(v.source_ref===null)return;
  if(!await ctx.db.prepare(SOURCE_OK).bind(v.source_ref,v.currency).first())return conflict('staff payroll source unavailable');
  ctx.tx.assert('SELECT 1 FROM ('+SOURCE_OK+')',[v.source_ref,v.currency], 'staff_payroll_changed');
}
async function resolveFacts(ctx:Ctx,v:StaffPayrollInput):Promise<StaffPayrollFacts>{
  await guardSourceRef(ctx,v);
  const m=await ctx.db.prepare(MEMBER).bind(v.staff_member_id,v.pay_type).first<Membership>();if(!m)return conflict('staff payroll member unavailable');
  const category=await expenseCategory(ctx,m.category_code);
  if(['ads','teacher_pay'].includes(m.category_code)||!await ctx.db.prepare("SELECT 1 FROM ledger_accounts WHERE id=?1 AND code NOT IN ('ads','teacher_pay')").bind(category.account_id).first())return conflict('staff payroll category unavailable');
  ctx.tx.assert('SELECT 1 FROM ('+MEMBER+') WHERE staff_member_version=?3 AND department_code=?4 AND department_version=?5 AND counts_as_acquisition_cost=?6 AND category_code=?7',[v.staff_member_id,v.pay_type,...CONFIG.map(k=>m[k])], 'staff_payroll_changed');
  return {...v,...m};
}
// Design §3 and teacher 0043:93–96/payroll-ledger.ts:42–45: for staff reserve open drafts too, without altering teachers.
// مراجعة جيميناي 7 (رِلي المنسق 3:39:47 م): التداخل على sessions/fixed_salary بس، وصفوف NULL القديمة wildcard. bonus/commission: idempotency + منع التكرار الدقيق.
// كودكس 2 (رِلي المنسق 3:59:22 م): wildcard الـNULL القديم على sessions/fixed_salary بس — مفيش حاجة بتمنع تعدد المكافآت/العمولات غير منع التكرار الدقيق.
const OVERLAP="SELECT 1 FROM staff_payroll_state WHERE staff_member_id=?1 AND payroll_id<>?2 AND status IN ('draft','confirmed') AND period_start<=?3 AND period_end>=?4 AND ?5 IN ('sessions','fixed_salary') AND (pay_type IS NULL OR pay_type=?5)";
// كودكس 1: التكرار الدقيق بالعملة ومرجع المصدر (NULL-safe IS) — عمولتين بنفس القيمة من دفعتين مختلفتين مسموحين.
const EXACT_DUP="SELECT 1 FROM staff_payroll_state WHERE staff_member_id=?1 AND payroll_id<>?2 AND status IN ('draft','confirmed') AND pay_type=?3 AND period_start=?4 AND period_end=?5 AND amount=?6 AND currency=?7 AND source_ref IS ?8";
const SOURCE_DUP="SELECT 1 FROM staff_payroll_state WHERE staff_member_id=?1 AND payroll_id<>?2 AND status IN ('draft','confirmed') AND pay_type=?3 AND source_ref IS ?4";
async function guardOverlap(ctx:Ctx,id:string,f:StaffPayrollInput){
  const args=[f.staff_member_id,id,f.period_end,f.period_start,f.pay_type];
  if(await ctx.db.prepare(OVERLAP).bind(...args).first())return conflict('staff payroll period overlaps open document');
  ctx.tx.assert('SELECT 1 WHERE NOT EXISTS('+OVERLAP+')',args, 'staff_payroll_changed');
  if(f.pay_type==='bonus'||f.pay_type==='commission'){
    const dupArgs=[f.staff_member_id,id,f.pay_type,f.period_start,f.period_end,f.amount,f.currency,f.source_ref??null];
    if(await ctx.db.prepare(EXACT_DUP).bind(...dupArgs).first())return conflict('staff payroll duplicates an open document');
    ctx.tx.assert('SELECT 1 WHERE NOT EXISTS('+EXACT_DUP+')',dupArgs, 'staff_payroll_changed');
    // دوت (رِلي المنسق 4:11:23 م): نفس المصدر الحقيقي ميتدفعش عليه استحقاقين لنفس العضو ونفس النوع، حتى لو المبلغ أو الفترة مختلفين.
    if(f.source_ref!==null){
      const srcArgs=[f.staff_member_id,id,f.pay_type,f.source_ref];
      if(await ctx.db.prepare(SOURCE_DUP).bind(...srcArgs).first())return conflict('staff payroll source already earned');
      ctx.tx.assert('SELECT 1 WHERE NOT EXISTS('+SOURCE_DUP+')',srcArgs, 'staff_payroll_changed');
    }
  }
}
function guardState(ctx:Ctx,e:StaffPayrollState){ctx.tx.assert('SELECT 1 FROM staff_payroll_state WHERE payroll_id=?1 AND id=?2 AND version=?3 AND status=?4',[e.payroll_id,e.id,e.version,e.status], 'staff_payroll_changed');}
function stageHistory(ctx:Ctx,id:string,version:number,status:'draft'|'cancelled',f:StaffPayrollFacts,reason:string|null=null){
  if(!Number.isSafeInteger(version)||version<1)return conflict('staff payroll version exhausted');
  const h=ulid();
  ctx.tx.run('INSERT INTO staff_payroll_history(id,payroll_id,version,status,staff_member_id,staff_member_version,department_code,department_version,counts_as_acquisition_cost,category_code,pay_type,currency,amount,period_start,period_end,source_ref,reason_code,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19)',
    [h,id,version,status,f.staff_member_id,f.staff_member_version,f.department_code,f.department_version,f.counts_as_acquisition_cost,f.category_code,f.pay_type,f.currency,f.amount,f.period_start,f.period_end,f.source_ref,reason,ctx.now.toISOString(),ctx.tx.actor],
    {entity:'staff_payroll_history',entityId:h,action:status,after:{payroll_id:id,version,status,category_code:f.category_code,pay_type:f.pay_type,currency:f.currency,amount:f.amount,period_start:f.period_start,period_end:f.period_end,reason_code:reason}});
}
function replay(e:StaffPayrollState,v:StaffPayrollInput,actor:string){
  if(e.created_by!==actor||!INPUT.every(k=>e[k]===v[k]))return conflict('staff payroll replay differs');return {payroll_id:e.payroll_id,version:1};
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export async function createStaffPayroll(ctx:Ctx,raw:unknown){
  const actor=await staffPayrollWrite(ctx),v=fields(raw,['payroll','idempotency_key']),f=input(ctx,v.payroll),key=await correctionKey('staff_payroll',v.idempotency_key),old=await firstByKey(ctx.db,key);
  if(old)return replay(old,f,ctx.tx.actor);
  const id=ulid(),resolved=await resolveFacts(ctx,f);await guardOverlap(ctx,id,f);guardActor(ctx,actor);
  ctx.tx.run('INSERT INTO staff_payroll_documents(id,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,?3,?4)',[id,key,ctx.now.toISOString(),ctx.tx.actor],{entity:'staff_payroll_documents',entityId:id,action:'create',after:{currency:f.currency,amount:f.amount}});
  stageHistory(ctx,id,1,'draft',resolved);
  try{await ctx.tx.commit();}catch(e){if(!isConflict(e))throw e;const winner=await firstByKey(ctx.db,key);if(winner){await staffPayrollWrite(ctx);return replay(winner,f,ctx.tx.actor);}return conflict('staff payroll changed; reload');}
  return {payroll_id:id,version:1};
}
export async function reviseStaffPayroll(ctx:Ctx,raw:unknown){
  const actor=await staffPayrollWrite(ctx),v=fields(raw,['payroll_id','expected_version','payroll']),id=sourceId(v.payroll_id),n=payrollVersion(v.expected_version),f=input(ctx,v.payroll),e=await staffPayrollState(ctx.db,id);
  if(!e||e.status!=='draft'||e.version!==n||e.staff_member_id!==f.staff_member_id)return conflict('staff payroll draft changed');
  const resolved=await resolveFacts(ctx,f);await guardOverlap(ctx,id,f);
  if([...INPUT,...CONFIG].every(k=>e[k]===resolved[k]))return {payroll_id:id,version:n};
  guardActor(ctx,actor);guardState(ctx,e);stageHistory(ctx,id,n+1,'draft',resolved);await commit(ctx);return {payroll_id:id,version:n+1};
}
export async function cancelStaffPayroll(ctx:Ctx,raw:unknown){
  const actor=await staffPayrollWrite(ctx),v=fields(raw,['payroll_id','expected_version','reason_code']),id=sourceId(v.payroll_id),n=payrollVersion(v.expected_version),reason=code(v.reason_code),e=await staffPayrollState(ctx.db,id);
  requireAccountingReason('payroll_cancel',reason);
  if(e?.status==='cancelled'&&e.version===n+1&&e.reason_code===reason)return {payroll_id:id,version:e.version};
  if(!e||e.status!=='draft'||e.version!==n)return conflict('staff payroll draft changed');
  guardActor(ctx,actor);guardState(ctx,e);stageHistory(ctx,id,n+1,'cancelled',e,reason);await commit(ctx);return {payroll_id:id,version:n+1};
}
export async function readStaffPayrollDraft(ctx:Ctx,id:unknown){
  await staffPayrollRead(ctx);const e=await staffPayrollState(ctx.db,sourceId(id));if(!e)return conflict('staff payroll unavailable');return {...e,reason_code:historyReason('payroll',e.status,e.reason_code)};
}

export interface StaffPayrollRow extends StaffPayrollState,StaffPayrollLabels{}
// م229: قائمة المسودات/الحالات بالشهر والقسم مع تسمية العضو (مخفي الهوية ← NULL ← «مخفي بطلب صاحبه» في الواجهة).
export async function listStaffPayroll(ctx:Ctx,raw:unknown){
  await staffPayrollRead(ctx);
  const v=(raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{}) as Record<string,unknown>;
  const unknownField=Object.keys(v).find(k=>!['limit','cursor','month','department'].includes(k));
  if(unknownField)return invalid('invalid staff payroll query');
  // قيم HTTP بتيجي مصفوفات نصوص من noQuery؛ مستوى الخدمة بيبعت قيم مباشرة — بنوحّد الاتنين.
  const one=(x:unknown)=>Array.isArray(x)?x[0]:x;
  let limit=50;
  if(v.limit!==undefined){const s=String(one(v.limit));if(!/^[1-9][0-9]{0,2}$/.test(s)||Number(s)>100)return invalid('invalid staff payroll limit');limit=Number(s);}
  const where:string[]=[],args:unknown[]=[];
  if(v.month!==undefined){const m=one(v.month);if(typeof m!=='string'||!/^\d{4}-\d{2}$/.test(m))return invalid('invalid staff payroll month');where.push("substr(s.period_start,1,7)=?");args.push(m);}
  if(v.department!==undefined){where.push('s.department_code=?');args.push(code(one(v.department)));}
  if(v.cursor!==undefined){where.push('s.payroll_id<?');args.push(sourceId(one(v.cursor)));}
  const r=await ctx.db.prepare(`SELECT s.*, ${LABELS} FROM staff_payroll_state s ${LABEL_JOINS} ${where.length?'WHERE '+where.join(' AND '):''} ORDER BY s.payroll_id DESC LIMIT ?`).bind(...args,limit+1).all<StaffPayrollRow>();
  const page=r.results.slice(0,limit);
  return {payrolls:page.map(e=>({...e,reason_code:historyReason('payroll',e.status,e.reason_code)})),next_cursor:r.results.length>limit?page[page.length-1]!.payroll_id:null};
}
