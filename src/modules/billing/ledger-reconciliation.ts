import { ApiError } from '../../contracts/api';
// Phase B: read-only reconciliation and one-document bounded backfill. Unconfirmed, owner to confirm.
import type { Ctx } from './service';
import { CURRENCIES,type Currency } from '../../contracts/types';
import { effectiveScope } from '../../contracts/effective-grants';
import { adSpendAllowed } from '../../contracts/ad-spend-access';
import { invalid,conflict } from './validation';
import { fields,fieldsOptional,sourceId,ledgerAuth,ledgerHealthAuth,guardActor,ledgerConflict,paymentIdFrom } from './ledger-common';
import { LEGACY_SOURCE_LABEL,legacyType,sourceEnabled,sourceIssues,stageLegacy,type LegacyIssue } from './ledger-legacy';
import { ledgerSourceOff } from '../../shared/reason-text';
import { ulid } from '../../shared/ulid';
import { periodScopeSql,DOCUMENT_REF_SQL,plannedRecompute,recomputeStatements,markRecomputed } from './reconciliation-issues-store';
import { acceptanceCode,acceptanceReasonProblem,ISSUE_CODES } from '../../shared/reconciliation-codes';
export { ISSUE_CODES };
import { DOCUMENT_DAY } from './ledger-issue-day';
import { backfillAdSpend } from './ad-spend-ledger';

// D1's compound SELECT limit: do not UNION these views in SQL.
export const RECONCILIATION_VIEWS=["ledger_legacy_issues","ledger_credit_note_issues","ledger_payment_reversal_issues","ledger_payment_reversal_original_issues","ledger_credit_application_issues","ledger_credit_ledger_issues","ledger_ad_spend_issues","ledger_ad_spend_observation_issues","ledger_expense_issues","ledger_expense_payment_issues","ledger_payroll_accrual_issues","ledger_payroll_payment_issues","refund_cancellation_issues"] as const;
// قرار المنسق ٧ ديسمبر ٢٠٢٦: الستة الجديدة من تقسيم amount_mismatch (ميجريشن 0192). الكود القديم باقي
// عشان الصفوف المقبولة قبله والأكواد اللي لسه بتتكتب من views تانية.
const encoder=new TextEncoder();
function binaryCompare(a:string,b:string){
  if(a===b)return 0;
  const x=encoder.encode(a),y=encoder.encode(b);
  for(let i=0;i<Math.min(x.length,y.length);i++){const d=x[i]!-y[i]!;if(d)return d;}
  return x.length-y.length;
}
function cursor(v:unknown):LegacyIssue{
  const c=fields(v,['source_type','source_id','issue']);
  if(typeof c.source_type!=='string'||!/^[a-z0-9_]{1,64}$/.test(c.source_type)||typeof c.source_id!=='string'||c.source_id.length>256||!ISSUE_CODES.includes(c.issue as LegacyIssue['issue']))return invalid('invalid reconciliation cursor');
  return {source_type:c.source_type,source_id:c.source_id,issue:c.issue as LegacyIssue['issue']};
}
/** All documents, even disabled/historical/done events; no mutation and no data outside opaque IDs/reason codes.
 * Cursor is a live view, not a stable snapshot across requests. Re-run from start before closure.
 */
