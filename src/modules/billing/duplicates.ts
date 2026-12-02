import type { Ctx,PaymentFacts } from './service';
import { ApiError } from '../../contracts/api';
import { conflict } from './validation';
import { guardRejectionReason } from './request-rejection';

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Seven elapsed UTC days since recording, inclusive. Exact total and complete allocation set;
// pending requests are not financial facts. Reversed receipts still count as historical matches.
// I13: قسط متكرر لفاتورة لسه مفتوحة (open/partial) مش تكرار — دفعة مسجلة بتتطابق بس لو كل فواتيرها اتقفلت.
const WINDOW=7*86400000;
const exact=(table:string,fk:string,alias:string)=>`(SELECT COUNT(*) FROM ${table} a WHERE a.${fk}=${alias}.id AND a.deleted_at IS NULL)=json_array_length(?4)
 AND NOT EXISTS(SELECT 1 FROM json_each(?4) v WHERE NOT EXISTS(SELECT 1 FROM ${table} a WHERE a.${fk}=${alias}.id AND a.deleted_at IS NULL AND a.currency=?2 AND a.invoice_id=json_extract(v.value,'$.invoice_id') AND a.amount=json_extract(v.value,'$.amount')))`;
// installments (تسجيل دفعة مباشرة): قسط متكرر لفاتورة مفتوحة مش تكرار. تأكيد طلب بعد دفعة مسجلة لسه بيتعتبر نفس القسط.
const OPEN_INSTALLMENT=" AND NOT EXISTS(SELECT 1 FROM payment_allocations a2 JOIN invoices i ON i.id=a2.invoice_id WHERE a2.payment_id=p.id AND a2.deleted_at IS NULL AND i.deleted_at IS NULL AND i.status IN ('open','partial'))";
const MATCHES=(installments:boolean)=>`SELECT kind,id,created_by FROM (
 SELECT 'request' AS kind,r.id,r.created_by FROM payment_requests r WHERE r.family_id=?1 AND r.currency=?2 AND r.amount=?3 AND r.status='pending' AND r.deleted_at IS NULL AND r.created_at>=?5 AND (?6 IS NULL OR r.id<>?6) AND ${exact('payment_request_allocations','request_id','r')}
 UNION ALL
 SELECT 'payment' AS kind,p.id,p.created_by FROM payments p WHERE p.family_id=?1 AND p.currency=?2 AND p.amount=?3 AND p.kind='payment' AND p.deleted_at IS NULL AND p.created_at>=?5 AND ${exact('payment_allocations','payment_id','p')}${installments?OPEN_INSTALLMENT:''}
 ) ORDER BY kind,id LIMIT 51`;
type Match={kind:'request'|'payment';id:string;created_by:string};
export async function guardPossibleDuplicate(ctx:Ctx,v:PaymentFacts,ack:boolean,exceptRequest:string|null=null,installments=false){
  const sql=MATCHES(installments);
  const params=[v.family_id,v.currency,v.amount,JSON.stringify(v.allocations),new Date(ctx.now.getTime()-WINDOW).toISOString(),exceptRequest];
  const {results}=await ctx.db.prepare(sql).bind(...params).all<Match>();
  if(results.length>50||results.length&&!ack)return conflict('possible duplicate');
  // Guard even an empty result, and bind an acknowledgment to the exact observed set.
  ctx.tx.assert('SELECT 1 WHERE (SELECT json_group_array(json_array(kind,id,created_by)) FROM ('+sql+'))=?7',[...params,JSON.stringify(results.map(x=>[x.kind,x.id,x.created_by]))]);
  return results.filter(x=>x.kind==='request');
}
export async function closeSupersededRequests(ctx:Ctx,matches:Match[],paymentId:string){
  if(!matches.length)return;
  const note='superseded by payment '+paymentId,at=ctx.now.toISOString(),actor=ctx.tx.actor,p=ctx.auth.principal;
  if(p.kind!=='user'||!['owner','admin'].includes(p.role)||actor!=='user:'+p.userId)throw new ApiError('forbidden','request actor mismatch');
  // Preserve maker/checker even for automatic rejection. No payment is committed if closure is not permitted.
  if(matches.some(r=>r.created_by===actor))throw new ApiError('forbidden','cannot decide own payment request');
  await guardRejectionReason(ctx,'duplicate',note);
  for(const r of matches){
    ctx.tx.assert("SELECT 1 FROM payment_requests WHERE id=?1 AND status='pending' AND created_by<>?2",[r.id,actor]);
    ctx.tx.run("UPDATE payment_requests SET status='rejected',decided_by=?2,decided_at=?3,reason_code='duplicate',reason_note=?4,superseded_payment_id=?5,updated_at=?3 WHERE id=?1 AND status='pending'",
      [r.id,actor,at,note,paymentId],{entity:'payment_requests',entityId:r.id,action:'reject',before:{status:'pending'},after:{status:'rejected',decided_by:actor,reason_code:'duplicate',has_reason_note:true,superseded_payment_id:paymentId,duplicate_ack:true}});
  }
}
