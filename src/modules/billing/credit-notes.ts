// Phase D1: explicit net credit notes, no cash refund or payment mutation.
import { invoiceState,mirrorInvoiceStatus } from './invoice-state';
import { ulid } from '../../shared/ulid';
import { cairoToday } from '../../shared/time';
import type { Currency } from '../../contracts/types';
import { fields,sourceId,ledgerAuth,ledgerReadAuth,creditNoteApproveAuth,guardActor,guardDistinctConfirmer } from './ledger-common';
import { conflict,invalid } from './validation';
import { LIVE_FAMILY_SQL,invoiceRows,ASSERT_INVOICE, assertFamilyLive } from './queries';
import { guardReconciledInvoice } from './invoice-issuance';
import type { Ctx } from './service';
import { currency,amount,correctionKey,correctionConflict,isCreditNoteNumberRace,stageCorrection } from './correction-common';
export const CREDIT_REASON_KEY='finance.credit_note_reason_codes';
const DEFAULT_REASONS=['correction','service_cancelled','other']; // unconfirmed
interface Note{id:string;invoice_id:string;amount:number;currency:Currency;reason_code:string;created_at:string;created_by:string;status:'draft'|'confirmed'|'cancelled';version:number;debt_reduction:number;credit_amount:number;journal_id:string|null}
const SELECT_NOTE="SELECT n.id,n.invoice_id,n.amount,n.currency,n.reason_code,n.created_at,n.created_by,h.status,h.version,h.debt_reduction,h.credit_amount,h.journal_id FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id AND h.version=(SELECT MAX(x.version) FROM credit_note_history x WHERE x.note_id=n.id)";
const byId=(db:D1Database,id:string)=>db.prepare(SELECT_NOTE+' WHERE n.id=?1').bind(id).first<Note>();
const byKey=(db:D1Database,key:string)=>db.prepare(SELECT_NOTE+' WHERE n.idempotency_key_hash=?1').bind(key).first<Note>();
const MANAGED="SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=?1 AND h.status='confirmed' AND NOT EXISTS(SELECT 1 FROM invoice_draft_history x WHERE x.draft_id=h.draft_id AND x.version=3)";
const REFUNDED="SELECT 1 FROM refunds r JOIN json_each(r.allocations_json) j JOIN payment_allocations a ON a.id=json_extract(j.value,'$.allocation_id') WHERE a.invoice_id=?1 AND r.credit_lot_id IS NULL LIMIT 1";
/** Reason codes the credit note screen may offer (same parsing as the write path; null if the setting is invalid). */
export async function creditReasonCodes(db:D1Database):Promise<string[]|null>{
  const raw=(await db.prepare('SELECT value_json FROM settings WHERE key=?1 AND deleted_at IS NULL').bind(CREDIT_REASON_KEY).first<{value_json:string}>())?.value_json??null;
  let codes:unknown=DEFAULT_REASONS;if(raw!==null){try{codes=JSON.parse(raw);}catch{return null;}}
  return Array.isArray(codes)&&codes.length>=1&&codes.length<=20&&codes.every(c=>typeof c==='string'&&/^[a-z0-9_]{1,64}$/.test(c))&&new Set(codes).size===codes.length?codes as string[]:null;
}
async function reason(ctx:Ctx,v:unknown){
  const raw=(await ctx.db.prepare('SELECT value_json FROM settings WHERE key=?1 AND deleted_at IS NULL').bind(CREDIT_REASON_KEY).first<{value_json:string}>())?.value_json??null;
  let codes:unknown=DEFAULT_REASONS;if(raw!==null){try{codes=JSON.parse(raw);}catch{return conflict('invalid credit reason setting');}}
  if(!Array.isArray(codes)||codes.length<1||codes.length>20||codes.some(c=>typeof c!=='string'||!/^[a-z0-9_]{1,64}$/.test(c))||new Set(codes).size!==codes.length)return conflict('invalid credit reason setting');
  if(typeof v!=='string'||!codes.includes(v))return invalid('credit note reason unavailable','field_invalid_format','reason_code');
  ctx.tx.assert('SELECT 1 WHERE (SELECT value_json FROM settings WHERE key=?1 AND deleted_at IS NULL) IS ?2',[CREDIT_REASON_KEY,raw], 'settings_changed');return v;
}
async function liveInvoice(ctx:Ctx,id:string,cur:Currency){
  const i=(await invoiceRows(ctx.db,[id]))[0];
  // قرار أحمد 4 Dec 2026: اختلاف العملة سبب مستقل — خطوة الإصلاح مختلفة («اختار نفس عملة الفاتورة») عن «السجل مش في حالة».
  if(i&&i.currency!==cur)return invalid('credit note currency differs from invoice currency','currency_mismatch','currency');
  if(!i||!['open','partial','paid'].includes(i.status)||!await ctx.db.prepare(MANAGED).bind(id).first()||!await ctx.db.prepare(LIVE_FAMILY_SQL).bind(i.family_id).first())return conflict('confirmed invoice unavailable','invalid_state');
  return i;
}
function guardInvoice(ctx:Ctx,i:Awaited<ReturnType<typeof liveInvoice>>){
  assertFamilyLive(ctx.tx,i.family_id);ctx.tx.assert(MANAGED,[i.id], 'invoice_changed');ctx.tx.assert(ASSERT_INVOICE,[i.id,i.family_id,i.currency,i.total,i.status,i.allocated], 'invoice_changed');
}
function history(ctx:Ctx,id:string,status:Note['status'],debt=0,credit=0,journal:string|null=null,soleOwner=false){
  const h=ulid(),version=status==='draft'?1:2;
  ctx.tx.run('INSERT INTO credit_note_history(id,note_id,version,status,debt_reduction,credit_amount,journal_id,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)',[h,id,version,status,debt,credit,journal,ctx.now.toISOString(),ctx.tx.actor],{entity:'credit_note_history',entityId:h,action:status,after:{note_id:id,version,status,debt_reduction:debt,credit_amount:credit,journal_id:journal,...(soleOwner?{confirmation_exception:'sole owner exception'}:{})}});
}
function same(n:Note,id:string,a:number,cur:Currency,r:string,actor:string){if(n.invoice_id!==id||n.amount!==a||n.currency!==cur||n.reason_code!==r||n.created_by!==actor)return conflict('credit note replay differs');return {credit_note_id:n.id};}
const CREDITED="SELECT COALESCE(SUM(n.amount),0) AS amount FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=?1 AND h.status='confirmed'";
export async function createCreditNote(ctx:Ctx,input:unknown){
  const actor=await ledgerAuth(ctx),v=fields(input,['invoice_id','amount','currency','reason_code','idempotency_key']),id=sourceId(v.invoice_id),a=amount(v.amount),cur=currency(v.currency),key=await correctionKey('credit_note',v.idempotency_key);
  const i=await liveInvoice(ctx,id,cur),r=await reason(ctx,v.reason_code),old=await byKey(ctx.db,key);
  if(old)return same(old,id,a,cur,r,ctx.tx.actor);
  const prior=(await ctx.db.prepare(CREDITED).bind(id).first<{amount:number}>())?.amount??0;
  if(a>i.total)return invalid('credit note exceeds invoice total','insufficient_balance','amount');
  if(!Number.isSafeInteger(prior)||a>i.total-prior)return conflict('creditable balance exceeded','insufficient_balance');
  guardActor(ctx,actor);guardInvoice(ctx,i);
  const note=ulid();ctx.tx.run('INSERT INTO credit_notes(id,invoice_id,amount,currency,reason_code,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)',[note,id,a,cur,r,key,ctx.now.toISOString(),ctx.tx.actor],{entity:'credit_notes',entityId:note,action:'create',after:{invoice_id:id,amount:a,currency:cur,reason_code:r}});
  history(ctx,note,'draft');
  try{await ctx.tx.commit();}catch(e){if(!correctionConflict(e))throw e;const winner=await byKey(ctx.db,key);if(winner){await ledgerAuth(ctx);await liveInvoice(ctx,id,cur);return same(winner,id,a,cur,r,ctx.tx.actor);}return conflict('credit note changed','record_changed');}
  return {credit_note_id:note};
}
export async function cancelCreditNote(ctx:Ctx,input:unknown){
  const actor=await ledgerAuth(ctx),id=sourceId(input),n=await byId(ctx.db,id);if(!n)return conflict('credit note unavailable','invalid_state');
  const i=await liveInvoice(ctx,n.invoice_id,n.currency);
  if(n.status==='cancelled')return {credit_note_id:id};if(n.status!=='draft')return conflict('credit note unavailable','invalid_state');
  guardActor(ctx,actor);guardInvoice(ctx,i);history(ctx,id,'cancelled');
  try{await ctx.tx.commit();}catch(e){if(!correctionConflict(e))throw e;return conflict('credit note changed','record_changed');}return {credit_note_id:id};
}
const result=(n:Note)=>({credit_note_id:n.id,debt_reduction:n.debt_reduction,credit_amount:n.credit_amount,journal_id:n.journal_id});
export async function confirmCreditNote(ctx:Ctx,input:unknown){
  const actor=await creditNoteApproveAuth(ctx),id=sourceId(input),n=await byId(ctx.db,id);if(!n)return conflict('credit note unavailable','invalid_state');
  const i=await liveInvoice(ctx,n.invoice_id,n.currency);if(n.status==='confirmed')return result(n);if(n.status!=='draft')return conflict('credit note unavailable','invalid_state');
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Credit notes have immutable draft facts; still compare the actual latest draft history author (0037).
  const draftAuthor="SELECT created_by FROM credit_note_history WHERE note_id=?1 AND version=?2 AND status='draft'";
  const editor=await ctx.db.prepare(draftAuthor).bind(id,n.version).first<{created_by:string}>();
  if(!editor)return conflict('credit note unavailable','invalid_state');
  const soleOwner=await guardDistinctConfirmer(ctx,n.created_by,editor.created_by);
  ctx.tx.assert("SELECT 1 FROM credit_note_history WHERE note_id=?1 AND version=?2 AND status='draft' AND created_by=?3 AND version=(SELECT MAX(version) FROM credit_note_history WHERE note_id=?1)",[id,n.version,editor.created_by], 'credit_note_changed');
  await reason(ctx,n.reason_code);await guardReconciledInvoice(ctx,i.id,true);
  if(await ctx.db.prepare(REFUNDED).bind(i.id).first())return conflict('invoice already refunded','invalid_state');
  const prior=(await ctx.db.prepare(CREDITED).bind(i.id).first<{amount:number}>())?.amount??0;
  if(!Number.isSafeInteger(prior)||n.amount>i.total-prior||!Number.isSafeInteger(i.allocated)||i.allocated<0||i.allocated>i.total)return conflict('creditable balance exceeded','insufficient_balance');
  const debt=Math.min(n.amount,i.total-i.allocated),credit=n.amount-debt;
  // Paid surplus requires reconciled original cash allocations, not merely a paid status flag.
  if(credit>0){const ids=(await ctx.db.prepare('SELECT DISTINCT payment_id FROM payment_allocations WHERE invoice_id=?1 AND deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=payment_allocations.payment_id) LIMIT 21').bind(i.id).all<{payment_id:string}>()).results;
    if(ids.length>20)return conflict('credit payment reconciliation requires bounded review');
    for(const p of ids){const q="SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM ledger_legacy_payment_issues WHERE source_id=?1)";if(!await ctx.db.prepare(q).bind(p.payment_id).first())return conflict('payment must reconcile before credit');ctx.tx.assert(q,[p.payment_id], 'ledger_entry_changed');}}
  guardActor(ctx,actor);guardInvoice(ctx,i);
  ctx.tx.assert('SELECT 1 WHERE ('+CREDITED.replace(' AS amount','')+')=?2',[i.id,prior], 'credit_note_changed');
  ctx.tx.assert('SELECT 1 WHERE NOT EXISTS('+REFUNDED+')',[i.id], 'refund_changed');
  const j=await stageCorrection(ctx,'credit_note',id,'confirm',n.currency,[{role:'returns',debit:n.amount,credit:0},{role:'receivable',debit:0,credit:debt},{role:'family_credit',debit:0,credit}]);
  if(credit>0){const lot=ulid();ctx.tx.run("INSERT INTO credit_ledger(id,source_type,source_id,origin_id,currency,amount,created_at,created_by) VALUES(?1,'credit_note',?2,NULL,?3,?4,?5,?6)",[lot,id,n.currency,credit,ctx.now.toISOString(),ctx.tx.actor],{entity:'credit_ledger',entityId:lot,action:'create',after:{source_type:'credit_note',source_id:id,currency:n.currency,amount:credit}});}
  // 0140 (قرار أحمد، رِلي المنسق 10:18:55 م): الإشعار الدائن بياخد رقمه عند التأكيد على تسلسل مستقل RINV/{سنة القاهرة}/{seq} —
  // أعلى رقم في النطاق + 1، حجز بتحديث واحد جوه نفس المعاملة، والفهرس الفريد ضمان صارم مع إعادة محاولة على مستوى المسار.
  const cnPrefix='RINV/'+cairoToday(ctx.now).slice(0,4)+'/';
  const cnMax=await ctx.db.prepare("SELECT MAX(CAST(SUBSTR(reference,11) AS INTEGER)) AS m FROM credit_notes WHERE reference LIKE ?1").bind(cnPrefix+'%').first<{m:number|null}>();
  const cnRef=cnPrefix+String((cnMax?.m??0)+1).padStart(5,'0');
  ctx.tx.run('UPDATE credit_notes SET reference=?2 WHERE id=?1 AND reference IS NULL',[id,cnRef],{entity:'credit_notes',entityId:id,action:'update',before:{reference:null},after:{reference:cnRef}});
  history(ctx,id,'confirmed',debt,credit,j.journal_id,soleOwner);
  // قرار المنسق 7 ديسمبر 2026: الإشعار بيخصم من الدين مش بيدفع فلوس. الحالة المشتقة بتشيل الإقفال
  // في closedByCredit؛ والعمود المخزّن بيفضل «مقفولة» عشان فلاتر الأهلية (IN open/partial) متتأثرش.
  const st=invoiceState({total:i.total,paid:i.cash,credited:i.allocated-i.cash+debt,void:false});
  const status=mirrorInvoiceStatus(st,i.allocated+debt);
  if(status!==i.status)ctx.tx.run('UPDATE invoices SET status=?2,updated_at=?3 WHERE id=?1 AND status=?4',[i.id,status,ctx.now.toISOString(),i.status],{entity:'invoices',entityId:i.id,action:'credit_note',before:{status:i.status},after:{status,credit_note_id:id}});
  try{await ctx.tx.commit();}catch(e){
    // 0140 (دوت 11:43 م، نقطة ٣): تعارض رقم الإشعار (فهرس فريد) لازم يطلع للمسار يعيد المحاولة برقم جديد،
    // مش يتلف كـ«credit confirmation changed» من أول محاولة (بقية التعارضات زي ما هي تحت).
    if(isCreditNoteNumberRace(e))throw e;
    if(!correctionConflict(e))throw e;const winner=await byId(ctx.db,id);if(winner?.status==='confirmed'){await ledgerAuth(ctx);await liveInvoice(ctx,n.invoice_id,n.currency);return result(winner);}return conflict('credit confirmation changed','record_changed');}
  return {credit_note_id:id,debt_reduction:debt,credit_amount:credit,journal_id:j.journal_id};
}
export async function readFamilyCredit(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx);const v=fields(input,['family_id','currency']),family=sourceId(v.family_id),cur=currency(v.currency);
  if(!await ctx.db.prepare(LIVE_FAMILY_SQL).bind(family).first())return conflict('family unavailable');
  const lots=(await ctx.db.prepare('SELECT id,source_type,source_id,currency,original_amount,balance FROM credit_balance_lots WHERE family_id=?1 AND currency=?2 ORDER BY id LIMIT 501').bind(family,cur).all<{id:string;source_type:string;source_id:string;currency:Currency;original_amount:number;balance:number}>()).results;
  if(lots.length>500)return conflict('family credit lot detail limit 500 exceeded');
  let balance=0;for(const l of lots){balance+=l.balance;if(!Number.isSafeInteger(l.balance)||l.balance<0||!Number.isSafeInteger(balance))return conflict('invalid credit balance','invalid_state');}
  return {family_id:family,currency:cur,balance,lots};
}

// 7 ديسمبر 2026 (ميوس): المذكرة كانت بتتكتب ومفيش مسار يقراها بالمعرّف. القراءة ببوابة قراءة مش كتابة،
// زي GET /billing/payment-reversals/:id، عشان المحاسب يقدر يقراها.
export async function readCreditNote(ctx:Ctx,input:unknown){await ledgerReadAuth(ctx);const n=await byId(ctx.db,sourceId(input));if(!n)return conflict('credit note unavailable','invalid_state');return n;}