/** صف بند المطابقة زي ما بيوصل للشاشة: كود المصدر والمعرّف الداخلي، ومعاه مرجع المستند المقروء لو ليه رقم. */
export interface IssueRow extends LegacyIssue{document_ref:string|null;document_day:string|null;journal_posting_date:string|null}
export async function reconcileLedger(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx,false,false,true);
  // قرار ٧ ديسمبر ٢٠٢٦: نفس الفلتر الواحد — الشاشة اللي بتعرض شهر معيّن لازم تعرض بنود الشهر ده بس.
  // `period` اختياري: من غيره القايمة كل الداتا (شاشة المطابقة العامة).
  const v=fieldsOptional(input,['limit','after'],['period']),limit=v.limit,after=v.after===null?null:cursor(v.after),period=v.period??null;
  if(typeof limit!=='number'||!Number.isSafeInteger(limit)||limit<1||limit>100)return invalid('reconciliation limit must be 1–100');
  // قرار الأب ٧ ديسمبر ٢٠٢٦ (ب): القايمة بتقرا من جدول `reconciliation_issues` باستعلام واحد بدل ١٣ رحلة D1.
  // قرار الأب ٧ ديسمبر ٢٠٢٦ (بعد مراجعة الـdiff): **القراءة مبقتش بتكتب**. إعادة الحساب بقت فعل صريح
  // (`recomputeReconciliation`) وcron كل ٥ دقايق هو التحديث التلقائي الوحيد، وقفل الفترة بيعيد الحساب ويقارن قبل ما يقفل.
  // نفس الفلتر والترتيب بالحرف: المقبول مستبعَد، والترتيب (source_type, source_id, issue) — TEXT بيتقارن بايت ببايت.
  // تاريخ المستند وتاريخ ترحيل قيده بيتقروا مع الصف عشان سبب `posting_date_mismatch` يقول التاريخين بالعربي
  // بدل «القيد مش مطابق للمستند» على قيد سليم. `DOCUMENT_DAY` هو نفس تعبير يوم البند — مصدر واحد.
  const rows=await ctx.db.prepare(`SELECT source_type,source_id,issue,${DOCUMENT_REF_SQL} AS document_ref,${DOCUMENT_DAY} AS document_day,
    (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id AND j.status='posted') AS journal_posting_date FROM reconciliation_issues i
    WHERE accepted=0 AND (?1 IS NULL OR (source_type,source_id,issue)>(?1,?2,?3)) AND (?5 IS NULL OR ${periodScopeSql('?5')})
    ORDER BY source_type,source_id,issue LIMIT ?4`)
    .bind(after?.source_type??null,after?.source_id??null,after?.issue??null,limit+1,period).all<IssueRow>();
  const page=(rows.results??[]) as IssueRow[];
  const issues=page.slice(0,limit);
  // المؤشر بيتفلتر بالحقول التلاتة بس: `cursor()` بيرفض أي حقل زيادة، و`document_ref` حقل عرض مش هوية.
  const last=page.length>limit?issues[issues.length-1]!:null;
  return {issues,next_cursor:last?{source_type:last.source_type,source_id:last.source_id,issue:last.issue}:null};
}
/** إعادة حساب بنود المطابقة — فعل صريح، owner/admin، مسجّل باسم صاحبه، وبيرجّع الفرق.
 *  التجميد على **الرقم** مش على الصفوف: رقم الفترة المقفولة هو `issue_count_at_close` المتجمّد في صف الإقفال،
 *  والجدول المشتق بيفضل صادق — عشان بند اتحلّ بترحيل معتمد بعد الإقفال ما يفضلش ظاهر «ناقص» للأبد. */
