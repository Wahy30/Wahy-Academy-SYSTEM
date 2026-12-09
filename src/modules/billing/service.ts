// Partial Task 9 — Billing Slice 1 (A), UNREVIEWED. No invoice issuing, refunds or automatic charging.
import { invoiceState,mirrorInvoiceStatus } from './invoice-state';
import { ApiError, type Authorization } from '../../contracts/api';
import type { Tx } from '../../contracts/module';
import type { Role } from '../../contracts/types';
import { ulid } from '../../shared/ulid';
import { addDays, CAIRO_TZ, zonedToUtc, cairoToday } from '../../shared/time';
import { REASON_TEXT } from '../../shared/reason-text';
import { readConfig } from '../../config/read';
import { familyNameStates } from '../families/queries';
import { PAYMENT_WITHOUT_JOURNAL_WARNING } from './payment-journal-alert';
import { ASSERT_INVOICE, DOCUMENT_FILTER_KEYS, LIVE_FAMILY_SQL, SETTLEMENT_FILTER_KEYS, byKey, countRows, futureInvoiceTotals, invoiceRows, invoiceSettlement, listRows, paymentView, settlementCounts, type AllocationView, type PaymentView } from './queries';
import { allocationLimit, checkAllocationLimit, conflict, invalid, isId, MAX_PAGE_SIZE, moneyText, normalize, sha256, type PaymentInput } from './validation';
import { reasonText } from '../../shared/reason-text';
import { sourceEnabled,stageNewPaymentLedger } from './ledger-legacy';
import { ledgerAuth,guardActor,ledgerConflict,paymentWriteAuth,DIRECT_PAYMENT_ROLES } from './ledger-common';
import { guardPossibleDuplicate } from './duplicates';
import { differenceText } from './idempotency-diff';
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export interface Ctx{db:D1Database;tx:Tx;auth:Authorization;now:Date;appEnv?:unknown}
type BillingPermission='billing.read'|'billing.recordPayment'|'billing.creditNoteApprove'|'billing.paymentRequestApprove'|'billing.staffAnonymize'|'billing.ledgerHealth';
/** بيقبل صلاحية واحدة أو أكتر: الراوت بيسجّل الصلاحية اللي الميدلوير منحها، والدالة بتتحقق إنها واحدة من صلاحياتها المسموحة (مش أي صلاحية تانية بنفس النطاق). */
export function requireScope(auth:Authorization,permission:BillingPermission|readonly BillingPermission[]){
  const allowed:readonly BillingPermission[]=Array.isArray(permission)?permission:[permission as BillingPermission];
  if(!allowed.includes(auth.permission as BillingPermission)||auth.scope!=='all')throw new ApiError('forbidden','billing scope is not supported','not_permitted');
}
async function replay(db:D1Database,key:string,fingerprint:string,v:PaymentInput,actor:string):Promise<PaymentView|null>{
  const p=await byKey(db,key);if(!p)return null;
  // عيب 7 ديسمبر 2026: الشخص ما كانش بيتقارن أصلًا في المسار ده، والرسالة كانت «حد تاني عدّل السجل».
  if(p.deleted_at!==null)return conflict('الدفعة اللي بالمفتاح ده اتلغت. استخدم مفتاح جديد لو هتسجل دفعة تانية.','record_changed');
  if(p.created_by!==undefined&&p.created_by!==actor)return conflict('المفتاح ده مستخدم في دفعة سجلها شخص آخر. استخدم مفتاح جديد.','idempotency_key_reused');
  if(p.request_hash!==fingerprint){
    const saved=await paymentView(db,p);
    const diff=differenceText({amount:saved.amount,currency:saved.currency,paid_at:v.paid_at,family_id:p.family_id,allocations:saved.allocations},v);
    return conflict('المفتاح ده استخدمته قبل كده ببيانات مختلفة — '+diff+'. راجع الدفعة المسجلة، ولو دي دفعة جديدة ابعت بمفتاح جديد.','idempotency_key_reused');
  }
  const saved=await paymentView(db,p),requested=new Map(v.allocations.map(a=>[a.invoice_id,a.amount]));
  if(saved.amount!==v.amount||saved.currency!==v.currency||saved.allocations.length!==v.allocations.length||saved.allocations.some(a=>requested.get(a.invoice_id)!==a.amount)||await db.prepare('SELECT 1 FROM ledger_payment_allocation_audit_issues WHERE source_id=?1').bind(p.id).first())return conflict('recorded payment allocation facts differ','record_changed');
  return saved;
}
const CASH_ACCOUNT_SQL="SELECT 1 FROM ledger_accounts WHERE id=?1 AND active=1 AND is_cash_type=1 AND account_type='asset'";
export type PaymentFacts=Pick<PaymentInput,'family_id'|'amount'|'currency'|'paid_at'|'allocations'|'account_id'|'external_ref'>;
export async function paymentIdentity(v:PaymentInput){
  const key=await sha256('billing:key:'+v.idempotency_key),ref=v.txn_ref===null?null:await sha256('billing:ref:'+v.txn_ref);
  const fingerprint=await sha256(JSON.stringify(v.account_id===undefined?[v.family_id,v.amount,v.currency,v.paid_at,ref,v.allocations]:[v.family_id,v.amount,v.currency,v.paid_at,ref,v.allocations,v.account_id]));
  return {key,ref,fingerprint};
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Permanent reservation across request states. Confirmation may consume only its own reservation.
const NO_OTHER_REQUEST='SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM payment_requests WHERE (idempotency_key_hash=?1 OR txn_ref_hash=?2) AND (?3 IS NULL OR id<>?3))';
async function checkRequestIdentity(db:D1Database,key:string,ref:string|null,exceptId:string|null=null){
  if(!await db.prepare(NO_OTHER_REQUEST).bind(key,ref,exceptId).first())return conflict(undefined,'duplicate_record');
}
export async function guardRequestIdentity(ctx:Ctx,key:string,ref:string|null,exceptId:string|null=null){
  await checkRequestIdentity(ctx.db,key,ref,exceptId);
  ctx.tx.assert(NO_OTHER_REQUEST,[key,ref,exceptId]);
}
// دين تقني (قرار أحمد 5 ديسمبر): الدفعة الأكبر من المستحق بتترفض، والرصيد الدائن غير المخصص غير مدعوم.
// السبب إن طبقة المطابقة بتشترط amount = Σallocations: ledger_legacy_payment_facts (0038:341) و
// ledger_legacy_payment_expected_lines (0095:46) وتريجرات billing_payment_reversal_allocated/_payment (0038:70,79)
// كلها بتفرض إن العكس = مبلغ الدفعة = مجموع التخصيصات، فمفيش مسار يحوّل جزء من دفعة لرصيد دائن.
// الحل المطلوب: credit_ledger.source_type='payment' + تعديل الأربعة كائنات دول، في بيلد مستقل بخطة ترحيل.
// Read and guard the same current balances for request creation and actual recording. No business writes here.
export async function checkPayment(ctx:Ctx,v:PaymentFacts){
  // 3D1: configurable clock skew, with an invariant five-minute ceiling. Exact replays bypass this check.
  const skew=Math.min(5,await readConfig(ctx.db,'finance.future_skew_minutes'));
  if(Date.parse(v.paid_at)>ctx.now.getTime()+skew*60*1000)return invalid('paid_at must not be more than '+skew+' minutes in the future','paid_at_future','date');
  const live=await ctx.db.prepare(LIVE_FAMILY_SQL).bind(v.family_id).first();
  // ٨ ديسمبر ٢٠٢٦: كان invalid_state، فالنص الإنجليزي 'family unavailable' مبيوصلش للعميل والرسالة
  // بتقول «الإجراء مش متاح» بدل السبب. بقى له كوده ونصه العربي في القاموس.
  if(!live)return conflict('family unavailable','family_unavailable');
  const rows=await invoiceRows(ctx.db,v.allocations.map(a=>a.invoice_id)),byId=new Map(rows.map(r=>[r.id,r]));
  const allocations:AllocationView[]=v.allocations.map(a=>{
    const i=byId.get(a.invoice_id);
    // Uniform error: sales cannot use this route to read another family's invoice details or balance.
    // ٨ ديسمبر ٢٠٢٦: الأربعة كانوا سبب واحد (`invalid_state`) فالشاشة كانت بتقول «الإجراء مش متاح» من غير ما
    // تسمّي السبب الحقيقي. بقى لكل فرع سببه، والنص العربي بييجي من القاموس الواحد في shared/reason-text.ts.
    // «مش موجودة» و«أسرة تانية» **نفس** السبب عن قصد: الرسالة مينفعش تفرّق بينهم، وإلا موظف مبيعات يعرف
    // برقم فاتورة إنها موجودة عند أسرة تانية (نفس سبب التعليق الأصلي على السطر ده).
    if(!i||i.family_id!==v.family_id)return conflict('invoice cannot accept allocation','invoice_not_allocatable');
    if(i.currency!==v.currency)return conflict('invoice cannot accept allocation','currency_mismatch');
    if(!Number.isSafeInteger(i.total)||!Number.isSafeInteger(i.allocated)||!Number.isSafeInteger(i.cash)||i.allocated<0||i.cash<0||i.cash>i.allocated)return conflict('invoice cannot accept allocation','invoice_totals_invalid');
    // قرار المنسق 7 ديسمبر 2026: الرفض بيتقرر من المتبقي الحقيقي مش من شكل الحالة المخزّنة. الفاتورة اللي
    // اتقفلت بإشعار دائن متبقيها صفر، والرسالة لازم تقول كده بدل «الحالة مش مناسبة».
    const dueLeft=i.total-i.allocated;
    // ٨ ديسمبر ٢٠٢٦ (قرار المالك): `invalid_state` كان بيغطي حالتين مختلفتين — فاتورة ملغاة، وفاتورة ملهاش
    // متبقي. بقى لكل واحدة سببها (`invoice_void` / `invoice_fully_paid`) ونصها العربي في القاموس الواحد،
    // والمتبقي/رقم الفاتورة بيتبعتوا كـparams بدل ما يتكتبوا بإيد في الجملة.
    if(i.status==='void')return conflict(reasonText('invoice_void',{...(i.reference?{ref:i.reference}:{})}),'invoice_void');
    if(dueLeft<=0)return conflict(reasonText('invoice_fully_paid',{left:moneyText(0,i.currency),closed:i.allocated-i.cash>0?'credit':'paid',...(i.reference?{ref:i.reference}:{})}),'invoice_fully_paid');
    // QA المرحلة 2 (5 ديسمبر): التخصيص الأكبر من المتبقي بياخد سبب الرصيد (والرسالة العربية بتقول إن الرصيد مش كافي)،
    // مع الحفاظ على نفس كود الخطأ ونفس نص الرسالة عشان مفيش عميل أو اختبار يتكسر.
    // عيب 7 ديسمبر 2026: الرسالة كانت عامة («الحالة مش مناسبة») — لازم تقول المتبقي الفعلي (X).
    // ٨ ديسمبر ٢٠٢٦: كان للكود ده نصين (واحد هنا وواحد في reason-text.ts) — بقى نص واحد في المكان الواحد،
    // والمبلغ المتبقي بيتبعت كـparams.left بدل ما يتكتب بإيد في جملة تانية.
    if(a.amount>i.total-i.allocated)return conflict(reasonText('amount_exceeds_due',{left:moneyText(i.total-i.allocated,i.currency),...(i.reference?{ref:i.reference}:{})}),'amount_exceeds_due');
    // رقم الفاتورة المقروء بيتبعت بس لما يكون مخزّن (كل الفواتير الصادرة عندها رقم من 0137/0139)؛ الغياب = «غير متاح» في الشاشة.
    // الحالة بعد التسجيل بتتشتق من الفلوس الحقيقية + المخصوم بنفس الدالة الواحدة، مش شرط خامس.
    const st=invoiceState({total:i.total,paid:i.cash+a.amount,credited:i.allocated-i.cash,void:false});
    const after=mirrorInvoiceStatus(st,i.allocated+a.amount) as 'partial'|'paid';
    return {invoice_id:a.invoice_id,amount:a.amount,status:after,...(i.reference?{invoice_reference:i.reference}:{})};
  });
  ctx.tx.assert(LIVE_FAMILY_SQL,[v.family_id]);
  for(const a of allocations){const i=byId.get(a.invoice_id)!;ctx.tx.assert(ASSERT_INVOICE,[i.id,i.family_id,i.currency,i.total,i.status,i.allocated]);}
  return {byId,allocations};
}
// Prepare financial writes in the caller's transaction; the caller owns commit/replay policy.
export async function planPayment(ctx:Ctx,v:PaymentFacts,{key,ref,fingerprint}:Awaited<ReturnType<typeof paymentIdentity>>,options:{beforeWrite?:()=>Promise<void>;duplicateAck?:boolean}={}):Promise<PaymentView>{
  const {byId,allocations}=await checkPayment(ctx,v);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  await options.beforeWrite?.();
  const ledgerActive=await sourceEnabled(ctx.db,'payment');
  ctx.tx.assert("SELECT 1 FROM financial_source_types WHERE code='payment' AND active=?1",[ledgerActive?1:0]);
  if(ledgerActive)guardActor(ctx,await paymentWriteAuth(ctx));
  const accountId=v.account_id??null;
  if(accountId!==null){
    if(!await ctx.db.prepare(CASH_ACCOUNT_SQL).bind(accountId).first())return conflict('receiving account must be an active cash-type asset account','invalid_state');
    ctx.tx.assert(CASH_ACCOUNT_SQL,[accountId]);
  }
  // مرجع العملية الخارجي (قرار 7 ديسمبر 2026): نفس المرجع على نفس الحساب/العملة = مرفوض برسالة واضحة.
  // الفهرس الفريد في 0182 هو الحارس الأخير لو اتنين سجّلوا في نفس اللحظة.
  const externalRef=v.external_ref??null;
  if(externalRef!==null){
    const dup=await ctx.db.prepare("SELECT 1 FROM payments WHERE external_ref=?1 AND currency=?2 AND COALESCE(account_id,'')=COALESCE(?3,'') AND deleted_at IS NULL").bind(externalRef,v.currency,accountId).first();
    if(dup)return conflict('payment external reference already used','duplicate_record','external_ref');
    ctx.tx.assert("SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM payments WHERE external_ref=?1 AND currency=?2 AND COALESCE(account_id,'')=COALESCE(?3,'') AND deleted_at IS NULL)",[externalRef,v.currency,accountId]);
  }
  const paymentId=ulid(),at=ctx.now.toISOString(),actor=ctx.tx.actor;
  // 0141 (قرار أحمد، رِلي المنسق 1:22 ص): رقم مقروء PAY/YYYY/NNNNN بعدّاد سنوي مستقل، زي الفواتير — بيتخزن وقت التسجيل
  // ومبيتشتقش من المعرف. الفهرس الفريد (journal, reference) هو الضمان الصارم، والقراءة بتاخد أعلى رقم في النطاق.
  const year=cairoToday(ctx.now).slice(0,4),prefix='PAY/'+year+'/';
  const maxRef=(await ctx.db.prepare("SELECT MAX(CAST(SUBSTR(reference,LENGTH(reference)-4) AS INTEGER)) AS m FROM payments WHERE journal='PAY' AND reference LIKE ?1").bind(prefix+'%').first<{m:number|null}>())?.m??0;
  const reference=prefix+String(maxRef+1).padStart(5,'0');
  ctx.tx.run("INSERT INTO payments(id,family_id,kind,amount,currency,paid_at,idempotency_key_hash,request_hash,txn_ref_hash,created_at,updated_at,created_by,account_id,journal,reference,external_ref) VALUES(?1,?2,'payment',?3,?4,?5,?6,?7,?8,?9,?9,?10,?11,'PAY',?12,?13)",
    [paymentId,v.family_id,v.amount,v.currency,v.paid_at,key,fingerprint,ref,at,actor,accountId,reference,externalRef],
    {entity:'payments',entityId:paymentId,action:'create',after:{family_id:v.family_id,kind:'payment',amount:v.amount,currency:v.currency,paid_at:v.paid_at,reference,...(accountId!==null?{account_id:accountId}:{}),...(externalRef!==null?{external_ref:externalRef}:{}),...(options.duplicateAck?{duplicate_ack:true}:{})}});
  for(const a of allocations){
    const allocationId=ulid(),old=byId.get(a.invoice_id)!;
    ctx.tx.run('INSERT INTO payment_allocations(id,payment_id,invoice_id,currency,amount,invoice_status_after,created_at,updated_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?7,?8)',
      [allocationId,paymentId,a.invoice_id,v.currency,a.amount,a.status,at,actor],
      {entity:'payment_allocations',entityId:allocationId,action:'create',after:{payment_id:paymentId,invoice_id:a.invoice_id,amount:a.amount,currency:v.currency,invoice_status_after:a.status}});
    ctx.tx.run('UPDATE invoices SET status=?2,updated_at=?3 WHERE id=?1 AND deleted_at IS NULL AND status=?4',
      [a.invoice_id,a.status,at,old.status],{entity:'invoices',entityId:a.invoice_id,action:'update',before:{status:old.status},after:{status:a.status}});
  }
  // A19: active payment ledger is posted in the same batch as the actual receipt.
  if(ledgerActive)await stageNewPaymentLedger(ctx,paymentId,v);
  ctx.tx.emit('payment.recorded',{paymentId,familyId:v.family_id,amountMinor:v.amount,currency:v.currency});
  return {payment_id:paymentId,reference,amount:v.amount,currency:v.currency,allocations,...(ledgerActive?{}:{ledger_warning:PAYMENT_WITHOUT_JOURNAL_WARNING})};
}
/** مبلغ بالوحدات الصغرى ← نص مقروء للرسالة العربية (مثال: 1,200.00 USD). */
export async function record(ctx:Ctx,input:unknown):Promise<PaymentView>{
  const p=ctx.auth.principal;
  // قرار 7 ديسمبر 2026 (أحمد على الستيدج: المحاسب عنده billing.recordPayment في /api/auth/me وبياخد 403):
  // تسجيل الدفعة شغل المحاسب بالتعريف — البوابة بتتحقق من الصلاحية مش من اسم الدور. المبيعات لسه ممنوعة
  // (own scope مش كتابة مباشرة)، والمرتجعات/الإلغاء/الإقفال بواباتهم زي ما هي.
  if(p.kind==='user'&&!DIRECT_PAYMENT_ROLES.includes(p.role))throw new ApiError('forbidden','direct payment requires administration','not_permitted');
  requireScope(ctx.auth,'billing.recordPayment');
  if(p.kind!=='user')throw new ApiError('forbidden','direct payment requires administration','not_permitted');
  const limit=await allocationLimit(ctx.db),v=normalize(input,limit,true,true),identity=await paymentIdentity(v),{key,ref,fingerprint}=identity;
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // DECISIONS.md Q31: permanent idempotency; request-owned identity is never a direct-route replay.
  await guardRequestIdentity(ctx,key,ref);
  const existing=await replay(ctx.db,key,fingerprint,v,ctx.tx.actor);if(existing){await checkRequestIdentity(ctx.db,key,ref);return existing;}
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Acknowledgment never overrides a permanent reference collision.
  if(ref!==null&&await ctx.db.prepare('SELECT 1 FROM payments WHERE txn_ref_hash=?1 AND idempotency_key_hash<>?2').bind(ref,key).first())return conflict(undefined,'duplicate_record');
  checkAllocationLimit(v.allocations.length,limit);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  let pending:Awaited<ReturnType<typeof guardPossibleDuplicate>>=[];
  // الإقرار بيسجّل الدفعة المنفصلة بس — مفيش رفض تلقائي للطلبات المطابقة بدون دليل إيصال؛ الطلب يفضل معلق لمراجعة منفصلة.
  const result=await planPayment(ctx,v,identity,{duplicateAck:v.duplicate_ack,beforeWrite:async()=>{pending=await guardPossibleDuplicate(ctx,v,v.duplicate_ack===true,null,true);}});
  try{await ctx.tx.commit();}
  catch(e){
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    if(pending.length&&/family_anonymized/i.test(String(e)))return conflict(undefined,'duplicate_record');
    if(!ledgerConflict(e)&&!/UNIQUE constraint failed: payments\.|billing_family_closed|billing_allocation_conflict|billing_payment_deferral_conflict|billing_request_(rejection_conflict|supersede_conflict)/i.test(String(e)))throw e;
    const winner=await replay(ctx.db,key,fingerprint,v,ctx.tx.actor);if(winner){await checkRequestIdentity(ctx.db,key,ref);return winner;}
    return conflict('payment conflicts with existing records','record_changed');
  }
  return result;
}
export async function list(ctx:Ctx,kind:'invoices'|'payments',q:Record<string,string[]|undefined>){
  requireScope(ctx.auth,'billing.read');
  // عيب 7 ديسمبر 2026: أي مفتاح زيادة كان بيرفض الطلب كله بـfield_unknown («الصفحة مش متزامنة»)،
  // فالفلتر الصح (status) كان يبان مرفوض. دلوقتي الرفض بيسمّي المفتاح، والرسالة بتقول «مش مدعوم».
  const unsupported=Object.keys(q).find(k=>!['family_id','limit','cursor','status','reference','count','review','q','currency','from','to','settlement','document'].includes(k)||q[k]?.length!==1);
  if(unsupported!==undefined)return invalid(REASON_TEXT.filter_unsupported,'filter_unsupported',unsupported);
  const status=q.status?.[0]??null,family=q.family_id?.[0]??null,cursor=q.cursor?.[0]??'',raw=q.limit?.[0]??'50',limit=Number(raw);
  if((family!==null&&!isId(family))||(q.cursor!==undefined&&!isId(cursor)))return invalid('المعرّف في الفلتر مش صحيح. راجع الفلتر أو حمّل الصفحة تاني.','field_invalid_format');
  if(status!==null&&(kind!=='invoices'||!['open','partial','paid','void'].includes(status)))return invalid('الحالة المطلوبة مش في القايمة. اختار حالة من اللي بتظهر في الشاشة.','field_invalid_format','status');
  // 0140 (أحمد 12:48 ص): الشاشة بتقبل رقم الفاتورة (INV/YYYY/NNNNN أو INV-XXXXXXXX) بدل المعرّف الداخلي.
  // فلتر «مراجعة مطلوبة» (QA المحاسب 5 ديسمبر): invoices بس، والقيمة الوحيدة المقبولة required.
  const review=q.review?.[0]??null;
  if(review!==null&&(kind!=='invoices'||review!=='required'))return invalid('فلتر «مراجعة مطلوبة» للفواتير بس، والقيمة الوحيدة المقبولة required.','field_invalid_format','review');
  const ref=q.reference?.[0]??null;
  if(ref!==null&&(kind!=='invoices'||!/^(INV-[A-Za-z0-9]{8}|INV\/\d{4}\/\d{5})$/.test(ref)))return invalid('رقم الفاتورة مش بالصيغة المتوقعة (INV/2026/00001 أو INV-XXXXXXXX).','field_invalid_format','reference');
  // أقصى حجم صفحة 100 — الرسالة بتقول الحد بدل «القيمة مش بالصيغة الصح».
  if(!/^[1-9][0-9]*$/.test(raw)||!Number.isSafeInteger(limit)||limit>MAX_PAGE_SIZE)return invalid('أقصى حجم للصفحة '+MAX_PAGE_SIZE+' صف. قلّل limit وجرّب تاني.','filter_unsupported','limit');
  // فلتر حالة التسوية (طلب المنسق 4:08 م): الشريحة بتفلتر القايمة على السيرفر بنفس تصنيف العرض.
  // «ملغاة» مقبولة هنا كمان عشان مجموع العدّادات يساوي إجمالي القايمة، والملغاة مالهاش حالة تسوية.
  const settle=q.settlement?.[0]??null;
  if(settle!==null&&(kind!=='invoices'||!SETTLEMENT_FILTER_KEYS.includes(settle as never)))return invalid('حالة التسوية المطلوبة مش في القايمة. اختار شريحة من اللي بتظهر في الشاشة.','filter_unsupported','settlement');
  // فلتر حالة المستند (قرار أحمد 7 ديسمبر 2026): «فواتير صادرة غير مسددة» و«الفواتير الصادرة» تابين في المنيو
  // بقى لكل واحد فلتره — «صادرة» = مش ملغاة، و«ملغاة» = الملغاة بس. القيمة التانية مرفوضة بالاسم.
  const doc=q.document?.[0]??null;
  if(doc!==null&&(kind!=='invoices'||!DOCUMENT_FILTER_KEYS.includes(doc as never)))return invalid('حالة المستند المطلوبة مش في القايمة (issued أو void). اختار من اللي بيظهر في الشاشة.','filter_unsupported','document');
  const cur=q.currency?.[0]??null;
  if(cur!==null&&(cur!=='USD'&&cur!=='EGP'))return invalid('العملة لازم تكون USD أو EGP.','filter_unsupported','currency');
  // بحث نصي على السيرفر: بيدخل في نفس فلتر القايمة والعدّ، فالندّافة والعدّاد بيتقاسوا عليه (عيب QA 5 ديسمبر).
  const qRaw=q.q?.[0]??null,search=qRaw===null?null:qRaw.trim();
  if(search!==null&&(search.length===0||search.length>60))return invalid('البحث من حرف واحد لـ60 حرف.','field_invalid_format','q');
  // فلتر تاريخ القبض (7 ديسمبر 2026): تواريخ القاهرة، والحد الأعلى مفتوح على بداية اليوم اللي بعد to.
  const fromRaw=q.from?.[0]??null,toRaw=q.to?.[0]??null;
  if((fromRaw!==null||toRaw!==null)&&kind!=='payments')return invalid('فلتر التاريخ للدفعات بس. شيل from/to من قايمة الفواتير.','filter_unsupported',fromRaw!==null?'from':'to');
  const isDay=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v));
  if(fromRaw!==null&&!isDay(fromRaw))return invalid('تاريخ البداية مش تاريخ صحيح (YYYY-MM-DD).','field_invalid_format','from');
  if(toRaw!==null&&!isDay(toRaw))return invalid('تاريخ النهاية مش تاريخ صحيح (YYYY-MM-DD).','field_invalid_format','to');
  if(fromRaw!==null&&toRaw!==null&&fromRaw>toRaw)return invalid('بداية الفلتر بعد نهايته. صحّح التاريخين وجرّب تاني.','field_invalid_format','from');
  const fromIso=fromRaw===null?null:zonedToUtc(fromRaw,'00:00',CAIRO_TZ).toISOString();
  const toIso=toRaw===null?null:zonedToUtc(addDays(toRaw,1),'00:00',CAIRO_TZ).toISOString();
  const rows=await listRows(ctx.db,kind,family,cursor,limit+1,status,ref,review,search,cur,fromIso,toIso,settle,doc),page=rows.slice(0,limit) as ({id:string;family_id:string;total?:number;status?:string;allocated?:number})[];
  // Family names for any human user who holds billing.read (route-guarded: owner, admin, accountant). Decision 5 Dec: whoever may view the invoice sees the name.
  // Service tokens get null with state 'restricted'. Anonymized cards give null with state 'erased'.
  const p=ctx.auth.principal,human=p.kind==='user';
  // الفاتورة الصادرة مستند: اسمها وحالتها من اللقطة المخزنة وقت الإصدار، من نفس المصدر اللي /document بيقرا منه.
  // الاسم الحالي بيتبدل بإعادة تسمية الأسرة، فمينفعش يظهر جنب رقم فاتورة صادرة (عيب QA 5 ديسمبر).
  const fams=human&&kind!=='invoices'?await familyNameStates(ctx.db,page.map(r=>r.family_id)):new Map<string,{name:string|null;state:string}>();
  const shaped=page.map(r=>{
    const row=r as typeof r & {family_name_snapshot?:string|null;family_name_state_snapshot?:string|null};
    // الأعمدة المخزنة نفسها مبتطلعش في جسم الرد — القايمة بتاخد الاسم والحالة بس.
    const {family_name_snapshot,family_name_state_snapshot,...plain}=row;
    const live=fams.get(r.family_id);
    const name=kind==='invoices'?family_name_snapshot??null:live?.name??null;
    const state=kind==='invoices'?family_name_state_snapshot??'unknown':live?.state??'unknown';
    const base={...plain,family_name:human?name:null,family_name_state:human?state:'restricted'};
    // 7 ديسمبر 2026 (ميوس): القايمة كانت مفيهاش أي علم إن الدفعة اتعكست، فمقدرش يعزل فرق
    // /billing/payments عن revenue-series. reversed=true معناها فيه عكس مكتمل (بقيد/إيصال) على الدفعة.
    // ملف مطابقة الدفعات/الإيراد (7 ديسمبر 2026): boolean لوحده مبيشرحش رقم. reversed كائن بتاريخ ومبلغ وmode،
    // وdeferred هو اللي بيفسّر فرق «اتقبضت نوفمبر واترحّلت ديسمبر»، وunallocated فلوس دخلت ومش مربوطة بفاتورة.
    if(kind!=='invoices'){
      const p2=base as {reversed?:number|null;reversal_mode?:string|null;reversal_date?:string|null;reversal_amount?:number|null;deferred_posting_date?:string|null;deferred_original_date?:string|null;deferred_reason_code?:string|null;deferred_evidence_valid?:number|null;unallocated?:number|null};
      const {reversal_mode,reversal_date,reversal_amount,deferred_posting_date,deferred_original_date,deferred_reason_code,deferred_evidence_valid,unallocated,...rest}=p2;
      return {...rest,
        reversed:{reversed:rest.reversed===1,reversal_mode:reversal_mode??null,reversal_date:reversal_date??null,reversal_amount:reversal_amount??null},
        // السبب المخزّن بس، وبس لما التأجيل مستنده قفل حقيقي (`valid=1`) — وإلا مفيش سبب نقوله.
        // قبل كده كان مكتوب بالحرف `closed_period_late_receipt` لأي صف تأجيل، وده كان بيدّي سبب غلط لفرق تاريخ.
        deferred:deferred_posting_date?{posting_date:deferred_posting_date,original_date:deferred_original_date??null,reason_code:deferred_evidence_valid===1?(deferred_reason_code??null):null}:null,
        unallocated:unallocated===1};
    }
    if((base as {reference?:string|null}).reference==null)console.error('posted invoice without stored reference',JSON.stringify({invoice_id:r.id}));
    const {allocated,cash,...rest}=base as typeof base & {cash?:number},total=r.total!;
    // قرار المنسق 7 ديسمبر 2026: القايمة بترجّع حالة المستند وحالة التسوية مشتقتين من نفس أرقام المستند،
    // فمفيش عمود مخزّن بيوصل للمستخدم. `status` فاضل في الرد للتوافق مع العملاء القدام.
    const cashN=typeof cash==='number'?cash:NaN,allocN=typeof allocated==='number'?allocated:NaN;
    const settleState=Number.isSafeInteger(cashN)&&Number.isSafeInteger(allocN)&&allocN>=0&&cashN>=0&&cashN<=allocN
      ?invoiceState({total,paid:cashN,credited:allocN-cashN,void:r.status==='void'}):null;
    const remaining=r.status==='void'?0:Number.isSafeInteger(allocated)&&allocated!>=0&&allocated!<=total?total-allocated!:null;
    // FIN-47: paid_amount نقدي بس زي المستند، والمسدد الكلي في settled — اسمين لرقمين مختلفين، مش اسم واحد لرقمين.
    return {...rest,document:settleState?.document??(r.status==='void'?'void':'issued'),settlement:settleState?.settlement??null,credited_amount:settleState?settleState.creditedAmount:null,paid_amount:Number.isSafeInteger(cash)?cash:null,settled:Number.isSafeInteger(allocated)?allocated:null,remaining};
  });
  // «1-80 / الإجمالي»: العدّ بيتحسب على نفس الفلاتر، وبيتبعت بس لما الشاشة تطلبه (count=1) عشان شكل الرد القديم ما يتغيرش.
  const wantTotal=q.count?.[0]==='1';
  // المطابقة الآلية محتاجة العدد مع كل صفحة (AC7): لما from/to موجودين العدد بيتبعت دايمًا.
  const total=(wantTotal||fromRaw!==null||toRaw!==null)?await countRows(ctx.db,kind,family,status,ref,review,search,cur,fromIso,toIso,settle,doc):undefined;
  // «منها N فواتير لفترات مستقبلية»: العدّ من السيرفر على نفس الفلاتر — الفواتير المستقبلية مش لازم تبقى في الصفحة المحمّلة.
  const future=wantTotal&&kind==='invoices'?await futureInvoiceTotals(ctx.db,family,status,ref,review,search):undefined;
  // قرار اللجنة 7 ديسمبر 2026: عدّادات حالات التسوية من السيرفر على نفس الفلتر (مش من الصفحة المحمّلة)،
  // ومجموعها = total بحكم إنها نفس الفلتر ونفس الصفوف ونفس دالة الحالة.
  const counts=wantTotal&&kind==='invoices'?await settlementCounts(ctx.db,family,status,ref,review,search,cur):undefined;
  return {rows:shaped,next_cursor:rows.length>limit?page[page.length-1]!.id:null,...(total===undefined?{}:{total}),...(future===undefined?{}:{future_total:future}),...(counts?{settlement_counts:counts}:{})};
}

