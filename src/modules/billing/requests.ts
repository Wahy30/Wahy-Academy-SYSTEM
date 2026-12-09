// UNAPPROVED DRAFT, owner to confirm; reviewed by ChatGPT only.
import { ApiError } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import type { ActorRef, Currency } from '../../contracts/types';
import { ulid } from '../../shared/ulid';
import { readConfig } from '../../config/read';
import { ledgerConflict } from './ledger-common';
import { FAMILY_IDS_ASSIGNED_SQL, familyNameStates, getFamilyScoped, scopeWhere } from '../families/queries';
import { checkPayment, guardRequestIdentity, paymentIdentity, planPayment, requireScope, type Ctx, type PaymentFacts } from './service';
import { differenceText } from './idempotency-diff';
import { samePersonPendingTwin, twinMessage } from './duplicates';
import { allocationLimit, checkAllocationLimit, conflict, duplicateAck, invalid, isId, MAX_PAGE_SIZE, normalize, type AllocationInput } from './validation';

// Codes are stable catalog identifiers, not labels or arbitrary text.
import { REJECTION_CONFLICT,guardRejectionReason } from './request-rejection';
import { guardPossibleDuplicate } from './duplicates';
function isReasonCode(value:unknown):value is string{
  return typeof value==='string'&&value.length<=64&&value.trim()===value&&/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/.test(value);
}
export { isReasonCode };
function normalizeReasonNote(value:unknown):string|null{
  if(value===undefined)return null;
  if(typeof value!=='string'||Array.from(value).length>200||value.includes('\0')||/[\uD800-\uDFFF]/u.test(value))return invalid('invalid payment request reason note','field_too_long','reason_note');
  return value.trim()||null;
}
type Status='pending'|'confirmed'|'rejected';
interface RequestRow {
  id:string;family_id:string;amount:number;currency:Currency;paid_at:string;idempotency_key_hash:string;request_hash:string;txn_ref_hash:string|null;
  status:Status;created_by:string;decided_by:string|null;decided_at:string|null;reason_code:string|null;confirmed_payment_id:string|null;
}
interface RequestView {request_id:string;status:Status;confirmed_payment_id:string|null;confirmed_payment_reference?:string|null;ledger_warning?:string}
// رقم الدفعة المقروء (PAY/YYYY/NNNNN) بدل المعرّف الداخلي؛ بيتحسب من جدول المدفوعات.
async function paymentReference(db:Ctx['db'],id:string|null):Promise<string|null>{
  if(!id)return null;
  return (await db.prepare('SELECT reference FROM payments WHERE id=?1').bind(id).first<{reference:string|null}>())?.reference??null;
}
async function view(db:Ctx['db'],r:RequestRow):Promise<RequestView>{
  const reference=await paymentReference(db,r.confirmed_payment_id);
  return {request_id:r.id,status:r.status,confirmed_payment_id:r.confirmed_payment_id,...(reference?{confirmed_payment_reference:reference}:{})};
}
// decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement; owners have NOT seen it
function requireRequestScope(ctx:Ctx){
  const a=ctx.auth;
  if(a.permission==='billing.recordPayment'&&a.scope==='own'&&a.principal.kind==='user'&&a.principal.role==='sales')return;
  requireScope(a,['billing.recordPayment','billing.paymentRequestApprove']);
}
function actor(ctx:Ctx):ActorRef{
  requireRequestScope(ctx);
  const p=ctx.auth.principal,a:ActorRef=p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`;
  if(ctx.tx.actor!==a)throw new ApiError('forbidden','request actor mismatch','not_permitted');
  return a;
}
const byKey=(db:D1Database,key:string)=>db.prepare('SELECT * FROM payment_requests WHERE idempotency_key_hash=?1').bind(key).first<RequestRow>();
const NO_PAYMENT='SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM payments WHERE idempotency_key_hash=?1 OR txn_ref_hash=?2)';
async function noExistingPayment(ctx:Ctx,key:string,ref:string|null){
  if(!await ctx.db.prepare(NO_PAYMENT).bind(key,ref).first())return conflict(undefined,'duplicate_record');
  ctx.tx.assert(NO_PAYMENT,[key,ref]);
}
async function requestReplay(db:Ctx['db'],r:RequestRow,fingerprint:string,createdBy:string,v?:PaymentFacts):Promise<RequestView>{
  // عيب 7 ديسمبر 2026: الحالتين كانوا بيرجعوا نفس الـ409 بنص «حد تاني عدّل السجل» — وده بيهم شخص ماعملش حاجة.
  if(r.created_by!==createdBy)return conflict('المفتاح ده مستخدم في طلب دفعة تاني لشخص آخر. استخدم مفتاح جديد لطلبك.','idempotency_key_reused');
  if(r.request_hash!==fingerprint){
    const rows=(await db.prepare('SELECT invoice_id,amount FROM payment_request_allocations WHERE request_id=?1 AND deleted_at IS NULL').bind(r.id).all<{invoice_id:string;amount:number}>()).results;
    const diff=v?differenceText({amount:r.amount,currency:r.currency,paid_at:r.paid_at,family_id:r.family_id,allocations:rows},v):null;
    return conflict('المفتاح ده استخدمته قبل كده ببيانات مختلفة'+(diff?' — '+diff:'')+'. راجع الطلب الموجود، ولو ده طلب جديد ابعت بمفتاح جديد.','idempotency_key_reused');
  }
  return view(db,r);
}
function isConflict(e:unknown){
  return ledgerConflict(e)||/billing_payment_deferral_conflict|UNIQUE constraint failed: (payment_requests|payments|payment_request_allocations)\.|billing_family_closed|billing_allocation_conflict|billing_request_(unavailable|allocation_conflict|confirmation_conflict|rejection_conflict)/i.test(String(e));
}
export async function createRequest(ctx:Ctx,input:unknown):Promise<RequestView>{
  const createdBy=actor(ctx),limit=await allocationLimit(ctx.db),v=normalize(input,limit,true),{key,ref,fingerprint}=await paymentIdentity(v);
  const existing=await byKey(ctx.db,key);if(existing)return requestReplay(ctx.db,existing,fingerprint,createdBy,v);
  // own scope is checked for new requests only; an exact replay by the same creator stays valid after a merge
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  if(ctx.auth.scope==='own'){
    try{await getFamilyScoped(ctx.db,ctx.auth,v.family_id);}catch(e){if(e instanceof ApiError&&e.code==='not_found')throw new ApiError('not_found',REASON_TEXT.family_missing_on_write, 'family_missing_on_write');throw e;}
  }
  checkAllocationLimit(v.allocations.length,limit);
  // 3D2: a stricter pilot default for every creator except a human owner/admin; exact replays above stay valid.
  const p=ctx.auth.principal;
  if(!(p.kind==='user'&&(p.role==='owner'||p.role==='admin'))){
    const days=await readConfig(ctx.db,'finance.backdate_days_sales');
    if(Date.parse(v.paid_at)<ctx.now.getTime()-days*86400000)return invalid('تاريخ الدفع أقدم من المسموح ('+days+' يوم). لو الدفعة قديمة فعلًا، المالك أو المحاسب هو اللي يسجلها.','field_invalid_format','date');
  }
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // حارس التوأم في اللاير المشتركة: أي مسار بيعمل طلب دفع (الشاشة، الـAPI، أي عميل) بيعدّي من هنا.
  const twin=await samePersonPendingTwin(ctx,v,createdBy);
  if(twin)return conflict(twinMessage(twin),'duplicate_record');
  await guardRequestIdentity(ctx,key,ref);await noExistingPayment(ctx,key,ref);await checkPayment(ctx,v);
  if(ctx.auth.scope==='own'){const s=scopeWhere(ctx.auth);ctx.tx.assert('SELECT 1 FROM families WHERE id=? AND deleted_at IS NULL AND '+s.sql,[v.family_id,...s.params]);}
  const id=ulid(),at=ctx.now.toISOString();
  ctx.tx.run("INSERT INTO payment_requests(id,family_id,amount,currency,paid_at,idempotency_key_hash,request_hash,txn_ref_hash,status,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,'pending',?9,?10,?9)",
    [id,v.family_id,v.amount,v.currency,v.paid_at,key,fingerprint,ref,at,createdBy],{entity:'payment_requests',entityId:id,action:'create',after:{family_id:v.family_id,amount:v.amount,currency:v.currency,paid_at:v.paid_at,status:'pending'}});
  for(const a of v.allocations){
    const aid=ulid();
    ctx.tx.run('INSERT INTO payment_request_allocations(id,request_id,invoice_id,currency,amount,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?6)',
      [aid,id,a.invoice_id,v.currency,a.amount,at,createdBy],{entity:'payment_request_allocations',entityId:aid,action:'create',after:{request_id:id,invoice_id:a.invoice_id,currency:v.currency,amount:a.amount}});
  }
  try{await ctx.tx.commit();}catch(e){
    if(!isConflict(e))throw e;
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    const winner=await byKey(ctx.db,key);if(winner)return requestReplay(ctx.db,winner,fingerprint,createdBy,v);
    return conflict('payment request conflicts with existing records','record_changed');
  }
  return {request_id:id,status:'pending',confirmed_payment_id:null};
}
export function requireDecisionAdmin(ctx:Ctx){
  const p=ctx.auth.principal;
  if(p.kind!=='user'||(p.role!=='owner'&&p.role!=='admin'))throw new ApiError('forbidden','payment request decision requires administration','not_permitted');
}
export async function decide(ctx:Ctx,id:string,input:unknown):Promise<RequestView>{
  const decidedBy=actor(ctx);requireDecisionAdmin(ctx);
  if(!isId(id)||!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['decision','reason_code','reason_note','duplicate_ack'].includes(k)))return invalid('invalid payment request decision','field_invalid_format','decision');
  const {decision,reason_code,reason_note,duplicate_ack}=input as Record<string,unknown>;
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const ack=duplicateAck(duplicate_ack);
  if(decision!=='confirm'&&decision!=='reject')return invalid('invalid payment request decision','field_invalid_format','decision');
  if(decision==='confirm'&&(reason_code!==undefined||reason_note!==undefined)||decision==='reject'&&(!isReasonCode(reason_code)||Object.prototype.hasOwnProperty.call(input,'duplicate_ack')))return invalid('invalid payment request reason','field_invalid_format','reason_code');
  const note=decision==='reject'?normalizeReasonNote(reason_note):null;
  const r=await ctx.db.prepare('SELECT * FROM payment_requests WHERE id=?1').bind(id).first<RequestRow>();
  if(!r)throw new ApiError('not_found', REASON_TEXT.payment_not_found, 'payment_not_found');
  if(r.status!=='pending')return conflict('payment request already decided','invalid_state');
  // قرار أحمد ٩ ديسمبر ٢٠٢٦ (٥:٤٠ م): المالك بس يوافق على طلب هو عمله — «موافقة ذاتية» بتتسجل باسمه ووقته في سجل المراجعة.
  // أي دور تاني (أدمن أو غيره) مايقدرش يقرر على طلبه، ولازم أدمن تاني. السبب: مفيش حد فوق المالك، فمنعه كان هيوقف الشغل.
  const selfDecision=r.created_by===decidedBy;
  if(selfDecision&&ctx.auth.principal.kind==='user'&&ctx.auth.principal.role!=='owner')throw new ApiError('forbidden','cannot decide own payment request','maker_checker');
  if(selfDecision)ctx.tx.assert("SELECT 1 FROM payment_requests r JOIN users u ON 'user:'||u.id=?3 AND u.role='owner' WHERE r.id=?1 AND r.status='pending' AND r.family_id=?2 AND r.created_by=?3",[id,r.family_id,decidedBy]);
  else ctx.tx.assert("SELECT 1 FROM payment_requests WHERE id=?1 AND status='pending' AND family_id=?2 AND created_by<>?3",[id,r.family_id,decidedBy]);
  let ledgerWarning:string|undefined;
  let paymentId:string|null=null;const status:Status=decision==='confirm'?'confirmed':'rejected',reason=decision==='reject'?reason_code as string:null,at=ctx.now.toISOString();
  if(decision==='confirm'){
    const allocations=(await ctx.db.prepare('SELECT invoice_id,amount FROM payment_request_allocations WHERE request_id=?1 ORDER BY invoice_id').bind(id).all<AllocationInput>()).results;
    if(allocations.length<1||allocations.length>await allocationLimit(ctx.db)||allocations.some(a=>!isId(a.invoice_id)||!Number.isSafeInteger(a.amount)||a.amount<=0)||allocations.reduce((sum,a)=>sum+a.amount,0)!==r.amount)return conflict('payment request allocations do not match amount');
    // Preserve the original hash across family merges; only the canonical family reference moves.
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    // Confirm only this request's identity; never adopt a historical payment or another reservation.
    await guardRequestIdentity(ctx,r.idempotency_key_hash,r.txn_ref_hash,id);
    await noExistingPayment(ctx,r.idempotency_key_hash,r.txn_ref_hash);
    const planned=await planPayment(ctx,{...r,allocations},{key:r.idempotency_key_hash,ref:r.txn_ref_hash,fingerprint:r.request_hash},{duplicateAck:ack,beforeWrite:async()=>{await guardPossibleDuplicate(ctx,{...r,allocations},ack,id);}});
    paymentId=planned.payment_id;ledgerWarning=planned.ledger_warning;
  }else{
    await guardRejectionReason(ctx,reason,note);
  }
  ctx.tx.run("UPDATE payment_requests SET status=?2,decided_by=?3,decided_at=?4,reason_code=?5,confirmed_payment_id=?6,reason_note=?7,updated_at=?4 WHERE id=?1 AND status='pending'",
    [id,status,decidedBy,at,reason,paymentId,note],{entity:'payment_requests',entityId:id,action:decision,before:{status:'pending'},after:{status,decided_by:decidedBy,amount:r.amount,currency:r.currency,reason_code:reason,confirmed_payment_id:paymentId,...(selfDecision?{self_approval:true}:{}),...(decision==='reject'?{has_reason_note:note!==null}:{})}});
  try{await ctx.tx.commit();}catch(e){if(/billing_request_rejection_conflict/i.test(String(e)))return conflict(REJECTION_CONFLICT,'field_required');if(note!==null&&/family_anonymized/i.test(String(e)))return conflict('payment request conflicts with existing records','record_changed');if(!isConflict(e))throw e;return conflict('payment request conflicts with existing records','record_changed');}
  return {...await view(ctx.db,{...r,status,confirmed_payment_id:paymentId}),...(ledgerWarning?{ledger_warning:ledgerWarning}:{})};
}

// Financial list is for human staff with full read scope only. Explicit projection never exposes internal hashes.
type ListRow=Pick<RequestRow,'id'|'family_id'|'amount'|'currency'|'paid_at'|'status'|'created_by'|'decided_by'|'decided_at'|'reason_code'|'confirmed_payment_id'>&{created_at:string;superseded_payment_id:string|null;system_note:string|null;confirmed_payment_reference:string|null};
export async function listRequests(ctx:Ctx,q:Record<string,string[]|undefined>){
  // قرار ٧ ديسمبر ٢٠٢٦ (تعديل): القراءة بقت على بوابة واحدة — `billing.read` بنطاق all، وهي نفس اللي
  // `readBilling` في الواجهة بيستخدمها. المحاسب بيسجل الدفعات فمحتاج يشوف المعلّق عشان مايسجّلش نفس
  // الدفعة تاني، و`requireDecisionAdmin` لوحده اللي بيمنع الاعتماد والرفض. مفيش لستة أدوار تانية هنا.
  requireScope(ctx.auth,'billing.read');
  if(ctx.auth.principal.kind!=='user')throw new ApiError('forbidden','payment request list requires a staff user','not_permitted');
  return readRequestPage(ctx,q,null);
}
// The mine scope comes only from authenticated identity, never from a query parameter.
export async function listMyRequests(ctx:Ctx,q:Record<string,string[]|undefined>){
  requireRequestScope(ctx);
  const p=ctx.auth.principal;
  if(p.kind!=='user'||!['owner','admin','sales'].includes(p.role))throw new ApiError('forbidden','payment request mine requires a staff user','not_permitted');
  return readRequestPage(ctx,q,'user:'+p.userId);
}
async function readRequestPage(ctx:Ctx,q:Record<string,string[]|undefined>,creator:string|null){
  if(Object.keys(q).some(k=>!['family_id','status','limit','cursor','count'].includes(k)||q[k]?.length!==1))return invalid('invalid query parameters','field_unknown');
  const family=q.family_id?.[0]??null,status=q.status?.[0]??null,cursor=q.cursor?.[0]??'',raw=q.limit?.[0]??'50',limit=Number(raw);
  if((family!==null&&!isId(family))||(q.cursor!==undefined&&!isId(cursor)))return invalid('invalid family or cursor','field_invalid_format');
  if(status!==null&&!['pending','confirmed','rejected'].includes(status))return invalid('invalid payment request status','field_invalid_format','status');
  if(!/^[1-9][0-9]*$/.test(raw)||!Number.isSafeInteger(limit)||limit>MAX_PAGE_SIZE)return invalid('invalid page size','field_invalid_format','limit');
  const columns='id,family_id,amount,currency,paid_at,status,created_at,created_by,'+(creator===null?"decided_by,(SELECT u.name FROM users u WHERE 'user:'||u.id=payment_requests.decided_by) AS decided_by_name,":'')+'decided_at,reason_code,confirmed_payment_id,(SELECT p2.reference FROM payments p2 WHERE p2.id=payment_requests.confirmed_payment_id) AS confirmed_payment_reference,superseded_payment_id,CASE WHEN superseded_payment_id IS NOT NULL AND reason_note=\'superseded by payment \'||superseded_payment_id THEN reason_note END AS system_note';
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Preserve creator status history, but apply live family scope to details and family filters.
  const p=ctx.auth.principal, assignee=creator!==null&&p.kind==='user'&&p.role==='sales'?p.userId:null;
  const visible=assignee===null?'1':`family_id IN (${FAMILY_IDS_ASSIGNED_SQL.replace('?', '?6')})`;
  const sql='SELECT '+columns+', ('+visible+') AS family_visible FROM payment_requests WHERE deleted_at IS NULL AND id>?1 AND (?3 IS NULL OR (family_id=?3 AND ('+visible+'))) AND (?4 IS NULL OR status=?4)'+(creator===null?'':' AND created_by=?5')+' ORDER BY id LIMIT ?2';
  const rows=(await ctx.db.prepare(sql).bind(cursor,limit+1,family,status,...(creator===null?[]:[creator]),...(assignee===null?[]:[assignee])).all<(ListRow|Omit<ListRow,'decided_by'>)&{family_visible:number}>()).results,page=rows.slice(0,limit);
  // قرار المنسق ٧ ديسمبر ٢٠٢٦: صفوف الطلبات كانت بترجع `family_id` بس، فشاشة الاعتماد كانت بتكتب
  // «مش متاح» في كل صف ومحدش يعرف طلب مين. الاسم والحالة من نفس المصدر اللي قايمة الفواتير
  // والمدفوعات بتقرا منه (`familyNameStates`)، ومش بيرجعوا لصف برّه نطاق المندوب ولا لغير المستخدم البشري.
  const human=p.kind==='user';
  const fams=human?await familyNameStates(ctx.db,page.filter(r=>r.family_visible).map(r=>r.family_id)):new Map<string,{name:string|null;state:string}>();
  // One bounded query for invoice allocation details, so administration can review before deciding.
  const visibleIds=page.filter(r=>r.family_visible).map(r=>r.id);
  const allocations=visibleIds.length?(await ctx.db.prepare('SELECT a.request_id,a.invoice_id,a.amount,i.reference AS invoice_reference FROM payment_request_allocations a LEFT JOIN invoices i ON i.id=a.invoice_id WHERE a.deleted_at IS NULL AND a.request_id IN (SELECT value FROM json_each(?1)) ORDER BY a.request_id,a.invoice_id').bind(JSON.stringify(visibleIds)).all<AllocationInput&{request_id:string;invoice_reference:string|null}>()).results:[];
  const byRequest=new Map<string,(AllocationInput&{invoice_reference:string|null})[]>();
  for(const {request_id,invoice_id,amount,invoice_reference} of allocations){const a=byRequest.get(request_id)??[];a.push({invoice_id,amount,invoice_reference});byRequest.set(request_id,a);}
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Only the generated financial link/note is exposed; ordinary free-text rejection notes stay private.
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Apply the existing visibility rule to the new superseded payment link and generated note too.
  const shaped=page.map(({family_visible,superseded_payment_id,system_note,confirmed_payment_reference,...r})=>{
    const live=family_visible?fams.get(r.family_id):undefined;
    const names={family_name:human&&family_visible?live?.name??null:null,family_name_state:human&&family_visible?live?.state??'unknown':'restricted'};
    return family_visible?{...r,...names,...(confirmed_payment_reference?{confirmed_payment_reference}:{}),...(superseded_payment_id?{superseded_payment_id,reason_note:system_note}:{}),allocations:byRequest.get(r.id)??[]}:{...r,...names,family_id:null,amount:null,currency:null,confirmed_payment_id:null,allocations:[]};
  });
  // عيب 7 ديسمبر 2026: القايمة كانت بتعرض عدّاد الصفحة بس. الإجمالي بيتحسب بنفس الفلتر (من غير المؤشر)
  // وبس لما الكلاينت يطلبه بـcount=1 — عشان أي عميل قديم مايتغيرش عنده حاجة.
  const wantCount=q.count?.[0]==='1';
  if(q.count!==undefined&&!wantCount)return invalid('count must be 1','field_invalid_format','count');
  const total=wantCount?(await ctx.db.prepare('SELECT COUNT(*) AS n FROM payment_requests WHERE deleted_at IS NULL AND (?1 IS NULL OR (family_id=?1 AND ('+visible.replace('?6','?4')+'))) AND (?2 IS NULL OR status=?2)'+(creator===null?'':' AND created_by=?3')).bind(family,status,...(creator===null?[]:[creator]),...(assignee===null?[]:[assignee])).first<{n:number}>())?.n??0:undefined;
  return {rows:shaped,next_cursor:rows.length>limit?page[page.length-1]!.id:null,...(total!==undefined?{total}:{})};
}