export async function recomputeReconciliation(ctx:Ctx){
  const args=await ledgerAuth(ctx);
  // الحساب برّه الترانزاكشن، والكتابة كلها (إعادة الحساب + صف التدقيق) في batch واحد = معاملة واحدة.
  // إعادة حساب من غير أثر في السجل أسوأ من إعادة حساب فشلت، فإما الاتنين أو ولا حاجة.
  // قياس ٧ ديسمبر ٢٠٢٦ (كور واحد، D1 محلي): ٥٠١ دفعة = ١١١ مللي، ٢٥٠١ دفعة = ٥٤٦ مللي (≈٠.٢٢ مللي لكل دفعة)،
  // وقراءة الصفحة بعدها ١٥ مللي. الحد المتفق عليه: لو الأرقام وصلت ١٠٠٠٠ دفعة والزمن عدّى ٢ ثانية، نرجع لإعادة
  // حساب الدلتا بدل الكاملة. القياس حقيقة مسجّلة، مش عتبة بنقرر بيها دلوقتي.
  const diff=await plannedRecompute(ctx.db),at=ctx.now.toISOString();
  const audit=ctx.db.prepare(`INSERT INTO audit_log (id,user_id,actor,entity,entity_id,action,before_json,after_json,request_id,at,reason)
    VALUES(?1,?2,?3,'reconciliation_issues','all','recompute',?4,?5,NULL,?6,?7)`)
    .bind(ulid(),args[0],'user:'+args[0],JSON.stringify({issues:diff.before}),JSON.stringify({issues:diff.after,added:diff.added,removed:diff.removed}),at,'إعادة حساب بنود المطابقة');
  await ctx.db.batch([...recomputeStatements(ctx.db),audit]);
  // الختم بعد الحساب: البصمة/نسخة الاشتقاق بيتحفظوا عشان الـcron ميعيدهاش، وسطر «آخر إعادة حساب» يقول وقته هو.
  await markRecomputed(ctx.db,ctx.now);
  return {...diff,at};
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Advisory all-time health counts, not a replacement for reconciliation or period close.
// Count posted journals individually; count live payments and cumulative same-currency over-refunds per payment.
// No observed journal/payment rows for a currency means unknown; SUM over no rows returns null.
// Count each live payment with a mismatched linked refund once, attributed to the payment currency; no FX or amount comparison.
export async function readLedgerHealth(ctx:Ctx){
  await ledgerHealthAuth(ctx);
  type Counts={currency:Currency;unbalanced_journal_entries:number|null;payments_without_allocation:number|null;payments_with_excess_refunds:number|null;payments_with_currency_mismatched_refunds:number|null};
  const rows=(await ctx.db.prepare(`SELECT c.currency,
    (SELECT SUM(CASE WHEN EXISTS(SELECT 1 FROM journal_lines l WHERE l.entry_id=j.id AND l.currency<>j.currency)
      OR NOT EXISTS(SELECT 1 FROM journal_lines l WHERE l.entry_id=j.id AND l.currency=j.currency GROUP BY l.currency HAVING SUM(l.debit)=SUM(l.credit) AND SUM(l.debit)>0) THEN 1 ELSE 0 END)
      FROM journal_entries j WHERE j.currency=c.currency AND j.status='posted') AS unbalanced_journal_entries,
    (SELECT SUM(CASE WHEN NOT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.payment_id=p.id AND a.currency=p.currency AND a.deleted_at IS NULL) THEN 1 ELSE 0 END)
      FROM payments p WHERE p.currency=c.currency AND p.kind='payment' AND p.deleted_at IS NULL) AS payments_without_allocation,
    (SELECT SUM(CASE WHEN (SELECT SUM(r.amount) FROM refunds r WHERE r.payment_id=p.id AND r.currency=p.currency AND (NOT EXISTS(SELECT 1 FROM refund_cancellation_receipts x WHERE x.refund_id=r.id) OR (r.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM credit_lot_restores z WHERE z.refund_id=r.id))))>p.amount THEN 1 ELSE 0 END)
      FROM payments p WHERE p.currency=c.currency AND p.kind='payment' AND p.deleted_at IS NULL) AS payments_with_excess_refunds,
    (SELECT SUM(CASE WHEN EXISTS(SELECT 1 FROM refunds r WHERE r.payment_id=p.id AND r.currency<>p.currency AND (NOT EXISTS(SELECT 1 FROM refund_cancellation_receipts x WHERE x.refund_id=r.id) OR (r.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM credit_lot_restores z WHERE z.refund_id=r.id)))) THEN 1 ELSE 0 END)
      FROM payments p WHERE p.currency=c.currency AND p.kind='payment' AND p.deleted_at IS NULL) AS payments_with_currency_mismatched_refunds
    FROM (${CURRENCIES.map((_,i)=>'SELECT ?'+(i+1)+' AS currency').join(' UNION ALL ')}) c`).bind(...CURRENCIES).all<Counts>()).results;
  return {by_currency:Object.fromEntries(CURRENCIES.map(currency=>{
    const row=rows.find(r=>r.currency===currency);
    return [currency,{unbalanced_journal_entries:row?.unbalanced_journal_entries??null,payments_without_allocation:row?.payments_without_allocation??null,payments_with_excess_refunds:row?.payments_with_excess_refunds??null,payments_with_currency_mismatched_refunds:row?.payments_with_currency_mismatched_refunds??null}];
  }))};
}

/** قراءة سجل التأجيل لمستند واحد: إثبات زحزحة قيد الفاتورة أو تأجيل الدفعة/المرتجع.
 * قراءة بس — مفيش أي كتابة. ده اللي المحقق بيفتحه لما يشوف فرق تاريخ: الواقعة نفسها، مش حالة القفل الحالية. */
export async function readPostingDeferrals(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx);
  const v=fields(input,['source_type','source_id']),type=v.source_type,id=sourceId(v.source_id);
  const table=type==='payment'?'payment_posting_deferrals':type==='refund'?'refund_posting_deferrals':type==='invoice'?'invoice_posting_deferrals':null;
  if(table===null)return invalid('unsupported deferral source type');
  const key=type==='payment'?'payment_id':type==='refund'?'refund_id':'invoice_id';
  // backfill=1 معناه صف اتسجل مرة واحدة وقت الهجرة (مش وقت الترحيل) — لازم يبان في العرض عشان يبقى قابل للمراجعة.
  const extra=type==='invoice'?',backfill':'';
  const deferral=await ctx.db.prepare('SELECT id,'+key+' AS source_id,journal_id,original_date,posting_date,reason_code,period_lock_action_id,created_at,created_by'+extra+' FROM '+table+' WHERE '+key+'=?1').bind(id).first<Record<string,unknown>>();
  return {source_type:type,source_id:id,deferral:deferral??null};
}

