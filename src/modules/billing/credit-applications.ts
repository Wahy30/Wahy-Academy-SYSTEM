// Phase D2: explicit application from one confirmed origin to one live confirmed invoice.
import { invoiceState,mirrorInvoiceStatus } from './invoice-state';
import { ulid } from '../../shared/ulid';
import type { Currency } from '../../contracts/types';
import type { Ctx } from './service';
import { fields,sourceId,ledgerAuth,guardActor } from './ledger-common';
import { conflict,invalid } from './validation';
import { LIVE_FAMILY_SQL,invoiceRows,ASSERT_INVOICE } from './queries';
import { guardReconciledInvoice } from './invoice-issuance';
import { currency,amount,correctionKey,correctionConflict,stageCorrection,creditLot,stageCreditEntry } from './correction-common';
interface Application{id:string;origin_id:string;invoice_id:string;amount:number;currency:Currency;journal_id:string;created_by:string}
const RESERVED_LOT="SELECT COALESCE(SUM(a.amount),0) AS s FROM refund_approvals a WHERE a.credit_lot_id=?1 AND NOT EXISTS(SELECT 1 FROM refunds r WHERE r.approval_id=a.id) AND NOT EXISTS(SELECT 1 FROM refund_approval_cancellations c WHERE c.approval_id=a.id)";
const MANAGED="SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=?1 AND h.status='confirmed' AND NOT EXISTS(SELECT 1 FROM invoice_draft_history x WHERE x.draft_id=h.draft_id AND x.version=3)";
const byKey=(db:D1Database,key:string)=>db.prepare('SELECT * FROM credit_applications WHERE idempotency_key_hash=?1').bind(key).first<Application>();
const result=(a:Application)=>({credit_application_id:a.id,journal_id:a.journal_id});
function same(a:Application,lot:string,invoice:string,cur:Currency,n:number,actor:string){if(a.origin_id!==lot||a.invoice_id!==invoice||a.currency!==cur||a.amount!==n||a.created_by!==actor)return conflict('credit application replay differs','duplicate_record');return result(a);}
async function liveTarget(ctx:Ctx,id:string,origin:string,cur:Currency){
  const i=(await invoiceRows(ctx.db,[id]))[0],l=await creditLot(ctx.db,origin);
  // T-3 (QA 4 Dec 2026): اختلاف العملة سبب منفصل عن «السجل مش في حالة تسمح»، عشان الرسالة تقول للمستخدم يعمل إيه.
  if(i&&l&&i.family_id===l.family_id&&(i.currency!==cur||l.currency!==cur))return invalid('currency mismatch between invoice, credit lot and request','currency_mismatch','currency');
  if(!i||!l||i.family_id!==l.family_id||i.currency!==cur||l.currency!==cur||!await ctx.db.prepare(MANAGED).bind(id).first()||!await ctx.db.prepare(LIVE_FAMILY_SQL).bind(i.family_id).first())return conflict('credit or invoice unavailable','invalid_state');
  return {i,l};
}
export async function applyCredit(ctx:Ctx,input:unknown){
  const actor=await ledgerAuth(ctx),v=fields(input,['origin_id','invoice_id','amount','currency','idempotency_key']),origin=sourceId(v.origin_id),id=sourceId(v.invoice_id),cur=currency(v.currency),n=amount(v.amount),key=await correctionKey('credit_application',v.idempotency_key);
  const {i,l}=await liveTarget(ctx,id,origin,cur),old=await byKey(ctx.db,key);if(old)return same(old,origin,id,cur,n,ctx.tx.actor);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Exact replay remains above this rejection; no new application to a paid invoice.
  // قرار المنسق 7 ديسمبر 2026: الرفض من المتبقي الحقيقي، والرسالة بتقول إيه اللي قفل الفاتورة.
  if(i.status==='void')return conflict('الفاتورة'+(i.reference?' '+i.reference:'')+' ملغاة، مينفعش يتطبق عليها رصيد.','invalid_state');
  if(i.total-i.allocated<=0)return conflict('مفيش متبقي على الفاتورة'+(i.reference?' '+i.reference:'')+' — '+(i.allocated-i.cash>0?'اتقفلت بإشعار دائن أو رصيد مطبّق.':'مسددة بالكامل.'),'invalid_state');
  if(!Number.isSafeInteger(l.balance)||!['open','partial'].includes(i.status)||!Number.isSafeInteger(i.allocated)||i.allocated<0)return conflict('credit or invoice balance exceeded','invalid_state');
  const reserved=(await ctx.db.prepare(RESERVED_LOT).bind(origin).first<{s:number}>())?.s??0;
  if(!Number.isSafeInteger(reserved)||reserved<0||!Number.isSafeInteger(l.balance-reserved))return conflict('credit lot balance exceeded','insufficient_balance');
  if(n>l.balance-reserved)return conflict('credit lot balance exceeded','insufficient_balance');
  if(n>i.total-i.allocated)return conflict('invoice balance exceeded','insufficient_balance');
  await guardReconciledInvoice(ctx,id,true);guardActor(ctx,actor);
  ctx.tx.assert(LIVE_FAMILY_SQL,[i.family_id], 'family_changed');ctx.tx.assert(MANAGED,[id], 'invoice_changed');ctx.tx.assert(ASSERT_INVOICE,[id,i.family_id,cur,i.total,i.status,i.allocated], 'invoice_changed');
  ctx.tx.assert("SELECT 1 FROM credit_balance_lots l WHERE l.id=?1 AND l.family_id=?2 AND l.currency=?3 AND l.balance-COALESCE((SELECT SUM(a.amount) FROM refund_approvals a WHERE a.credit_lot_id=l.id AND NOT EXISTS(SELECT 1 FROM refunds r WHERE r.approval_id=a.id) AND NOT EXISTS(SELECT 1 FROM refund_approval_cancellations c WHERE c.approval_id=a.id)),0)>=?4",[origin,i.family_id,cur,n], 'credit_note_changed');
  const aid=ulid(),at=ctx.now.toISOString(),j=await stageCorrection(ctx,'credit_application',aid,'apply',cur,[{role:'family_credit',debit:n,credit:0},{role:'receivable',debit:0,credit:n}]);
  stageCreditEntry(ctx,'credit_application',aid,origin,cur,-n);
  ctx.tx.run('INSERT INTO credit_applications(id,origin_id,invoice_id,amount,currency,journal_id,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)',[aid,origin,id,n,cur,j.journal_id,key,at,ctx.tx.actor],{entity:'credit_applications',entityId:aid,action:'apply',after:{origin_id:origin,invoice_id:id,amount:n,currency:cur,journal_id:j.journal_id}});
  const st=invoiceState({total:i.total,paid:i.cash,credited:i.allocated-i.cash+n,void:false});
  const status=mirrorInvoiceStatus(st,i.allocated+n);
  if(i.status!==status)ctx.tx.run('UPDATE invoices SET status=?2,updated_at=?3 WHERE id=?1 AND status=?4',[id,status,at,i.status],{entity:'invoices',entityId:id,action:'credit_application',before:{status:i.status},after:{status,credit_application_id:aid}});
  try{await ctx.tx.commit();}catch(e){if(!correctionConflict(e))throw e;const winner=await byKey(ctx.db,key);if(winner){await ledgerAuth(ctx);await liveTarget(ctx,id,origin,cur);return same(winner,origin,id,cur,n,ctx.tx.actor);}return conflict('credit application changed');}
  return {credit_application_id:aid,journal_id:j.journal_id};
}
export async function readCreditOrigin(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx);const id=sourceId(input),lot=await creditLot(ctx.db,id);
  if(!lot||!await ctx.db.prepare(LIVE_FAMILY_SQL).bind(lot.family_id).first())return conflict('credit origin unavailable');
  const entries=(await ctx.db.prepare('SELECT id,source_type,source_id,origin_id,currency,amount,created_at,created_by FROM credit_ledger WHERE id=?1 OR origin_id=?1 ORDER BY id LIMIT 501').bind(id).all()).results;
  if(entries.length>500)return conflict('credit origin history limit 500 exceeded');
  return {lot,entries};
}
export async function readInvoiceCredit(ctx:Ctx,input:unknown){
  await ledgerAuth(ctx);const id=sourceId(input),i=(await invoiceRows(ctx.db,[id]))[0];if(!i||!await ctx.db.prepare(LIVE_FAMILY_SQL).bind(i.family_id).first())return conflict('invoice unavailable');
  const notes=(await ctx.db.prepare("SELECT n.id,n.amount,n.currency,h.debt_reduction,h.credit_amount,h.journal_id FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id AND h.status='confirmed' WHERE n.invoice_id=?1 ORDER BY n.id LIMIT 501").bind(id).all()).results;
  if(notes.length>500)return conflict('invoice credit note detail limit 500 exceeded');
  const applications=(await ctx.db.prepare('SELECT id,origin_id,amount,currency,journal_id FROM credit_applications WHERE invoice_id=?1 ORDER BY id LIMIT 501').bind(id).all()).results;
  if(applications.length>500)return conflict('invoice credit application detail limit 500 exceeded');
  return {invoice_id:id,currency:i.currency,settled:i.allocated,outstanding:i.total-i.allocated,notes,applications};
}