/**
 * بيانات الفاتورة الصادرة لصورة الفاتورة: من السجل المخزن (invoices + invoice_lines) مش من الذاكرة. billing.read بس.
 * الخصم لكل بند = خصم البند + نصيبه من خصم الفاتورة (متخزن مجمّع). مسودة/مش موجودة ← 404.
 */
export async function invoiceDocument(ctx:Ctx,id:string){
  requireScope(ctx.auth,'billing.read');
  if(!isId(id))return invalid('invalid invoice id','field_invalid_format');
  const inv=await ctx.db.prepare('SELECT id,family_id,reference,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,family_name_snapshot,family_name_state_snapshot FROM invoices WHERE id=?1 AND deleted_at IS NULL').bind(id).first<{family_name_snapshot:string|null;family_name_state_snapshot:string|null;id:string;family_id:string;reference:string|null;period_start:string;period_end:string;due_date:string;currency:string;subtotal:number;discount_total:number;total:number;status:string;created_at:string}>();
  if(!inv){
    // مسودة: لسه متصدرتش، مفيش صورة. بنرجّع حالتها بس (من التاريخ، آخر نسخة).
    // family_id مع الحالة: دايالوج المسودة بيقدّم زر «فتح شاشة الإصدار» للأسرة صاحبة المسودة (طلب أحمد ٢:٢٠ ص)
    const d=await ctx.db.prepare('SELECT h.status AS status,h.invoice_id AS invoice_id,d.family_id AS family_id,d.reference AS reference FROM invoice_draft_history h JOIN invoice_drafts d ON d.id=h.draft_id WHERE h.draft_id=?1 ORDER BY h.version DESC LIMIT 1').bind(id).first<{status:string;invoice_id:string|null;family_id:string;reference:string|null}>();
    if(!d)throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
    return {draft:{status:d.status,invoice_id:d.invoice_id,family_id:d.family_id,reference:d.reference}}; // المرجع من العمود بس: مسودة بلا مرجع مخزن ← null والشاشة بتقول «مسودة» (رِلي المنسق 7:35 م)
  }
  // ٠٢٠٧ (٩ ديسمبر ٢٠٢٦، قرار المالك): رقم الاشتراك على بند الفاتورة. كل بند = اشتراك واحد
  // (invoice_lines.subscription_id إجباري وصف واحد لكل اشتراك، وSUB_LINE_NO_OVERLAP_SQL بيمنع بندين
  // لنفس الاشتراك في فترات متداخلة)، فالرقم بيحدد الاشتراك بلا لبس.
  const lines=(await ctx.db.prepare(`SELECT l.subscription_id AS subscription_id,s.reference AS subscription_reference,l.amount AS amount,l.discount_amount AS discount_amount,c.name AS child_name,p.key AS package_key
    FROM invoice_lines l LEFT JOIN subscriptions s ON s.id=l.subscription_id LEFT JOIN children c ON c.id=s.child_id LEFT JOIN packages p ON p.id=s.package_id
    WHERE l.invoice_id=?1 AND l.deleted_at IS NULL ORDER BY l.created_at,l.id`).bind(id).all<{subscription_id:string;subscription_reference:string|null;amount:number;discount_amount:number;child_name:string|null;package_key:string|null}>()).results;
  // المستند بيقرا اللقطة اللي اتكتبت وقت الإصدار، مش دليل الأسر الحيّ (قرار 5 ديسمبر): الدمج وإعادة التسمية
  // مش بيغيّروا مستند صادر. صف قديم من غير لقطة = «مش مثبت» ← المستند يقفل، وممنوع الرجوع للاسم الحيّ.
  const p=ctx.auth.principal;
  // السداد من نفس استعلام القايمة (قراءة بس). النقدي منفصل عن الإشعارات الدائنة؛ المتبقي = الإجمالي - المسدد (null لو مش متاح، مش صفر).
  const st=await invoiceSettlement(ctx.db,id),settled=st&&st.allocated>=0&&st.allocated<=inv.total?st.allocated:null;
  // اسم الطفل نفس قاعدة اسم الأسرة: لأي مستخدم بشري معاه billing.read (المالك والإدارة والمحاسب)؛ رموز الخدمة ترجع null.
  const human=p.kind==='user',shown=human?lines.map(l=>({...l,child_name:l.child_name==='[REDACTED]'?'مخفي بطلب صاحبه':l.child_name})):lines.map(l=>({...l,child_name:null})); // القيمة المخزنة «[REDACTED]» ممنوع تخرج من الـ API خام — التسمية العربية الآمنة بتتكتب هنا (Dot 11)
  const voidReason=inv.status==='void'?(await ctx.db.prepare("SELECT v.reason_code AS r FROM invoice_draft_history c JOIN invoice_draft_history v ON v.draft_id=c.draft_id AND v.status IN ('voided','returned') WHERE c.invoice_id=?1 AND c.status='confirmed' ORDER BY v.version DESC LIMIT 1").bind(id).first<{r:string|null}>())?.r??null:null;
  // FIN-47: الصورة محتاجة تعرف كل جزء سدّد بأي طريقة. paid_amount نقدي بس (زي ما هو)، والاتنين التانيين null لو مش متاحين — مش صفر.
  const creditOk=st!==null&&st.creditApplied>=0&&st.creditApplied<=inv.total,noteOk=st!==null&&st.creditNote>=0&&st.creditNote<=inv.total;
  // م214: فاتورة ملغاة كان عليها نقدي اتعكس لرصيد الأسرة: المبلغ المتحول بيتحسب من تخصيصات الدفعات المعكوسة to_credit بس (قراءة بس). التصحيح النقدي بيطلع إيصال عكس بس مبيعملش رصيد، فميدخلش في الجمع (م216). null لو مش ملغاة أو القيمة مش سليمة.
  // م218: المبلغ المتحول = مجموع تخصيصات الفاتورة دي اللي دفعاتها اتعكست to_credit بس. السقف الصح هو إجمالي كل التخصيصات اللي اتسجلت على الفاتورة (مش إجمالي الفاتورة): دفعتين اتعكسوا لرصيد على نفس الفاتورة مجموعهم يعدّي إجماليها بحق. القيمة اللي فوق إجمالي التخصيصات (أو مش عدد صحيح آمن) = عيب بيانات: بنخفي الجملة ونسجّل ده بدل ما نطبع رقم غلط.
  const rr=inv.status==='void'?await ctx.db.prepare("SELECT COALESCE(SUM(CASE WHEN EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id AND r.mode='to_credit') THEN a.amount ELSE 0 END),0) AS n,COALESCE(SUM(a.amount),0) AS every FROM payment_allocations a WHERE a.invoice_id=?1 AND a.deleted_at IS NULL").bind(id).first<{n:number;every:number}>():null;
  const returnedOk=rr&&Number.isSafeInteger(rr.n)&&Number.isSafeInteger(rr.every)&&rr.n>=0&&rr.n<=rr.every?rr.n:null;
  if(rr&&returnedOk===null)console.error('returned_as_credit out of range',JSON.stringify({invoice_id:id,returned:rr.n,allocated:rr.every}));
  // رقم الفاتورة المعروض: عمود مخزّن (0137) — المسودة البديلة وإعادة الإصدار بتوارث مرجع الأصلية، وكل الشاشات بتقرأ نفس القيمة (أحمد 6:54 م). مفيش اشتقاق من المعرف: null على فاتورة مرحّلة خطأ داتا يتسجّل (رِلي المنسق 7:35 م).
  if(inv.reference===null)console.error('posted invoice without stored reference',JSON.stringify({invoice_id:inv.id}));
  // اللقطة نفسها مش بتطلع في جسم الفاتورة (كانت بتتسرب لرموز الخدمة مع الصف كله) — الاسم بيطلع في الحقل المخصص بس.
  const {family_name_snapshot:_n,family_name_state_snapshot:_s,...invPublic}=inv;
  return {invoice:invPublic,reference:inv.reference,void_reason:voidReason,returned_as_credit:returnedOk,lines:shown,// رمز الخدمة مالوش هوية بشرية: مفيش اسم ومفيش حالة حقيقية — restricted، والـrenderer بيقفل المستند.
    family_name:p.kind==='user'?inv.family_name_snapshot??null:null,family_name_state:p.kind==='user'?inv.family_name_state_snapshot??null:'restricted',paid_amount:st&&st.cash>=0&&st.cash<=inv.total?st.cash:null,credit_applied:creditOk?st.creditApplied:null,credit_note_reduction:noteOk?st.creditNote:null,remaining:inv.status==='void'?0:settled===null?null:inv.total-settled};
}
