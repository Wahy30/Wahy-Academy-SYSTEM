import { expectErrorBody } from './support/reason-body';
// UNAPPROVED DRAFT, owner to confirm; reviewed by ChatGPT only. E3 guard survivors; fictional fixtures.
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Equal receipts in this older scenario are intentional; acknowledge only the specified writes.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { createCard, frt, req, resetFamilies } from './support/families-harness';
import { call } from './support/harness';

const path='/api/billing/payment-requests',paymentPath='/api/billing/payments',at=new Date(Date.now()-2*86400000).toISOString();
const key=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const conflict='payment request conflicts with existing records';
type Allocation={invoice_id:string;amount:number};
async function cleanup(){
  const names=['billing_request_allocation_no_delete','billing_request_no_delete'];
  const trgs=await Promise.all(names.map(n=>env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{sql:string}>()));
  await env.DB.batch([...names.map(n=>env.DB.prepare('DROP TRIGGER '+n)),env.DB.prepare('DELETE FROM payment_request_allocations'),env.DB.prepare('DELETE FROM payment_requests'),...trgs.map(t=>env.DB.prepare(t!.sql))]);
}
beforeEach(async()=>{await cleanup();await env.DB.batch(['payment_allocations','invoice_lines','payments','invoices'].map(t=>env.DB.prepare('DELETE FROM '+t)));await resetFamilies();});
afterEach(cleanup);
const family=async(n=0)=>(await createCard('+121255501'+String(80+n).padStart(2,'0'))).family.id;
async function invoice(f:string){
  const i=ulid();await env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',1000,0,1000,'open',?3,?3)").bind(i,f,at).run();return i;
}
const body=(f:string,allocations:Allocation[],n=1,ref:number|null=null)=>({family_id:f,amount:allocations.reduce((s,a)=>s+a.amount,0),currency:'USD',paid_at:at,idempotency_key:key(n),txn_ref:ref===null?null:key(ref),allocations});
const one=(f:string,i:string,amount=100,n=1,ref:number|null=null)=>body(f,[{invoice_id:i,amount}],n,ref);
const rows=async(t:string)=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY '+(t==='event_handlers_done'?'event_id, handler':'id')).all()).results;
async function snapshot(){
  const tables=['payment_requests','payment_request_allocations','payments','payment_allocations','invoices','invoice_lines','events','event_handlers_done','families','stage_history','audit_log'];
  return Object.fromEntries(await Promise.all(tables.map(async t=>[t,await rows(t)] as const)));
}
const getRequest=(id:string)=>env.DB.prepare('SELECT * FROM payment_requests WHERE id=?1').bind(id).first();
const getInvoice=(id:string)=>env.DB.prepare('SELECT * FROM invoices WHERE id=?1').bind(id).first();
const post=(input:unknown,db=env.DB)=>call(frt,'POST',path,{role:'sales',body:input,envOverride:{DB:db}});
const decide=(id:string,action:'confirm'|'reject'='confirm',db=env.DB)=>call(frt,'POST',path+'/'+id+'/'+action,{role:'admin',body:action==='confirm'?{}:{reason_code:'no_proof'},envOverride:{DB:db}});
async function create(input:unknown){
  const r=await post(input);expect(r.status).toBe(200);const v=await r.json<{request_id:string;status:string}>();expect(v.status).toBe('pending');return v.request_id;
}
async function direct(input:unknown){const r=await call(frt,'POST',paymentPath,{role:'admin',body:input});expect(r.status).toBe(200);return r.json<{payment_id:string}>();}
// قرار أحمد 4 Dec 2026: الجسم بقى {code,reason,message} وmessage = نص السبب العربي من المصدر الواحد.
async function expectConflict(r:Response,message=conflict){expect(r.status).toBe(409);expectErrorBody(await r.json(),'conflict',message);}
async function unchanged(fn:()=>Promise<Response>,message=conflict){const before=await snapshot();await expectConflict(await fn(),message);expect(await snapshot()).toEqual(before);}
async function rawRejected(fn:()=>Promise<unknown>){const before=await snapshot();await expect(fn()).rejects.toThrow(/billing_request_confirmation_conflict/);expect(await snapshot()).toEqual(before);}
async function race(loser:(db:D1Database)=>Promise<Response>,winner:()=>Promise<unknown>){
  const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
  let calls=0,settled:Awaited<ReturnType<typeof snapshot>>|undefined;
  proxy.batch=async stmts=>{calls++;if(calls===1){await winner();settled=await snapshot();}return real.batch(stmts);};
  const r=await loser(proxy);expect(calls).toBe(1);expect(settled).toBeDefined();await expectConflict(r);expect(await snapshot()).toEqual(settled);
}
const stamp=async(f:string)=>(await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(f).first<{updated_at:string}>())!.updated_at;
async function merge(f:string,g:string){
  expect((await req('POST','/families/'+g+'/merge','admin',{source_family_id:f,expected_updated_at:await stamp(g),source_expected_updated_at:await stamp(f)})).status).toBe(200);
}
describe('E3 independent transactional guards',()=>{
  it('01 assert family: rejection planned on source cannot commit after merge moves pending request',async()=>{
    const f=await family(),g=await family(1),i=await invoice(f),id=await create(one(f,i));
    // Rejection has no payment/live-family guard, so this isolates the request family CAS.
    await race(db=>decide(id,'reject',db),()=>merge(f,g));
    expect(await getRequest(id)).toMatchObject({family_id:g,status:'pending',decided_by:null,decided_at:null,reason_code:null,confirmed_payment_id:null});
    expect(await getInvoice(i)).toMatchObject({family_id:g,status:'open'});expect(await rows('payments')).toEqual([]);
    const retry=await decide(id,'reject');expect(retry.status).toBe(200);expect(await retry.json()).toEqual({request_id:id,status:'rejected',confirmed_payment_id:null});
    expect(await getRequest(id)).toMatchObject({family_id:g,status:'rejected',reason_code:'no_proof'});expect(await rows('payments')).toEqual([]);
  });
  it.each(['key','ref'] as const)('02 nopay assert on create: concurrent direct payment shares %s on another invoice',async which=>{
    const f=await family(),i=await invoice(f),j=await invoice(f),input=one(f,i,100,1,9),untouched=await getInvoice(i);
    // Separate invoices ensure neither the invoice snapshot nor allocation trigger can mask this guard.
    await race(db=>post(input,db),()=>direct(one(f,j,250,which==='key'?1:2,which==='ref'?9:8)));
    expect(await rows('payment_requests')).toEqual([]);expect(await rows('payment_request_allocations')).toEqual([]);
    expect(await rows('payments')).toMatchObject([{amount:250}]);expect(await rows('payment_allocations')).toMatchObject([{invoice_id:j,amount:250}]);
    expect(await getInvoice(i)).toEqual(untouched);
    await unchanged(()=>post(input),'payment conflicts with existing records');
  });
  it('03 plan assert invoice: partial-to-partial balance race still has enough money but must reject stale plan',async()=>{
    const f=await family(),i=await invoice(f);await direct(one(f,i,100,2));
    const id=await create(one(f,i,200,1)),original=await getRequest(id);
    expect(await getInvoice(i)).toMatchObject({status:'partial',total:1000});
    // Both before and after the winner, a new 200 allocation is partial and fits the balance.
    // Thus the DB allocation trigger alone would allow the stale confirmation.
    await race(db=>decide(id,'confirm',db),()=>direct({...one(f,i,100,3),duplicate_ack:true}));
    expect(await getRequest(id)).toEqual(original);expect(await getInvoice(i)).toMatchObject({status:'partial',total:1000});
    expect((await rows('payment_allocations')).map(a=>a.amount)).toEqual([100,100]);
    const retry=await decide(id);expect(retry.status).toBe(200);
    expect(await getRequest(id)).toMatchObject({status:'confirmed'});expect(await rows('payments')).toHaveLength(3);
    expect((await rows('payment_allocations')).reduce((s,a)=>s+Number(a.amount),0)).toBe(400);
  });
  it('04 plan assert family: equivalent financial guard also blocks late anonymization (regression)',async()=>{
    const f=await family(),i=await invoice(f),id=await create(one(f,i)),before=await getRequest(id);
    await race(db=>decide(id,'confirm',db),async()=>{
      expect((await req('POST','/families/'+f+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:await stamp(f)})).status).toBe(200);
    });
    expect(await getRequest(id)).toEqual(before);expect(await rows('payments')).toEqual([]);expect(await rows('payment_allocations')).toEqual([]);
    await unchanged(()=>decide(id),'family unavailable');
  });
});
// All financial fields are copied from the request except an explicitly selected mismatch.
// Real migration triggers stay enabled. This bypasses domain checks only to test the DB boundary.
async function rawPayment(f:string,id:string,allocations:Allocation[],differentKey=false){
  const pid=ulid(),alternate='f'.repeat(64);
  await env.DB.prepare("INSERT INTO payments(id,family_id,kind,amount,currency,paid_at,idempotency_key_hash,request_hash,txn_ref_hash,created_at,created_by,updated_at) SELECT ?1,family_id,'payment',amount,currency,paid_at,CASE WHEN ?2=1 THEN ?3 ELSE idempotency_key_hash END,request_hash,txn_ref_hash,?4,'user:u_admin',?4 FROM payment_requests WHERE id=?5 AND family_id=?6").bind(pid,differentKey?1:0,alternate,at,id,f).run();
  for(const a of allocations){
    await env.DB.prepare("INSERT INTO payment_allocations(id,payment_id,invoice_id,currency,amount,invoice_status_after,created_at,updated_at,created_by) VALUES(?1,?2,?3,'USD',?4,'partial',?5,?5,'user:u_admin')").bind(ulid(),pid,a.invoice_id,a.amount,at).run();
    await env.DB.prepare("UPDATE invoices SET status='partial' WHERE id=?1").bind(a.invoice_id).run();
  }
  return pid;
}
const rawConfirm=(id:string,pid:string)=>env.DB.prepare("UPDATE payment_requests SET status='confirmed',decided_by='user:u_admin',decided_at=?3,confirmed_payment_id=?2,updated_at=?3 WHERE id=?1").bind(id,pid,at).run();
describe('E3 raw SQL confirmation identity and exact allocation guards',()=>{
  it('05 mig confirm guard: different idempotency hash cannot link otherwise matching payment',async()=>{
    const f=await family(),i=await invoice(f),alloc=[{invoice_id:i,amount:100}],id=await create(body(f,alloc,1,9));
    const pid=await rawPayment(f,id,alloc,true),r=(await getRequest(id))!;
    expect((await rows('payments'))[0]).toMatchObject({id:pid,request_hash:r.request_hash,txn_ref_hash:r.txn_ref_hash,idempotency_key_hash:'f'.repeat(64)});
    expect(r.idempotency_key_hash).not.toBe('f'.repeat(64));
    await rawRejected(()=>rawConfirm(id,pid));
    // Positive control: fix only the offending key and require the raw transition to pass.
    await env.DB.prepare('UPDATE payments SET idempotency_key_hash=?2 WHERE id=?1').bind(pid,r.idempotency_key_hash).run();
    await rawConfirm(id,pid);expect(await getRequest(id)).toMatchObject({status:'confirmed',confirmed_payment_id:pid});
  });
  it.each(['swapped amounts','different invoice'] as const)('06 mig allocs equal: same count and sum but %s must fail',async mismatch=>{
    const f=await family(),i=await invoice(f),j=await invoice(f),k=await invoice(f);
    const requested=[{invoice_id:i,amount:40},{invoice_id:j,amount:60}],id=await create(body(f,requested));
    const actual=mismatch==='swapped amounts'?[{invoice_id:i,amount:60},{invoice_id:j,amount:40}]:[{invoice_id:i,amount:40},{invoice_id:k,amount:60}];
    const pid=await rawPayment(f,id,actual),facts=await rows('payment_allocations');
    expect(facts).toHaveLength(2);expect(facts.reduce((s,a)=>s+Number(a.amount),0)).toBe(100);
    await rawRejected(()=>rawConfirm(id,pid));
    // Positive control using fixture-only SQL: repair just the mismatching allocation facts.
    if(mismatch==='swapped amounts'){
      await env.DB.prepare('UPDATE payment_allocations SET amount=CASE WHEN invoice_id=?2 THEN 40 ELSE 60 END WHERE payment_id=?1').bind(pid,i).run();
    }else{
      // Replace only the deliberately invalid, unconfirmed fixture; keep the same payment and amount.
      await env.DB.batch([env.DB.prepare('DELETE FROM payment_allocations WHERE payment_id=?1 AND invoice_id=?2').bind(pid,k),
        env.DB.prepare("INSERT INTO payment_allocations(id,payment_id,invoice_id,currency,amount,invoice_status_after,created_at,updated_at,created_by) VALUES(?1,?2,?3,'USD',60,'partial',?4,?4,'user:u_admin')").bind(ulid(),pid,j,at)]);
      await env.DB.prepare("UPDATE invoices SET status=CASE WHEN id=?1 THEN 'open' ELSE 'partial' END WHERE id IN (?1,?2)").bind(k,j).run();
    }
    await rawConfirm(id,pid);expect(await getRequest(id)).toMatchObject({status:'confirmed',confirmed_payment_id:pid});
  });
});
describe('E3 conflict mapping through real HTTP and D1 rollback',()=>{
  it.each(['allocation_conflict','confirmation_conflict'] as const)('07 conflict regex: billing_request_%s maps to 409, never 500',async suffix=>{
    const f=await family(),i=await invoice(f),input=one(f,i);
    const id=suffix==='confirmation_conflict'?await create(input):null;
    // Inject exactly the migration error at its real write boundary, without disabling any guard.
    // These trigger failures are normally masked by earlier domain/transaction checks.
    const boundary=suffix==='allocation_conflict'?'BEFORE INSERT ON payment_request_allocations':"BEFORE UPDATE OF status ON payment_requests WHEN NEW.status='confirmed'";
    await env.DB.prepare('CREATE TRIGGER e3_guard_test_abort '+boundary+" BEGIN SELECT RAISE(ABORT,'billing_request_"+suffix+"'); END").run();
    try{await unchanged(()=>id===null?post(input):decide(id));}
    finally{await env.DB.prepare('DROP TRIGGER e3_guard_test_abort').run();}
    if(id===null){expect(await rows('payment_requests')).toEqual([]);await create(input);}
    else{expect(await getRequest(id)).toMatchObject({status:'pending',confirmed_payment_id:null});expect(await rows('payments')).toEqual([]);expect((await decide(id)).status).toBe(200);}
  });
});