/** Retry one exact authoritative document, not arbitrary journal facts. No auto-repair of drift,
 * duplicates, orphans or unsupported legacy refund payments. A19 permits a human-authorized
 * missing payment or unlinked historical refund to be explicitly deferred; other closed sources remain blocked. Caller loops missing IDs.
 */
export async function backfillLedgerSource(ctx:Ctx,input:unknown,why?:{reason:string;owner:boolean}){
  const actor=await ledgerAuth(ctx,why?.owner===true),v=fields(input,['source_type','source_id']),type=legacyType(v.source_type),id=sourceId(v.source_id);
  if(!await sourceEnabled(ctx.db,type))return conflict(ledgerSourceOff(LEGACY_SOURCE_LABEL[type]??'اليومية'),'ledger_source_switched_off');
  guardActor(ctx,actor);
  const result=await stageLegacy(ctx,type,id,undefined,true);
  if(ctx.tx.pending===0)return result;
  if(why)ctx.tx.run('UPDATE payments SET updated_at=updated_at WHERE id=?1',[id],{entity:'ledger_backfill',entityId:id,action:'create',after:{source_type:type,reason:why.reason}});
  try{await ctx.tx.commit();}catch(e){
    if(!ledgerConflict(e)&&!/billing_(payment|refund)_deferral_conflict/i.test(String(e)))throw e;
    if((await sourceIssues(ctx.db,type,id)).length===0){
      await ledgerAuth(ctx);if(!await sourceEnabled(ctx.db,type))return conflict(ledgerSourceOff(LEGACY_SOURCE_LABEL[type]??'اليومية'),'ledger_source_switched_off');
      // A concurrent exact posting won. The immutable posted row is validated by stageLegacy's read-only replay path.
      return stageLegacy(ctx,type,id);
    }
    return conflict('القيد مش هيتسجل: فيه سجلات متعارضة على نفس المستند. راجع «المطابقة الشهرية» في «الأرصدة والتحويلات» وصلّح الفرق، وبعدها جرّب ترحيل القيد تاني.');
  }
  return result;
}

