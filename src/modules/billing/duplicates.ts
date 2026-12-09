import type { Ctx,PaymentFacts } from './service';
import { conflict, moneyText } from './validation';
import { cairoDateText, cairoTimeText } from '../../shared/arabic';
/** بادئة ثابتة للرسالة — الشاشة بتطابقها بالحرف (`ui/client.ts` نفس القيمة). */
export const DUPLICATE_PREFIX='السجل ده موجود قبل كده — ';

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
/** قرار المنسق ٧ ديسمبر ٢٠٢٦: الـ٤٠٩ لازم يقول **السجل اللي اتطابق** — نوعه ورقمه ومبلغه وتاريخه — مش «راجع السجل».
 *  الرسالة نفسها بتفضل `possible duplicate` لأن الشاشة بتطابقها بالحرف عشان تطلع زر «أكّد كدفعة منفصلة»؛
 *  اللي بيتضاف هو `details` + جملة عربية جاهزة للعرض (`matched_summary`). */
/** قرار المنسق ٧ ديسمبر ٢٠٢٦: الرسالة بتسمّي السجل زي ما الشاشة بتسمّيه — مبلغ بعملته، تاريخ مقروء،
 *  ورقم السجل المخزّن بس (مفيش معرّف داخلي بيتعرض لبني آدم). دالة واحدة للطلب والدفعة. */
export function matchedSentence(kind:'request'|'payment',record:{amount:number;currency:string;created_at:string;status?:string;reference?:string|null}){
  const money=moneyText(record.amount,record.currency),day=cairoDateText(record.created_at);
  if(kind==='request')return 'فيه طلب دفع '+(record.status==='pending'?'معلّق ':'')+'بمبلغ '+money+' بتاريخ '+day+' — راجعه أو ارفضه قبل ما تسجل نفس الدفعة.';
  return 'فيه دفعة مسجلة '+(record.reference?'رقم '+record.reference+' ':'')+'بمبلغ '+money+' بتاريخ '+day+' — راجعها قبل ما تسجل نفس الدفعة.';
}
async function matchedDetail(ctx:Ctx,m:Match):Promise<Record<string,string>>{
  const base:Record<string,string>={matched_type:m.kind,matched_id:m.id};
  if(m.kind==='request'){
    const r=await ctx.db.prepare('SELECT id,amount,currency,created_at,status FROM payment_requests WHERE id=?1').bind(m.id).first<{id:string;amount:number;currency:string;created_at:string;status:string}>();
    if(!r)return base;
    return {...base,matched_type:'payment_request',matched_number:r.id,matched_amount:String(r.amount),matched_created_at:r.created_at,matched_status:r.status,
      matched_summary:matchedSentence('request',r)};
  }
  const p=await ctx.db.prepare('SELECT id,reference,amount,currency,created_at FROM payments WHERE id=?1').bind(m.id).first<{id:string;reference:string|null;amount:number;currency:string;created_at:string}>();
  if(!p)return base;
  return {...base,matched_type:'payment',matched_number:p.reference??p.id,matched_amount:String(p.amount),matched_created_at:p.created_at,
    matched_summary:matchedSentence('payment',p)};
}
export async function guardPossibleDuplicate(ctx:Ctx,v:PaymentFacts,ack:boolean,exceptRequest:string|null=null,installments=false){
  const sql=MATCHES(installments);
  const params=[v.family_id,v.currency,v.amount,JSON.stringify(v.allocations),new Date(ctx.now.getTime()-WINDOW).toISOString(),exceptRequest];
  const {results}=await ctx.db.prepare(sql).bind(...params).all<Match>();
  if(results.length>50)return conflict('too many possible duplicates to review at once','too_many_matches');
  if(results.length&&!ack){
    // قرار المنسق ٧ ديسمبر ٢٠٢٦: الرسالة عربية وبتسمّي السجل اللي اتطابق، والشاشة بتكشفها بالبادئة الثابتة.
    const d=await matchedDetail(ctx,results[0]!);
    return conflict(DUPLICATE_PREFIX+(d.matched_summary??''),'duplicate_record',undefined,d);
  }
  // Guard even an empty result, and bind an acknowledgment to the exact observed set.
  ctx.tx.assert('SELECT 1 WHERE (SELECT json_group_array(json_array(kind,id,created_by)) FROM ('+sql+'))=?7',[...params,JSON.stringify(results.map(x=>[x.kind,x.id,x.created_by]))], 'record_changed');
  return results.filter(x=>x.kind==='request');
}

/** طلب معلّق مطابق **لنفس الشخص**: نفس الأسرة والمبلغ والعملة ونفس توزيع الفواتير.
 *  عيب 7 ديسمبر 2026 (تأكيد بعمل حقيقي على staging): الفورم بيولّد مفتاح جديد كل مرة تتغير فيها البيانات،
 *  فنفس الطلب بيتعمل مرتين ويبقى فيه توأم معلّق ومحدش يقدر يأكّد الاتنين.
 *  الفلتر على `created_by` مقصود: طلب شخص تاني مش تكرار، ومبلغ مختلف مش تكرار. */
export async function samePersonPendingTwin(ctx:Ctx,v:PaymentFacts,createdBy:string){
  // ترتيب الباراميترات مقصود: exact() بتقرا العملة من ?2 ومصفوفة التوزيع من ?4 — نفس ترتيب MATCHES.
  return ctx.db.prepare(`SELECT r.id,r.amount,r.currency,r.created_at,r.status FROM payment_requests r
    WHERE r.created_by=?1 AND r.status='pending' AND r.deleted_at IS NULL
      AND r.family_id=?5 AND r.currency=?2 AND r.amount=?3 AND ${exact('payment_request_allocations','request_id','r')}
    ORDER BY r.created_at LIMIT 1`).bind(createdBy,v.currency,v.amount,JSON.stringify(v.allocations),v.family_id).first<{id:string;amount:number;currency:string;created_at:string;status:string}>();
}
/** جملة عربية واحدة للتوأم: اللي حصل، امتى، وإيه اللي يعمله — بأسماء الحقول زي الشاشة. */
export function twinMessage(t:{amount:number;currency:string;created_at:string}){
  return 'فيه طلب دفع معلّق بنفس البيانات — نفس الأسرة، ونفس المبلغ '+moneyText(t.amount,t.currency)+
    '، ونفس تاريخ الدفع، ونفس الفواتير — اتعمل '+cairoDateText(t.created_at)+' الساعة '+cairoTimeText(t.created_at)+
    '. راجعه أو ارفضه قبل ما تبعت طلب جديد.';
}
