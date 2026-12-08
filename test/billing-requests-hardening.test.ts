import { expectErrorBody } from './support/reason-body';
import { recordLegacyCollision } from './support/payment-legacy-collision';
import { TxImpl } from '../src/worker/tx';
import { authorize } from '../src/worker/rbac';
import { def } from '../src/modules/billing/module';
import { runOutbox } from '../src/worker/outbox';
// UNAPPROVED DRAFT, owner to confirm; reviewed by ChatGPT only. E3 real D1/HTTP; fictional fixtures.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { computeStage, funnelCounts } from '../src/modules/pipeline/queries';
import { dispatchEvent } from '../src/worker/outbox';
import { createCard, frt, req, resetFamilies } from './support/families-harness';
import { REASON_TEXT, reasonText } from '../src/shared/reason-text';
import { moneyText } from '../src/modules/billing/validation';
import { call } from './support/harness';

const path='/api/billing/payment-requests',paymentPath='/api/billing/payments',at=new Date(Date.now()-2*86400000).toISOString(),from='0100-01-01T00:00:00.000Z',to='9999-01-01T00:00:00.000Z';
const key=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const generic='payment request conflicts with existing records',decided='payment request already decided',collision='payment conflicts with existing records';
type Manager='admin'|'owner';
type Decision='confirm'|'reject';
type View={request_id:string;status:string;confirmed_payment_id?:string|null;ledger_warning?:string};
type Allocation={invoice_id:string;amount:number};
type PaymentView={payment_id:string;amount:number;currency:string};
async function cleanup(){
  const names=['billing_request_allocation_no_delete','billing_request_no_delete'];
  const trgs=await Promise.all(names.map(n=>env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{sql:string}>()));
  await env.DB.batch([...names.map(n=>env.DB.prepare('DROP TRIGGER '+n)),env.DB.prepare('DELETE FROM payment_request_allocations'),env.DB.prepare('DELETE FROM payment_requests'),...trgs.map(t=>env.DB.prepare(t!.sql))]);
}
beforeEach(async()=>{await cleanup();await env.DB.batch(['payment_allocations','invoice_lines','payments','invoices'].map(t=>env.DB.prepare('DELETE FROM '+t)));await resetFamilies();});
afterEach(cleanup);
const family=async(n=0)=>(await createCard('+121255501'+String(80+n).padStart(2,'0'))).family.id;
async function invoice(f:string,total=1000,currency='USD'){
  const i=ulid();
  await env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05',?3,?4,0,?4,'open',?5,?5)").bind(i,f,currency,total,at).run();return i;
}
const body=(f:string,allocations:Allocation[],n=1,ref:number|null=null,currency='USD')=>({family_id:f,amount:allocations.reduce((s,a)=>s+a.amount,0),currency,paid_at:at,idempotency_key:key(n),txn_ref:ref===null?null:key(ref),allocations});
const one=(f:string,i:string,amount=100,n=1,ref:number|null=null,currency='USD')=>body(f,[{invoice_id:i,amount}],n,ref,currency);
const rows=async(t:string)=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY '+(t==='event_handlers_done'?'event_id, handler':'id')).all()).results;
const audits=()=>rows('audit_log');
// Task 9 revenue formula over confirmed financial rows; there is no revenue HTTP route in this slice.
const revenue=async()=>(await env.DB.prepare("SELECT currency,SUM(CASE WHEN kind='payment' THEN amount ELSE -amount END) AS amount FROM payments WHERE deleted_at IS NULL GROUP BY currency ORDER BY currency").all<{currency:string;amount:number}>()).results;
const financial=async()=>({payments:await rows('payments'),allocations:await rows('payment_allocations'),invoices:await rows('invoices'),lines:await rows('invoice_lines'),revenue:await revenue()});
const business=async()=>({financial:await financial(),requests:await rows('payment_requests'),requested:await rows('payment_request_allocations'),events:await rows('events'),markers:await rows('event_handlers_done'),families:await rows('families'),history:await rows('stage_history')});
const snapshot=async()=>({business:await business(),audit:await audits()});
type Snapshot=Awaited<ReturnType<typeof snapshot>>;
const getRequest=(id:string)=>env.DB.prepare('SELECT * FROM payment_requests WHERE id=?1').bind(id).first();
const getInvoice=(id:string)=>env.DB.prepare('SELECT * FROM invoices WHERE id=?1').bind(id).first();
const paymentEvents=async()=>(await env.DB.prepare("SELECT id,status,payload_json FROM events WHERE name='payment.recorded' ORDER BY id").all<{id:string;status:string;payload_json:string}>()).results;
const paidRows=async(f:string)=>(await env.DB.prepare("SELECT * FROM stage_history WHERE family_id=?1 AND to_stage_key='paid' AND deleted_at IS NULL ORDER BY id").bind(f).all()).results;
const post=(input:unknown)=>call(frt,'POST',path,{role:'sales',body:input});
const decide=(id:string,action:Decision='confirm',role:Manager='admin',db=env.DB)=>call(frt,'POST',path+'/'+id+'/'+action,{role,body:action==='confirm'?{}:{reason_code:'no_proof'},envOverride:{DB:db}});
async function create(input:unknown){const r=await post(input);expect(r.status).toBe(200);const v=await r.json<View>();expect(v).toEqual({request_id:expect.any(String),status:'pending'});return v.request_id;}
async function decision(id:string,action:Decision='confirm',role:Manager='admin'){
  const r=await decide(id,action,role);expect(r.status).toBe(200);
  const v=await r.json<View>();const {ledger_warning:_w,...core}=v;expect(core).toEqual({request_id:id,status:action==='confirm'?'confirmed':'rejected',confirmed_payment_id:action==='confirm'?expect.any(String):null,...(action==='confirm'?{confirmed_payment_reference:expect.any(String)}:{})});return v;
}
async function direct(input:unknown){const r=await call(frt,'POST',paymentPath,{role:'admin',body:input});expect(r.status).toBe(200);return r.json<PaymentView>();}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Model a pre-fix financial receipt through the existing planner, not the protected direct route.
async function legacyDirect(input:unknown){
  const now=new Date(),auth=authorize({kind:'user',userId:'u_admin',role:'admin'},'billing.recordPayment')!;
  await recordLegacyCollision({db:env.DB,auth,now,tx:new TxImpl({db:env.DB,module:def,actor:'user:u_admin',now:()=>now})},input);
  await runOutbox(env,frt,now);
}
async function error(r:Response,status:number,code:string,message:string,reason?:string){expect(r.status).toBe(status);expectErrorBody(await r.json(),code,message,reason);}
async function unchanged(run:()=>Promise<Response>,message:string,status=409,code='conflict',reason?:string){
  const before=await snapshot();await error(await run(),status,code,message,reason);expect(await snapshot()).toEqual(before);
}
async function auditDelta(before:Awaited<ReturnType<typeof audits>>){
  const all=await audits(),ids=new Set(before.map(r=>r.id));expect(all.filter(r=>ids.has(r.id))).toEqual(before);return all.filter(r=>!ids.has(r.id));
}
// First request reaches a real batch with all reads/guards already planned. Let a competing
// HTTP request commit and finish its outbox work before executing that original batch.
async function race(loser:(db:D1Database)=>Promise<Response>,winner:()=>Promise<unknown>){
  const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
  let calls=0,settled:Snapshot|undefined;
  proxy.batch=async stmts=>{calls++;if(calls===1){await winner();settled=await snapshot();}return real.batch(stmts);};
  const r=await loser(proxy);expect(calls).toBe(1);expect(settled).toBeDefined();
  await error(r,409,'conflict',generic);expect(await snapshot()).toEqual(settled);
}
async function assertPaid(f:string,paymentCount=1){
  const events=await paymentEvents(),payments=await rows('payments'),history=await paidRows(f);
  expect(payments).toHaveLength(paymentCount);expect(events).toHaveLength(paymentCount);
  expect(history).toHaveLength(1);expect(history[0]).toMatchObject({family_id:f,to_stage_key:'paid',actor:'handler:pipeline.onPaymentRecorded'});
  expect(await computeStage(env.DB,f)).toMatchObject({stage_key:'paid',last_history_id:history[0]!.id});
  expect(await env.DB.prepare('SELECT stage_key FROM families WHERE id=?1').bind(f).first()).toEqual({stage_key:'paid'});
  expect(await funnelCounts(env.DB,from,to)).toMatchObject({converted:1,entered:{paid:1}});
  const byId=new Map(payments.map(p=>[p.id,p]));
  for(const e of events){
    expect(e.status).toBe('done');const payload=JSON.parse(e.payload_json),p=byId.get(payload.paymentId);
    expect(p).toBeDefined();expect(payload).toEqual({paymentId:p!.id,familyId:f,amountMinor:p!.amount,currency:p!.currency});
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM event_handlers_done WHERE event_id=?1 AND handler='pipeline.onPaymentRecorded'").bind(e.id).first<{n:number}>())!.n).toBe(1);
  }
  expect(new Set(events.map(e=>JSON.parse(e.payload_json).paymentId)).size).toBe(paymentCount);
}
async function assertNoPaid(f:string){
  expect(await rows('payments')).toEqual([]);expect(await rows('payment_allocations')).toEqual([]);expect(await revenue()).toEqual([]);expect(await paymentEvents()).toEqual([]);expect(await paidRows(f)).toEqual([]);
  const counts=await funnelCounts(env.DB,from,to);expect(counts.converted).toBe(0);expect(counts.entered.paid??0).toBe(0);
}
const stamp=async(f:string)=>(await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(f).first<{updated_at:string}>())!.updated_at;
async function merge(source:string,target:string){
  expect((await req('POST','/families/'+target+'/merge','admin',{source_family_id:source,expected_updated_at:await stamp(target),source_expected_updated_at:await stamp(source)})).status).toBe(200);
}
async function hide(f:string){
  expect((await req('POST','/families/'+f+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:await stamp(f)})).status).toBe(200);
}
describe('E3 deterministic concurrent decisions on the real HTTP/D1 path',()=>{
  it('01 two managers confirm the same request: exactly one payment/event/conversion and one decision audit',async()=>{
    const f=await family(),i=await invoice(f),id=await create(one(f,i,700)),base=await audits();
    let winner:View|undefined;
    await race(db=>decide(id,'confirm','admin',db),async()=>{winner=await decision(id,'confirm','owner');});
    expect(await getRequest(id)).toMatchObject({status:'confirmed',confirmed_payment_id:winner!.confirmed_payment_id,decided_by:'user:u_owner',reason_code:null});
    expect(await rows('payments')).toMatchObject([{id:winner!.confirmed_payment_id,amount:700,created_by:'user:u_owner'}]);
    expect(await rows('payment_allocations')).toMatchObject([{payment_id:winner!.confirmed_payment_id,invoice_id:i,amount:700,invoice_status_after:'partial'}]);
    expect(await revenue()).toEqual([{currency:'USD',amount:700}]);await assertPaid(f);
    const added=await auditDelta(base);expect(added.filter(a=>a.entity==='payment_requests'&&a.entity_id===id).map(a=>[a.action,a.actor])).toEqual([['confirm','user:u_owner']]);
    expect(added.filter(a=>a.entity==='payments'&&a.action==='create')).toHaveLength(1);
    expect(added.filter(a=>a.entity==='stage_history'&&a.actor==='handler:pipeline.onPaymentRecorded')).toHaveLength(1);
  });
  it.each(['confirm','reject'] as const)('02 confirm/reject race: %s wins, losing decision writes nothing',async winning=>{
    const f=await family(),i=await invoice(f),id=await create(one(f,i)),base=await audits();
    const losing:Decision=winning==='confirm'?'reject':'confirm';
    let winner:View|undefined;
    await race(db=>decide(id,losing,'admin',db),async()=>{winner=await decision(id,winning,'owner');});
    expect(await getRequest(id)).toMatchObject({status:winner!.status,confirmed_payment_id:winner!.confirmed_payment_id,decided_by:'user:u_owner',reason_code:winning==='reject'?'no_proof':null});
    if(winning==='reject'){await assertNoPaid(f);expect(await getInvoice(i)).toMatchObject({status:'open'});}
    else{await assertPaid(f);expect(await getInvoice(i)).toMatchObject({status:'partial'});}
    const added=await auditDelta(base);expect(added.filter(a=>a.entity==='payment_requests'&&a.entity_id===id).map(a=>[a.action,a.actor])).toEqual([[winning,'user:u_owner']]);
  });
  it('03 overlapping requests overrun shared balance: no payment or allocation to the losing request even on its second invoice',async()=>{
    const f=await family(),i=await invoice(f),j=await invoice(f),a=await create(one(f,i,700,1)),b=await create(body(f,[{invoice_id:i,amount:600},{invoice_id:j,amount:200}],2));
    const untouched=await getInvoice(j);
    await race(db=>decide(b,'confirm','admin',db),()=>decision(a,'confirm','owner'));
    expect(await getRequest(a)).toMatchObject({status:'confirmed'});expect(await getRequest(b)).toMatchObject({status:'pending',confirmed_payment_id:null,decided_by:null});
    expect(await rows('payments')).toMatchObject([{amount:700}]);expect(await rows('payment_allocations')).toMatchObject([{invoice_id:i,amount:700}]);
    expect(await getInvoice(j)).toEqual(untouched);expect(await getInvoice(i)).toMatchObject({status:'partial'});await assertPaid(f);
    // ٨ ديسمبر ٢٠٢٦: الكود بيتأكد صريح — تخصيص أكبر من المتبقي = `amount_exceeds_due`، وملغاة/مسددة بقى
    // لكل واحدة سببها (`invoice_void` / `invoice_fully_paid`) بدل `invalid_state` العام.
    await unchanged(()=>decide(b),'invoice cannot accept allocation',409,'conflict','amount_exceeds_due');
  });
  it.each(['key','ref'] as const)('04 direct payment wins %s race on a different invoice (isolates collision from balance guard)',async which=>{
    const f=await family(),i=await invoice(f),j=await invoice(f),input=one(f,i,100,1,9),id=await create(input),untouched=await getInvoice(i);
    const other=one(f,j,250,which==='key'?1:2,which==='ref'?9:8);
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    await unchanged(()=>call(frt,'POST',paymentPath,{role:'admin',body:other}),collision);
    await race(db=>decide(id,'confirm','admin',db),()=>legacyDirect(other));
    expect(await getRequest(id)).toMatchObject({status:'pending',confirmed_payment_id:null,decided_by:null});
    expect(await getInvoice(i)).toEqual(untouched);expect(await rows('payment_allocations')).toMatchObject([{invoice_id:j,amount:250}]);
    expect(await revenue()).toEqual([{currency:'USD',amount:250}]);await assertPaid(f);
    await unchanged(()=>decide(id),collision);
  });
  it.each(['key','ref'] as const)('04b existing direct payment with the same %s rejects confirmation before commit',async which=>{
    const f=await family(),i=await invoice(f),j=await invoice(f),id=await create(one(f,i,100,1,9));
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    const other=one(f,j,100,which==='key'?1:2,which==='ref'?9:8);
    await unchanged(()=>call(frt,'POST',paymentPath,{role:'admin',body:other}),collision);
    await legacyDirect(other);
    await unchanged(()=>decide(id),collision);expect(await getRequest(id)).toMatchObject({status:'pending',confirmed_payment_id:null});await assertPaid(f);
  });
  it.each(['void','paid'] as const)('05 invoice becomes %s during confirmation: stale balance/status cannot commit',async state=>{
    const f=await family(),i=await invoice(f),id=await create(one(f,i));
    // There is no invoice-void route yet. Model a valid future void transition in the fixture only.
    await race(db=>decide(id,'confirm','admin',db),async()=>{
      if(state==='void')await env.DB.prepare("UPDATE invoices SET status='void' WHERE id=?1").bind(i).run();
      else await direct(one(f,i,1000,2));
    });
    expect(await getInvoice(i)).toMatchObject({status:state});expect(await getRequest(id)).toMatchObject({status:'pending',confirmed_payment_id:null});
    // ٨ ديسمبر ٢٠٢٦: لكل حالة سببها ونصها العربي بدل `invalid_state` العام — والتست بيقارن النص المفصّل بالحرف
    // (الفاتورة في الفيكستشر من غير رقم، فمفيش ref في النص).
    const expected=state==='void'
      ?REASON_TEXT.invoice_void
      :reasonText('invoice_fully_paid',{left:moneyText(0,'USD'),closed:'paid'});
    await unchanged(()=>decide(id),expected,409,'conflict',state==='void'?'invoice_void':'invoice_fully_paid');
    if(state==='void')await assertNoPaid(f);else{await assertPaid(f);expect(await revenue()).toEqual([{currency:'USD',amount:1000}]);}
  });
});
describe('E3 canonical family and transaction rollback',()=>{
  it('06 merge completes before confirmation: canonical family gets the payment, original request hashes stay intact',async()=>{
    const f=await family(),g=await family(1),i=await invoice(f),input=one(f,i,100,1,9),id=await create(input),before=(await getRequest(id))!;
    await merge(f,g);
    expect(await getRequest(id)).toMatchObject({family_id:g,status:'pending',request_hash:before.request_hash,idempotency_key_hash:before.idempotency_key_hash,txn_ref_hash:before.txn_ref_hash});
    expect(await getInvoice(i)).toMatchObject({family_id:g});
    const c=await decision(id);expect(await rows('payments')).toMatchObject([{id:c.confirmed_payment_id,family_id:g,request_hash:before.request_hash,idempotency_key_hash:before.idempotency_key_hash,txn_ref_hash:before.txn_ref_hash}]);
    expect(await paidRows(f)).toEqual([]);await assertPaid(g);
    const saved=await business(),r=await post(input);expect(r.status).toBe(200);expect(await r.json()).toEqual({request_id:id,status:'confirmed'});expect(await business()).toEqual(saved);
  });
  it('06b merge wins commit race: stale confirmation is rejected, retry pays canonical family once',async()=>{
    const f=await family(),g=await family(1),i=await invoice(f),id=await create(one(f,i));
    await race(db=>decide(id,'confirm','admin',db),()=>merge(f,g));
    expect(await getRequest(id)).toMatchObject({family_id:g,status:'pending',confirmed_payment_id:null});expect(await getInvoice(i)).toMatchObject({family_id:g});
    await assertNoPaid(g);await decision(id);await assertPaid(g);expect(await paidRows(f)).toEqual([]);
    expect(await rows('payments')).toMatchObject([{family_id:g}]);
  });
  it.each(['before','during'] as const)('06c anonymization %s confirmation blocks payment and all loser writes',async when=>{
    const f=await family(),i=await invoice(f),id=await create(one(f,i)),original=await getRequest(id);
    if(when==='before'){await hide(f);await unchanged(()=>decide(id),'family unavailable');}
    else await race(db=>decide(id,'confirm','admin',db),()=>hide(f));
    expect(await getRequest(id)).toEqual(original);expect(await getInvoice(i)).toMatchObject({status:'open'});
    expect(await env.DB.prepare('SELECT anonymized_at FROM families WHERE id=?1').bind(f).first()).toEqual({anonymized_at:expect.any(String)});
    await assertNoPaid(f);await unchanged(()=>decide(id),'family unavailable');
  });
  it.each(['outbox','decision'] as const)('07 failure at %s after financial writes were staged rolls back everything and retry succeeds',async point=>{
    const f=await family(),i=await invoice(f),j=await invoice(f),id=await create(body(f,[{invoice_id:i,amount:100},{invoice_id:j,amount:200}]));
    const trigger=point==='outbox'?"BEFORE INSERT ON events WHEN NEW.name='payment.recorded'":"BEFORE UPDATE OF status ON payment_requests WHEN NEW.status='confirmed'";
    await env.DB.prepare('CREATE TRIGGER e3_test_abort '+trigger+" BEGIN SELECT RAISE(ABORT,'e3_forced_failure'); END").run();
    try{await unchanged(()=>decide(id),'internal error',500,'internal');}
    finally{await env.DB.prepare('DROP TRIGGER e3_test_abort').run();}
    expect(await getRequest(id)).toMatchObject({status:'pending',confirmed_payment_id:null,decided_by:null});await assertNoPaid(f);
    expect(await getInvoice(i)).toMatchObject({status:'open'});expect(await getInvoice(j)).toMatchObject({status:'open'});
    await decision(id);expect(await rows('payment_allocations')).toHaveLength(2);expect(await revenue()).toEqual([{currency:'USD',amount:300}]);await assertPaid(f);
  });
  it('08 successful confirmation cannot be retried; creation replay returns same terminal request and no new business effects',async()=>{
    const f=await family(),i=await invoice(f),input=one(f,i,100,1,9),id=await create(input);
    await decision(id);await unchanged(()=>decide(id,'confirm','owner'),decided);await unchanged(()=>decide(id,'reject','owner'),decided);
    const before=await business(),base=await audits(),replay=await post(input);
    expect(replay.status).toBe(200);expect(await replay.json()).toEqual({request_id:id,status:'confirmed'});expect(await business()).toEqual(before);
    // The current middleware logs successful no-op HTTP writes once; the ledger and domain audit stay untouched.
    const delta=await auditDelta(base);expect(delta).toHaveLength(1);expect(delta[0]).toMatchObject({entity:'request',action:'POST /api/billing/payment-requests'});
    const ev=(await paymentEvents())[0]!,settled=await snapshot();expect(await dispatchEvent(env,frt,ev.id)).toBe('skipped');expect(await snapshot()).toEqual(settled);await assertPaid(f);
  });
  it('09 pending/rejected excluded from revenue; request confirmation plus later direct payment converts family once',async()=>{
    const f=await family(),i=await invoice(f),j=await invoice(f,1000,'EGP'),base=await financial();
    const cur=await computeStage(env.DB,f);expect((await req('POST','/pipeline/families/'+f+'/move','admin',{to_stage_key:'lost',reason_key:'price',expected_last_history_id:cur.last_history_id})).status).toBe(200);
    const a=await create(one(f,i,100,1)),b=await create(one(f,j,500,2,null,'EGP')),c=await create(one(f,i,300,3));
    await decision(b,'reject');expect(await financial()).toEqual(base);await assertNoPaid(f);expect(await computeStage(env.DB,f)).toMatchObject({stage_key:'lost'});
    const confirmed=await decision(a);await assertPaid(f);const history=await paidRows(f);
    expect(await revenue()).toEqual([{currency:'USD',amount:100}]);
    await direct(one(f,i,200,4));await assertPaid(f,2);expect(await paidRows(f)).toEqual(history);
    expect(await revenue()).toEqual([{currency:'USD',amount:300}]);expect(await getInvoice(j)).toMatchObject({status:'open'});
    expect(await getRequest(a)).toMatchObject({status:'confirmed',confirmed_payment_id:confirmed.confirmed_payment_id});
    expect(await getRequest(b)).toMatchObject({status:'rejected',confirmed_payment_id:null});expect(await getRequest(c)).toMatchObject({status:'pending',confirmed_payment_id:null});
    expect(await rows('payment_allocations')).toHaveLength(2);
  });
});
