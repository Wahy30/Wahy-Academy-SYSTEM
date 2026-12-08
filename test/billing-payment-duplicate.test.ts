import { expectErrorBody } from './support/reason-body';
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional fixtures; money logic reviewed by ChatGPT only, not an independent human review.
import { env } from 'cloudflare:test';
import { afterEach,beforeEach,expect,it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { createCard,frt,resetFamilies } from './support/families-harness';
import { call } from './support/harness';
import { record,type Ctx } from '../src/modules/billing/service';
import { createRequest,decide } from '../src/modules/billing/requests';
import { TxImpl } from '../src/worker/tx';
import { authorize } from '../src/worker/rbac';
import { def } from '../src/modules/billing/module';
import { recordLegacyCollision } from './support/payment-legacy-collision';
import type { Principal } from '../src/contracts/api';
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Same test-only FK-ordered cleanup as billing-requests-domain.test.ts; keep runtime guards enabled.
async function clearRequests(){
  const names=['billing_request_allocation_no_delete','billing_request_no_delete'];
  const trgs=await Promise.all(names.map(n=>env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{sql:string}>()));
  await env.DB.batch([...names.map(n=>env.DB.prepare('DROP TRIGGER '+n)),env.DB.prepare('DELETE FROM payment_request_allocations'),env.DB.prepare('DELETE FROM payment_requests'),...trgs.map(t=>env.DB.prepare(t!.sql))]);
}
beforeEach(async()=>{await clearRequests();await env.DB.batch(['payment_allocations','invoice_lines','payments','invoices'].map(t=>env.DB.prepare('DELETE FROM '+t)));await resetFamilies();});
afterEach(clearRequests);
const at=new Date(Date.now()-86400000).toISOString(),key=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const direct='/api/billing/payments',requests='/api/billing/payment-requests';
const post=(path:string,body:unknown,role:'admin'|'sales'|'owner'='admin',db=env.DB)=>call(frt,'POST',path,{role,body,envOverride:{DB:db}});
const confirm=(id:string,body:unknown={})=>post(requests+'/'+id+'/confirm',body);
const snapshot=async()=>Object.fromEntries(await Promise.all(['payments','payment_allocations','payment_requests','payment_request_allocations','invoices','audit_log','events','stage_history','families'].map(async t=>[t,(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY id').all()).results])));
async function fixture(){
  const f=(await createCard('+12125550180')).family.id;
  const invoice=async()=>{const i=ulid();await env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',1000,0,1000,'open',?3,?3)").bind(i,f,at).run();return i;};
  const i=await invoice(),j=await invoice();
  return {i,j,body:{family_id:f,amount:300,currency:'USD',paid_at:at,idempotency_key:key(1),txn_ref:key(9),allocations:[{invoice_id:i,amount:300}]}};
}
async function create(body:unknown,role:'sales'|'admin'='sales'){const r=await post(requests,body,role);expect(r.status).toBe(200);return (await r.json<{request_id:string}>()).request_id;}
// قرار المنسق ٧ ديسمبر ٢٠٢٦: رسالة `amount_exceeds_due` بقت تقول **المتبقي الفعلي برقم** بدل نص ثابت،
// فالاختبار بيتحقق من البداية الثابتة بدل التطابق الحرفي. «المتبقي» أدق من «المستحق»: بتقول للمستخدم
// أقصى مبلغ يقدر يسجله دلوقتي.
async function deniedPrefix(fn:()=>Promise<Response>,prefix:string){const before=await snapshot(),r=await fn();expect(r.status).toBe(409);const b=await r.json() as {error:{code:string;message:string}};expect(b.error.code).toBe('conflict');expect(b.error.message.startsWith(prefix),b.error.message).toBe(true);expect(await snapshot()).toEqual(before);}
import { DUPLICATE_PREFIX as DUP_PREFIX } from '../src/modules/billing/duplicates';
// قرار المنسق ٧ ديسمبر ٢٠٢٦: رسالة التكرار بقت بتسمّي السجل المطابق (رقمه ومبلغه وتاريخه)، فالتطابق الحرفي
// مستحيل. التست بيتحقق من البادئة الثابتة — ومش مربوط بنص رسالة عشان أي تحسين فيها ما يوقّعش التست.
async function denied(fn:()=>Promise<Response>,message:string,status=409,code='conflict',reason?:string){const before=await snapshot(),r=await fn();expect(r.status).toBe(status);const body=await r.json() as {error:{code:string;message:string}};expect(body.error.code).toBe(code);if(message===DUP_PREFIX)expect(body.error.message.startsWith(DUP_PREFIX),body.error.message).toBe(true);else expectErrorBody(body,code,message,reason);expect(await snapshot()).toEqual(before);}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
const admin:Principal={kind:'user',role:'admin',userId:'u_admin'},owner:Principal={kind:'user',role:'owner',userId:'u_owner'},sales:Principal={kind:'user',role:'sales',userId:'u_sales'};
const clock=new Date(at),week=7*86400000;
function ctx(p:Principal=admin,now=clock,db=env.DB):Ctx{
  if(p.kind!=='user')throw Error('fixture requires human');
  return {db,now,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor:`user:${p.userId}`,now:()=>now})};
}
const other=(body:Awaited<ReturnType<typeof fixture>>['body'])=>({...body,idempotency_key:key(2),txn_ref:key(8)});
const receiptCount=()=>env.DB.prepare('SELECT COUNT(*) AS n,SUM(amount) AS amount FROM payments').first();
const row=(id:string)=>env.DB.prepare('SELECT status,reason_code,reason_note,confirmed_payment_id,superseded_payment_id FROM payment_requests WHERE id=?1').bind(id).first();

it('same key or same reference cannot be overridden by an acknowledgment; acknowledgment records a genuinely separate receipt and leaves the matching request pending for review',async()=>{
  const {body,i}=await fixture(),id=await create(body),second=other(body);
  await denied(()=>post(direct,{...body,duplicate_ack:true}),'payment conflicts with existing records');
  await denied(()=>post(direct,{...second,txn_ref:body.txn_ref,duplicate_ack:true}),'payment conflicts with existing records');
  await denied(()=>post(direct,second),DUP_PREFIX);
  await denied(()=>post(direct,{...second,duplicate_ack:false}),DUP_PREFIX);
  await denied(()=>post(direct,{...second,duplicate_ack:'true'}),'duplicate_ack must be boolean',400,'validation');
  const paid=await post(direct,{...second,duplicate_ack:true});expect(paid.status).toBe(200);const {payment_id}=await paid.json<{payment_id:string}>();
  // الإقرار بيسجّل الدفعة بس — الطلب المطابق يفضل معلق لحد ما مسؤول يراجعه منفصل (مفيش رفض تلقائي بدون دليل إيصال).
  expect(await row(id)).toEqual({status:'pending',reason_code:null,reason_note:null,confirmed_payment_id:null,superseded_payment_id:null});
  expect(await receiptCount()).toEqual({n:1,amount:300});
  expect(await env.DB.prepare('SELECT SUM(amount) AS amount FROM payment_allocations WHERE invoice_id=?1').bind(i).first()).toEqual({amount:300});
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE entity='payment_requests' AND entity_id=?1 AND action='reject'").bind(id).first()).toEqual({n:0});
  for(const [path,role] of [[requests,'admin'],[requests+'/mine','sales']] as const){
    const list=await call(frt,'GET',path,{role});expect(list.status).toBe(200);
    expect(await list.json()).toMatchObject({rows:[{id,status:'pending',reason_code:null,confirmed_payment_id:null}]});
  }
  for(const input of [second,{...second,duplicate_ack:true}]){const replay=await post(direct,input);expect(replay.status).toBe(200);expect(await replay.json()).toMatchObject({payment_id});expect(await receiptCount()).toEqual({n:1,amount:300});}
  await denied(()=>post(direct,{...second,idempotency_key:key(3),duplicate_ack:true}),'payment conflicts with existing records');
  // المراجعة المنفصلة: مسؤول تاني يرفض الطلب يدويًا بسبب من الكتالوج النشط.
  const rejected=await post(requests+'/'+id+'/reject',{reason_code:'duplicate'});expect(rejected.status).toBe(200);
  expect(await row(id)).toMatchObject({status:'rejected',reason_code:'duplicate',reason_note:null,confirmed_payment_id:null,superseded_payment_id:null});
  await denied(()=>confirm(id,{duplicate_ack:true}),'payment request already decided');
  await denied(()=>post(requests+'/'+id+'/reject',{reason_code:'duplicate'}),'payment request already decided');
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Merge regression: hide the financial details of a decided request from a former assignee.
  const familyPath='/api/families/'+body.family_id,card=await call(frt,'GET',familyPath,{role:'admin'});expect(card.status).toBe(200);
  const {family}=await card.json<{family:{updated_at:string}}>();
  expect((await call(frt,'PATCH',familyPath,{role:'admin',body:{assignee_id:'u_sales2',expected_updated_at:family.updated_at}})).status).toBe(200);
  const hidden=await call(frt,'GET',requests+'/mine',{role:'sales'});expect(hidden.status).toBe(200);
  const {rows}=await hidden.json<{rows:Record<string,unknown>[]}>();expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({id,status:'rejected',reason_code:'duplicate',family_id:null,amount:null,currency:null,confirmed_payment_id:null,allocations:[]});
  expect(rows[0]).not.toHaveProperty('superseded_payment_id');expect(rows[0]).not.toHaveProperty('reason_note');expect(rows[0]).not.toHaveProperty('family_visible');
  const visible=await call(frt,'GET',requests,{role:'admin'});expect(visible.status).toBe(200);
  expect(await visible.json()).toMatchObject({rows:[{id,status:'rejected',reason_code:'duplicate'}]});
  expect(await row(id)).toMatchObject({status:'rejected',reason_code:'duplicate',confirmed_payment_id:null,superseded_payment_id:null});
});

it('historical equal receipt blocks stale confirm despite room; a human may acknowledge a genuinely separate receipt',async()=>{
  const {body,i}=await fixture(),id=await create(body);
  await recordLegacyCollision(ctx(),other(body));expect(await receiptCount()).toEqual({n:1,amount:300});
  await denied(()=>confirm(id),DUP_PREFIX);await denied(()=>confirm(id,{duplicate_ack:false}),DUP_PREFIX);
  await denied(()=>confirm(id,{duplicate_ack:1}),'duplicate_ack must be boolean',400,'validation');
  await denied(()=>post(requests+'/'+id+'/reject',{reason_code:'duplicate',duplicate_ack:true}),'invalid payment request decision',400,'validation');
  expect((await confirm(id,{duplicate_ack:true})).status).toBe(200);
  expect(await receiptCount()).toEqual({n:2,amount:600});expect(await env.DB.prepare('SELECT status FROM invoices WHERE id=?1').bind(i).first()).toEqual({status:'partial'});
});

it('acknowledgment cannot override invoice balance, even for a historical pending request',async()=>{
  const {body,i}=await fixture(),large={...body,amount:600,allocations:[{invoice_id:i,amount:600}]},id=await create(large);
  await recordLegacyCollision(ctx(),other(large));
  await deniedPrefix(()=>confirm(id,{duplicate_ack:true}),'المبلغ أكبر من المتبقي على الفاتورة');
  await deniedPrefix(()=>post(direct,{...large,idempotency_key:key(3),txn_ref:key(7),duplicate_ack:true}),'المبلغ أكبر من المتبقي على الفاتورة');
  expect(await receiptCount()).toEqual({n:1,amount:600});expect(await row(id)).toMatchObject({status:'pending'});
});

it('different amount or invoice is not a duplicate; an equal installment toward an open invoice is allowed without ack (I13)',async()=>{
  const {body,i,j}=await fixture(),id=await create(body);
  expect((await post(direct,{...other(body),amount:200,allocations:[{invoice_id:i,amount:200}],duplicate_ack:false})).status).toBe(200);
  expect((await post(direct,{...other(body),idempotency_key:key(3),txn_ref:key(7),allocations:[{invoice_id:j,amount:300}]})).status).toBe(200);
  expect((await confirm(id)).status).toBe(200);
  const equal={...other(body),idempotency_key:key(4),txn_ref:key(6)};
  expect((await post(direct,equal)).status).toBe(200); // قسط متساوٍ وفاتورة i لسه مفتوحة — مفيش ack
  expect(await receiptCount()).toEqual({n:4,amount:1100});
  // اقفل الفاتورة: أي محاولة بعد كده مرفوضة على مستوى التخصيص (مفيش رصيد متبقي) حتى مع ack
  expect((await post(direct,{...body,amount:200,idempotency_key:key(5),txn_ref:key(11),allocations:[{invoice_id:i,amount:200}]})).status).toBe(200); // i: 200+300+300+200 = 1000 مقفولة
  // ٨ ديسمبر ٢٠٢٦: فاتورة مقفولة بالكامل بقت سببها `invoice_fully_paid` مش `invalid_state` — التست بيأكد الكود
  // الجديد صريح بدل ما يمر من نص الرسالة.
  await denied(()=>post(direct,{...equal,idempotency_key:key(12),txn_ref:key(13),duplicate_ack:true}),'invoice cannot accept allocation',409,'conflict','invoice_fully_paid');
});

it('a second pending request is also a warning on confirmation',async()=>{
  // حارس التوأم (7 ديسمبر 2026): طلب توأم من نفس الشخص مرفوض وقت الإنشاء، فالتاني بيتبني من شخص تاني —
  // والتحذير وقت التأكيد لسه بيطابق نفس الأسرة والمبلغ والتوزيع.
  const {body}=await fixture(),a=await create(body),b=await create(other(body),'admin');
  await denied(()=>confirm(a),DUP_PREFIX);
  expect((await confirm(a,{duplicate_ack:true})).status).toBe(200);
  // b بقى من شخص تاني (admin)، فتأكيده لازم يكون من owner — تأكيد الشخص لطلبه مرفوض أصلًا.
  await denied(()=>post(requests+'/'+b+'/confirm',{},'owner'),DUP_PREFIX);expect(await row(b)).toMatchObject({status:'pending'});expect(await receiptCount()).toEqual({n:1,amount:300});
});

it.each([0,1])('installment exemption (I13) applies at the seven-day boundary (extra milliseconds: %i), injected clock',async extra=>{
  // فاتورة مفتوحة: التكرار المتساوي قسط مشروع حتى جوه النافذة — حارس التكرار للدفعات المقفولة فواتيرها بس.
  const {body}=await fixture(),older=new Date(clock.getTime()-week-extra);
  await record(ctx(admin,older),{...body,paid_at:older.toISOString()});
  expect((await record(ctx(),other(body))).amount).toBe(300);expect(await receiptCount()).toEqual({n:2,amount:600});
});

it.each([0,1])('pending boundary (extra milliseconds: %i) uses injected clock',async extra=>{
  const {body}=await fixture(),older=new Date(clock.getTime()-week-extra),r=await createRequest(ctx(sales,older),{...body,paid_at:older.toISOString()});
  const input=other(body),before=await snapshot();
  if(extra===0){
    // قرار المنسق ٧ ديسمبر ٢٠٢٦: ال٤٠٩ بيقول السجل اللي اتطابق (نوعه/رقمه/مبلغه/تاريخه) + جملة عربية للعرض،
    // مش «راجع السجل» من غير ما تقول هو فين.
    await expect(record(ctx(),input)).rejects.toMatchObject({code:'conflict',message:expect.stringContaining(DUP_PREFIX),details:{matched_type:expect.any(String),matched_id:expect.any(String),matched_number:expect.any(String),matched_amount:expect.any(String),matched_created_at:expect.any(String),matched_summary:expect.any(String)}});expect(await snapshot()).toEqual(before);
    await record(ctx(),{...input,duplicate_ack:true});expect(await row(r.request_id)).toMatchObject({status:'pending',superseded_payment_id:null});
  }else{await record(ctx(),input);expect(await row(r.request_id)).toMatchObject({status:'pending',superseded_payment_id:null});}
  expect(await receiptCount()).toEqual({n:1,amount:300});
});

it.each(['direct','confirm'] as const)('concurrent %s loser rolls back with exactly one receipt and one request decision',async loser=>{
  const {body}=await fixture(),r=await createRequest(ctx(sales),body),input={...other(body),duplicate_ack:true};
  const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
  let fired=false,settled:Awaited<ReturnType<typeof snapshot>>|undefined;
  proxy.batch=async stmts=>{if(!fired){fired=true;
    if(loser==='direct')expect((await decide(ctx(owner),r.request_id,{decision:'confirm'})).status).toBe('confirmed');
    else expect((await record(ctx(),input)).amount).toBe(300);
    settled=await snapshot();
  }return real.batch(stmts);};
  const pending=loser==='direct'?record(ctx(admin,clock,proxy),input):decide(ctx(owner,clock,proxy),r.request_id,{decision:'confirm'});
  await expect(pending).rejects.toMatchObject({code:'conflict'});expect(fired).toBe(true);expect(settled).toBeDefined();expect(await snapshot()).toEqual(settled);
  // الإقرار مبيحسمش الطلب: الخاسر confirm يفضل الطلب معلق بعد ما الدفعة المباشرة اتسجلت، والخاسر direct يفضل مؤكد.
  expect(await receiptCount()).toEqual({n:1,amount:300});expect(await row(r.request_id)).toMatchObject({status:loser==='direct'?'confirmed':'pending'});
});

it('acknowledgment never decides a request; the separate review keeps the different-human rule and active reason catalog',async()=>{
  const {body}=await fixture(),r=await createRequest(ctx(admin),body),input={...other(body),duplicate_ack:true},before=await snapshot();
  // تسجيل الدفعة بالإقرار بينجح حتى لو نفس الشخص أنشأ الطلب — مفيش قرار بيحصل هنا أصلًا.
  const payment=await record(ctx(admin),input);expect(payment.amount).toBe(300);expect(await row(r.request_id)).toMatchObject({status:'pending'});
  // القرار المنفصل يحتفظ بقاعدة الشخص المختلف وكتالوج الأسباب النشط.
  await expect(decide(ctx(admin),r.request_id,{decision:'reject',reason_code:'duplicate'})).rejects.toMatchObject({code:'forbidden',message:'cannot decide own payment request'});expect(await snapshot()).not.toEqual(before);expect(await row(r.request_id)).toMatchObject({status:'pending'});
  await env.DB.prepare("UPDATE payment_rejection_reasons SET active=0 WHERE code='duplicate'").run();
  try{await expect(decide(ctx(owner),r.request_id,{decision:'reject',reason_code:'duplicate'})).rejects.toMatchObject({code:'validation',field:'note',message:'payment request rejection reason unavailable or requires a note'});expect(await row(r.request_id)).toMatchObject({status:'pending'});} // ٨ ديسمبر ٢٠٢٦ (3616db0c، بند ٥): مفتاح مش في الكتالوج = 400 field_required مش 409
  finally{await env.DB.prepare("UPDATE payment_rejection_reasons SET active=1 WHERE code='duplicate'").run();}
  expect((await decide(ctx(owner),r.request_id,{decision:'reject',reason_code:'duplicate'})).status).toBe('rejected');
});

it('two independent equal receipts: recording one with acknowledgment leaves the other pending request open',async()=>{
  // حالة QA: إيصالين مستقلين بنفس المبلغ والتقسيم — تسجيل واحد منهم ميرفضش طلب التاني تلقائيًا.
  const {body,i}=await fixture(),id=await create(body);
  const first=await post(direct,{...other(body),duplicate_ack:false});expect(first.status).toBe(409);
  const paid=await post(direct,{...other(body),duplicate_ack:true});expect(paid.status).toBe(200);
  // ChatGPT 22 PAYMENT-H02 ٣ب: الاعتراف المالي مضبوط — دفعة واحدة، تخصيص واحد، مفيش قرار على الطلب.
  expect(await receiptCount()).toEqual({n:1,amount:300});
  expect(await env.DB.prepare('SELECT COUNT(*) AS n,SUM(amount) AS amount FROM payment_allocations').first()).toEqual({n:1,amount:300});
  expect(await row(id)).toEqual({status:'pending',reason_code:null,reason_note:null,confirmed_payment_id:null,superseded_payment_id:null});
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE entity='payment_requests' AND entity_id=?1 AND action='reject'").bind(id).first()).toEqual({n:0});
  // الطلب المعلق مش فلوس مستلمة: المتبقي على الفاتورة ٧٠٠ (١٠٠٠ − ٣٠٠ مسجلة بس).
  expect(await env.DB.prepare("SELECT total-(SELECT COALESCE(SUM(amount),0) FROM payment_allocations WHERE invoice_id=?1 AND deleted_at IS NULL) AS balance FROM invoices WHERE id=?1").bind(i).first()).toEqual({balance:700});
  // الطلب لسه قابل للمراجعة: تأكيده دلوقتي محتاج إقرار لأن فيه دفعة مطابقة متسجلة.
  await denied(()=>confirm(id),DUP_PREFIX);
  expect((await confirm(id,{duplicate_ack:true})).status).toBe(200);
  // التسوية النهائية: بالظبط الإيصالين الحقيقيين، من غير تكرار ولا فقدان.
  expect(await receiptCount()).toEqual({n:2,amount:600});
  expect(await row(id)).toMatchObject({status:'confirmed'});
});

it('one acknowledgment never resolves multiple matching pending requests',async()=>{
  // ChatGPT 22 PAY-AT03: إقرار واحد ميحسمش أكتر من طلب مطابق — الاتنين يفضلوا معلقين للمراجعة المنفصلة.
  const {body}=await fixture(),a=await create(body),b=await create(other(body),'admin');
  const paid=await post(direct,{...other(body),idempotency_key:key(4),txn_ref:key(6),duplicate_ack:true});expect(paid.status).toBe(200);
  expect(await receiptCount()).toEqual({n:1,amount:300});
  expect(await row(a)).toMatchObject({status:'pending',superseded_payment_id:null});
  expect(await row(b)).toMatchObject({status:'pending',superseded_payment_id:null});
  // كل طلب بيتقرر لوحده بصلاحية صريحة: رفض a مش بيأثر على b.
  expect((await post(requests+'/'+a+'/reject',{reason_code:'duplicate'})).status).toBe(200);
  expect(await row(a)).toMatchObject({status:'rejected'});
  expect(await row(b)).toMatchObject({status:'pending'});
});

// I13 (QA على staging): قسطين متساويين لنفس الفاتورة اللسه مفتوحة ميحتاجوش ack — الحارس للتكرار الحقيقي بس.
it('equal installments toward the same open invoice need no ack; a repeat after full payment still conflicts',async()=>{
  const {body,i}=await fixture(); // فاتورة 1000 — قسط 300
  const first=await post(direct,body);expect(first.status).toBe(200);
  const second=await post(direct,other(body));expect(second.status).toBe(200); // قسط تاني من غير ack
  expect(await receiptCount()).toEqual({n:2,amount:600});
  // كمّل الفاتورة (400): أي تكرار بعد القفل مرفوض — مفيش رصيد متبقي (invoice cannot accept allocation) حتى مع ack
  const third=await post(direct,{...body,amount:400,idempotency_key:key(3),txn_ref:key(7),allocations:[{invoice_id:i,amount:400}]});expect(third.status).toBe(200);
  await denied(()=>post(direct,{...other(body),idempotency_key:key(4),txn_ref:key(6)}),'invoice cannot accept allocation',409,'conflict','invoice_fully_paid');
});
