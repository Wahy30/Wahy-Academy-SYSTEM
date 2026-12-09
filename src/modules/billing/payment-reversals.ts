// Phase D2: full payment correction or unallocation to credit; no external cash transfer.
import { invoiceState,mirrorInvoiceStatus } from './invoice-state';
import { CREDIT_ON_INVOICE_SQL, REVERSAL_CREDIT_BLOCK } from './credit-block';
import { ulid } from '../../shared/ulid';
import { cairoToday } from '../../shared/time';
import type { Currency } from '../../contracts/types';
import type { Ctx } from './service';
import { fields,sourceId,ledgerAuth,ledgerReadAuth,guardActor,guardDistinctConfirmer,SOLE_OWNER_SELF_APPROVAL } from './ledger-common';
import { ApiError } from '../../contracts/api';
import { conflict,invalid } from './validation';
import { invoiceRows,ASSERT_INVOICE } from './queries';
import { guardReconciledInvoice } from './invoice-issuance';
import { isPeriodLocked } from './ledger-posting';
import { currency,correctionKey,correctionConflict,stageCorrection,stageCreditEntry } from './correction-common';
type Mode='cash_correction'|'to_credit';
interface Payment{id:string;family_id:string;currency:Currency;amount:number;paid_at:string;created_by:string}
interface Allocation{id:string;invoice_id:string;amount:number;currency:Currency}
interface Reversal{id:string;payment_id:string;amount:number;currency:Currency;mode:Mode;reason_code:string;reversal_reason:string|null;idempotency_key_hash:string;created_by:string;journal_id:string;sealed:number}
const PAYMENT="SELECT p.id,p.family_id,p.currency,p.amount,p.paid_at,p.created_by FROM payments p JOIN families f ON f.id=p.family_id WHERE p.id=?1 AND p.kind='payment' AND p.deleted_at IS NULL AND f.deleted_at IS NULL AND f.merged_into_id IS NULL AND f.anonymized_at IS NULL";
const REVERSAL="SELECT r.*,EXISTS(SELECT 1 FROM payment_reversal_receipts s WHERE s.id=r.id) AS sealed FROM payment_reversals r WHERE ";
const byKey=(db:D1Database,key:string)=>db.prepare(REVERSAL+'r.idempotency_key_hash=?1').bind(key).first<Reversal>();
const byPayment=(db:D1Database,id:string)=>db.prepare(REVERSAL+'r.payment_id=?1').bind(id).first<Reversal>();
const NO_REFUNDS="SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM refunds WHERE payment_id=?1)";
const ORIGINAL="SELECT id,posting_date FROM journal_entries WHERE source_type='payment' AND source_id=?1 AND posting_kind='record' AND status='posted' AND reversal_of IS NULL";
const MANAGED="SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=?1 AND h.status='confirmed' AND NOT EXISTS(SELECT 1 FROM invoice_draft_history x WHERE x.draft_id=h.draft_id AND x.version=3)";
const NO_CORRECTIONS="SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=?1 AND h.status='confirmed') AND NOT EXISTS(SELECT 1 FROM credit_applications a WHERE a.invoice_id=?1)";
async function livePayment(ctx:Ctx,id:string,cur:Currency){const p=await ctx.db.prepare(PAYMENT).bind(id).first<Payment>();if(!p||p.currency!==cur)return conflict('payment unavailable');return p;}
async function result(db:D1Database,r:Reversal){
  const lot=await db.prepare("SELECT id FROM credit_ledger WHERE source_type='payment_reversal' AND source_id=?1 AND origin_id IS NULL").bind(r.id).first<{id:string}>();
  if(r.sealed!==1||(r.mode==='to_credit')!==!!lot)return conflict('payment reversal incomplete');
  return {payment_reversal_id:r.id,journal_id:r.journal_id,credit_lot_id:lot?.id??null};
}
function same(r:Reversal,id:string,cur:Currency,mode:Mode,why:string,written:string,key:string,actor:string){
  if(r.payment_id!==id||r.currency!==cur||r.mode!==mode||r.reason_code!==why||r.reversal_reason!==written||r.idempotency_key_hash!==key||r.created_by!==actor)return conflict('payment reversal replay differs');
}
// t21: the recorder cannot reverse their own payment. Sole-owner exception constant lives in ledger-common (OFF).
export { SOLE_OWNER_SELF_APPROVAL };
/** defer=true: stage only, the caller commits (void-with-payments uses one transaction for every reversal and the void). */
export async function reversePayment(ctx:Ctx,input:unknown,defer=false){
  const actor=await ledgerAuth(ctx,false,defer),v=fields(input,['payment_id','currency','mode','reason_code','reversal_reason','idempotency_key']),id=sourceId(v.payment_id),cur=currency(v.currency),key=await correctionKey('payment_reversal',v.idempotency_key);
  const mode=v.mode,why=v.reason_code,written=v.reversal_reason;
  // QA المحاسب (7 ديسمبر 2026): الرسالة كانت إنجليزي واحدة مش بتسمّي الحقل الناقص. بقت رسالة لكل خانة
  // باسم الحقل والقيم المسموحة، عشان اللي بيستدعي الـAPI يعرف يصلّح إيه بالظبط.
  if(mode!=='cash_correction'&&mode!=='to_credit')return invalid('خانة «نوع العكس» (mode) لازم تكون cash_correction (الدفعة متحسبش خالص) أو to_credit (المبلغ يفضل رصيد للأسرة).','field_invalid_format','mode');
  if(typeof why!=='string'||!['correction','duplicate_payment','recording_error','reallocate','other'].includes(why))return invalid('خانة «كود السبب» (reason_code) لازم تكون واحدة من: correction، duplicate_payment، recording_error، reallocate، other.','field_invalid_format','reason_code');
  if(typeof written!=='string'||written.trim().length<8)return invalid('خانة «السبب المكتوب» (reversal_reason) مطلوبة و٨ حروف على الأقل، وده اللي بيتسجل في السجل.','field_invalid_format','reversal_reason');
  const p=await livePayment(ctx,id,cur),existing=await byKey(ctx.db,key)??await byPayment(ctx.db,id);
  if(existing){same(existing,id,cur,mode,why,written.trim(),key,ctx.tx.actor);return result(ctx.db,existing);}
  // A1: the recorder must be known before any actor comparison (payments.created_by is nullable since 0022).
  if(typeof p.created_by!=='string'||!p.created_by.trim())return conflict('payment recorder unknown');
  // t21: the recorder cannot reverse their own payment. Sole-owner exception is OFF (see above).
  if(ctx.tx.actor===p.created_by){
    if(!SOLE_OWNER_SELF_APPROVAL)throw new ApiError('forbidden','مسجل السداد لا يعكسه بنفسه','recorder_cannot_reverse');
    await guardDistinctConfirmer(ctx,p.created_by,p.created_by);
  }else ctx.tx.assert("SELECT 1 FROM payments WHERE id=?1 AND created_by<>?2",[id,ctx.tx.actor], 'payment_changed');
  if(!await ctx.db.prepare(NO_REFUNDS).bind(id).first())return conflict('refunded payment cannot be reversed');
  const original=await ctx.db.prepare(ORIGINAL).bind(id).first<{id:string;posting_date:string}>();
  const dates=await ctx.db.prepare('SELECT original_date,posting_date,valid,deferred_journal_id FROM ledger_payment_posting_dates WHERE source_id=?1').bind(id).first<{original_date:string|null;posting_date:string|null;valid:number;deferred_journal_id:string|null}>();
  if(!original||!dates||dates.valid!==1||original.posting_date!==dates.posting_date||dates.deferred_journal_id!==null&&original.id!==dates.deferred_journal_id||await isPeriodLocked(ctx.db,original.posting_date))return conflict('original payment period locked or unavailable');
  // The versioned SQL calendar and runtime IANA calendar are independent. Fail closed on disagreement.
  const instant=new Date(p.paid_at);
  if(!Number.isFinite(instant.getTime())||instant.toISOString()!==p.paid_at||dates.original_date!==cairoToday(instant))return conflict('original payment period locked or unavailable');
  const checks=["SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM ledger_legacy_payment_issues WHERE source_id=?1)","SELECT 1 WHERE (SELECT COUNT(*) FROM journal_entries WHERE source_type='payment' AND source_id=?1)=1"];
  for(const q of checks){if(!await ctx.db.prepare(q).bind(id).first())return conflict('payment must reconcile before reversal');ctx.tx.assert(q,[id], 'payment_changed');}
  const allocations=(await ctx.db.prepare('SELECT id,invoice_id,amount,currency FROM payment_allocations WHERE payment_id=?1 AND deleted_at IS NULL ORDER BY id LIMIT 51').bind(id).all<Allocation>()).results;
  if(allocations.length<1||allocations.length>50||allocations.some(a=>a.currency!==cur||!Number.isSafeInteger(a.amount)||a.amount<=0)||allocations.reduce((s,a)=>s+BigInt(a.amount),0n)!==BigInt(p.amount))return conflict('payment allocation facts invalid');
  const invoices=new Map((await invoiceRows(ctx.db,allocations.map(a=>a.invoice_id))).map(i=>[i.id,i]));
  guardActor(ctx,actor);ctx.tx.assert(PAYMENT+' AND p.family_id=?2 AND p.currency=?3 AND p.amount=?4 AND p.paid_at=?5',[id,p.family_id,cur,p.amount,p.paid_at], 'payment_changed');ctx.tx.assert(NO_REFUNDS,[id], 'payment_changed');
  ctx.tx.assert("SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM ledger_effective_period_locks WHERE period=?1)",[original.posting_date.slice(0,7)], 'period_changed');
  for(const a of allocations){
    // الحارس بيسبق أي كتابة، وبيرجع 409 برسالة عربية تشرح السبب والمسار البديل.
    if(await ctx.db.prepare(CREDIT_ON_INVOICE_SQL).bind(a.invoice_id).first())return conflict(REVERSAL_CREDIT_BLOCK);
    const i=invoices.get(a.invoice_id);
    if(!i||i.family_id!==p.family_id||i.currency!==cur||!Number.isSafeInteger(i.allocated)||i.allocated<a.amount||i.allocated>i.total||!await ctx.db.prepare(MANAGED).bind(i.id).first()||!await ctx.db.prepare(NO_CORRECTIONS).bind(i.id).first())return conflict('payment allocation requires reviewed correction');
    await guardReconciledInvoice(ctx,i.id,true);ctx.tx.assert(MANAGED,[i.id], 'invoice_changed');ctx.tx.assert(NO_CORRECTIONS,[i.id], 'invoice_changed');ctx.tx.assert(ASSERT_INVOICE,[i.id,i.family_id,cur,i.total,i.status,i.allocated], 'invoice_changed');
    ctx.tx.assert('SELECT 1 FROM payment_allocations WHERE id=?1 AND payment_id=?2 AND invoice_id=?3 AND amount=?4 AND currency=?5 AND deleted_at IS NULL',[a.id,id,a.invoice_id,a.amount,cur], 'payment_changed');
  }
  // Codex on PR #22: a cash correction credits the same cash-type account that received the payment (migration 0093 trigger pins it too).
  const cashLeg=mode==='cash_correction'?await ctx.db.prepare("SELECT l.account_id AS id FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=?1 AND a.is_cash_type=1 AND l.category_version_id IS NULL AND l.debit=?2 AND l.credit=0 AND l.reverses_line_id IS NULL LIMIT 1").bind(original.id,p.amount).first<{id:string}>():null;
  if(mode==='cash_correction'&&!cashLeg)return conflict('payment reversal original journal unavailable');
  const rid=ulid(),at=ctx.now.toISOString(),j=await stageCorrection(ctx,'payment_reversal',rid,mode,cur,[{role:'receivable',debit:p.amount,credit:0},{role:mode==='to_credit'?'family_credit':'cash',debit:0,credit:p.amount,...(cashLeg?{account_id:cashLeg.id}:{})}]);
  ctx.tx.run('INSERT INTO payment_reversals(id,payment_id,amount,currency,mode,reason_code,reversal_reason,original_journal_id,journal_id,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)',[rid,id,p.amount,cur,mode,why,written.trim(),original.id,j.journal_id,key,at,ctx.tx.actor],{entity:'payment_reversals',entityId:rid,action:'create',after:{payment_id:id,amount:p.amount,currency:cur,mode,reason_code:why,reversal_reason:written.trim(),original_journal_id:original.id,journal_id:j.journal_id}});
  for(const a of allocations){const aid=ulid();ctx.tx.run('INSERT INTO payment_allocation_reversals(id,reversal_id,allocation_id,amount,currency,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7)',[aid,rid,a.id,a.amount,cur,at,ctx.tx.actor],{entity:'payment_allocation_reversals',entityId:aid,action:'reverse',after:{reversal_id:rid,allocation_id:a.id,amount:a.amount,currency:cur}});}
  const lot=mode==='to_credit'?stageCreditEntry(ctx,'payment_reversal',rid,null,cur,p.amount):null;
  ctx.tx.run('INSERT INTO payment_reversal_receipts(id,created_at,created_by) VALUES(?1,?2,?3)',[rid,at,ctx.tx.actor],{entity:'payment_reversal_receipts',entityId:rid,action:'confirm',after:{payment_id:id}});
  // قرار المنسق 7 ديسمبر 2026: عكس الدفعة بينقّص الفلوس الحقيقية بس؛ المخصوم بإشعار بيفضل مكانه، فلو هو اللي
  // قافل الفاتورة بترجع «مقفولة بإشعار» مش «غير مسددة».
  for(const a of allocations){const i=invoices.get(a.invoice_id)!,st=invoiceState({total:i.total,paid:i.cash-a.amount,credited:i.allocated-i.cash,void:false}),status=mirrorInvoiceStatus(st,i.allocated-a.amount);if(!defer&&i.status!==status)ctx.tx.run('UPDATE invoices SET status=?2,updated_at=?3 WHERE id=?1 AND status=?4',[i.id,status,at,i.status],{entity:'invoices',entityId:i.id,action:'payment_reversal',before:{status:i.status},after:{status,payment_reversal_id:rid}});}
  if(defer)return {payment_reversal_id:rid,journal_id:j.journal_id,credit_lot_id:lot};
  try{await ctx.tx.commit();}catch(e){if(!correctionConflict(e))throw e;const winner=await byKey(ctx.db,key)??await byPayment(ctx.db,id);if(winner){await ledgerAuth(ctx);await livePayment(ctx,id,cur);same(winner,id,cur,mode,why,written.trim(),key,ctx.tx.actor);return result(ctx.db,winner);}return conflict('payment reversal changed');}
  return {payment_reversal_id:rid,journal_id:j.journal_id,credit_lot_id:lot};
}
// قرار المنسق 7 ديسمبر 2026: القراءة بالصلاحية مش باسم الدور — نفس قرار قراءة سجل الفاتورة (readInvoiceActivity).
// المحاسب عنده billing.recordPayment في المصفوفة المعتمدة وبيفتح صفحة الفاتورة وسجلها، فالبوابة هنا للقراءة بس
// (ledgerReadAuth = أي دور عنده الصلاحية)، والكتابة (reversePayment) لسه على ledgerAuth بدور مالك/إدارة.
export async function readPaymentReversal(ctx:Ctx,input:unknown){
  await ledgerReadAuth(ctx);const id=sourceId(input),r=await ctx.db.prepare(REVERSAL+'r.id=?1').bind(id).first<Reversal>();if(!r)return conflict('payment reversal unavailable');await livePayment(ctx,r.payment_id,r.currency);
  const allocations=(await ctx.db.prepare('SELECT id,allocation_id,amount,currency FROM payment_allocation_reversals WHERE reversal_id=?1 ORDER BY id').bind(id).all()).results;
  return {...await result(ctx.db,r),payment_id:r.payment_id,mode:r.mode,reason_code:r.reason_code,reversal_reason:r.reversal_reason,amount:r.amount,currency:r.currency,allocations};
}