const ACCEPT_SOURCES=['invoice','payment','refund','credit_note','payment_reversal','credit_application','credit_ledger','ad_spend','ad_spend_observation','expense','expense_payment','payroll_accrual','payroll_payment','refund_cancellation','allocation'] as const;
/** قرار المنسق ٧ ديسمبر ٢٠٢٦: البنود اللي مالهاش قيد يتعاد ترحيله (amount_mismatch و invalid_source على مستند
 *  قيده مرحّل وثابت) مالهاش طريق تنزيل، وكانت بتمنع قفل كل الشهور للأبد. القبول الموثّق = تسوية بشرية بسبب
 *  إلزامي بتتسجل للأبد باسم صاحبها. البند بيفضل ظاهر في المطابقة، بس مبقاش فيتو على الإقفال.
 *  البوابة زي postMissingJournal (owner/admin) والتدقيق إلزامي. مفيش قبول جماعي ومفيش قبول لبند مش موجود.
 */
export async function acceptReconciliationIssue(ctx:Ctx,input:unknown){
  const actor=await ledgerAuth(ctx),v=fields(input,['source_type','source_id','issue','reason']);
  if(typeof v.source_type!=='string'||!ACCEPT_SOURCES.includes(v.source_type as typeof ACCEPT_SOURCES[number]))return invalid('unsupported reconciliation source type');
  const id=sourceId(v.source_id);
  if(typeof v.issue!=='string'||!ISSUE_CODES.includes(v.issue as typeof ISSUE_CODES[number]))return invalid('كود المشكلة مش من أكواد المطابقة المعروفة. حدّث الصفحة واختار البند من القايمة.','field_invalid_format','issue');
  const reason=v.reason;
  if(typeof reason!=='string'||reason.trim()!==reason||/[\x00-\x1f\x7f]/.test(reason))return invalid('سبب القبول لازم يكون نص عادي، من غير مسافات زيادة في الأول والآخر.','field_invalid_format','reason');
  // عيب ب (جيميناي 7 ديسمبر 2026): الحد كان ٣ حروف، فدخلت أسباب إنجليزية وكلام اختبار وأكواد نظام.
  // القاعدة المشتركة مع الشاشة في `shared/reconciliation-codes.ts` — نسخة واحدة.
  const reasonProblem=acceptanceReasonProblem(reason);
  if(reasonProblem)return invalid(reasonProblem,'field_invalid_format','reason');
  // بتقبل بند موجود فعلًا في المطابقة دلوقتي بس — مش رقم مكتوب بليد.
  const checks=await ctx.db.batch(RECONCILIATION_VIEWS.map(view=>ctx.db.prepare(`SELECT 1 AS found FROM ${view} WHERE source_type=?1 AND source_id=?2 AND issue=?3 LIMIT 1`).bind(v.source_type,id,v.issue)));
  if(!checks.some(r=>(r.results??[]).length>0))return conflict('reconciliation issue not found','invalid_state');
  guardActor(ctx,actor);
  // قرار الأب ٧ ديسمبر ٢٠٢٦ (0193): القبول **لكل كود دقيق**. صف 0184 مرساة واحدة للمستند (قيد CHECK عشرة أكواد
  // وUNIQUE على المستند، وممنوع يتعدّل)، والكود الدقيق بيتسجل في `ledger_reconciliation_acceptance_codes`.
  // يعني بند تاريخ مقبول مش بيغطي فرق مبلغ على نفس المستند — كل كود لازم يتقبل لوحده.
  const anchor=acceptanceCode(v.issue);
  const already=await ctx.db.prepare(`SELECT 1 AS found FROM ledger_reconciliation_acceptance_codes c
    JOIN ledger_reconciliation_acceptances a ON a.id=c.acceptance_id
    WHERE a.source_type=?1 AND a.source_id=?2 AND c.code=?3`).bind(v.source_type,id,v.issue).first<{found:number}>();
  if(already)return conflict('reconciliation issue already accepted','already_accepted');
  const at=ctx.now.toISOString();
  const anchorRow=await ctx.db.prepare('SELECT id FROM ledger_reconciliation_acceptances WHERE source_type=?1 AND source_id=?2 AND issue=?3').bind(v.source_type,id,anchor).first<{id:string}>();
  const acceptanceId=anchorRow?.id??ulid();
  if(!anchorRow)ctx.tx.run('INSERT INTO ledger_reconciliation_acceptances(id,source_type,source_id,issue,reason,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7)',[acceptanceId,v.source_type,id,anchor,reason,at,ctx.tx.actor],{entity:'ledger_reconciliation_acceptances',entityId:acceptanceId,action:'create',after:{source_type:v.source_type,source_id:id,issue:anchor,reason}});
  // 0204 (٨ ديسمبر ٢٠٢٦): السبب بقى على صف الكود نفسه، مش على المرساة بس — كل (مستند+كود) له سببه،
  // والشاشة بتعرض سبب آخر قبول لكل كود. المرساة بتفضل زي ما هي (بيانات موجودة مش بتتلمس).
  ctx.tx.run('INSERT INTO ledger_reconciliation_acceptance_codes(acceptance_id,code,reason,created_at,created_by) VALUES(?1,?2,?3,?4,?5)',[acceptanceId,v.issue,reason,at,ctx.tx.actor],{entity:'ledger_reconciliation_acceptance_codes',entityId:acceptanceId+':'+v.issue,action:'create',after:{source_type:v.source_type,source_id:id,issue:v.issue,reason}});
  // قرار أحمد 7 ديسمبر 2026 (8:41 م): القبول بيتسجل كمان **على المستند نفسه** — كده بيبان في سجل المراجعة
  // وفي شاتر الفاتورة/الدفعة، وأعمدة المستند (رقم الفاتورة/الكود) تبقى مليانة بدل ما تطلع فاضية.
  // الشهر من جدول بنود المطابقة (شهر الترحيل الفعلي لو البند اتأجل، وإلا شهر المستند) — نفس تعريف الفترة عند الإقفال.
  const issueRow=await ctx.db.prepare('SELECT COALESCE(posting_period_key,period_key) AS period FROM reconciliation_issues WHERE source_type=?1 AND source_id=?2 AND issue=?3').bind(v.source_type,id,v.issue).first<{period:string|null}>();
  const documentEntity=v.source_type==='invoice'?'invoices':v.source_type==='payment'?'payments':null;
  if(documentEntity)ctx.tx.audit({entity:documentEntity,entityId:id,action:'reconciliation_accept',after:{issue:v.issue,reason,month:issueRow?.period??null,source_type:v.source_type,source_id:id,acceptance_id:acceptanceId}});
  await ctx.tx.commit();
  return {acceptance_id:acceptanceId,source_type:v.source_type,source_id:id,issue:v.issue};
}

/** QA-I28: owner-or-admin (accountant decision Q5), audited action that posts the ledger entry a payment (or refund/invoice) is missing, for example because its source was OFF when it was recorded. Same checks as the automatic backfill; a reason is required. */
export async function postMissingJournal(ctx:Ctx,input:unknown){
  const v=fields(input,['source_type','source_id','reason']);
  if(typeof v.reason!=='string'||v.reason.trim().length<3||v.reason.length>500)return invalid('reason of 3 to 500 characters required');
  if(v.source_type==='payment')return backfillLedgerSource(ctx,{source_type:v.source_type,source_id:await paymentIdFrom(ctx,v.source_id,'source_id')},{reason:v.reason.trim(),owner:false});
  if(v.source_type==='ad_spend'){
    // Phase G: الصرف الإعلاني بيمر على سياسته في contracts/ad-spend-access حتى من المسار العام ده — مفيش باب تاني.
    // البوابة L مالك بس النهاردة، والفحص ده بيمنع إن أي توسيع مستقبلي يفتح طريق جانبى للصرف الإعلاني.
    const p=ctx.auth.principal;
    if(p.kind!=='user'||!adSpendAllowed('write',p.role,x=>effectiveScope(p,x)))throw new ApiError('forbidden','ad spend write policy required','not_permitted');
    return backfillAdSpend(ctx,v.source_id,{reason:v.reason.trim()});
  }
  return invalid('only payments and ad spend can be posted this way');
}
