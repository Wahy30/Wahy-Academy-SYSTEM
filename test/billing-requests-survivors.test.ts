import { recordLegacyCollision } from './support/payment-legacy-collision';
// UNAPPROVED DRAFT, owner to confirm; reviewed by ChatGPT only. Fictional fixtures.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ApiError, API_ERROR_STATUS, type ApiErrorCode, type Principal } from '../src/contracts/api';
import type { ActorRef } from '../src/contracts/types';
import { ulid } from '../src/shared/ulid';
import { TxImpl } from '../src/worker/tx';
import { authorize } from '../src/worker/rbac';
import { def } from '../src/modules/billing/module';
import { createRequest, decide } from '../src/modules/billing/requests';
import { record, type Ctx } from '../src/modules/billing/service';
import { createCard, resetFamilies } from './support/families-harness';
import { REASON_TEXT } from '../src/shared/reason-text';

const at='2026-01-15T12:00:00.000Z',now=new Date(at);
const sales:Principal={kind:'user',userId:'u_sales',role:'sales'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'},owner:Principal={kind:'user',userId:'u_owner',role:'owner'},token:Principal={kind:'service',tokenId:'fake_billing',scopes:['billing.recordPayment']};
const key=(n=1)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
function ctx(p:Principal=sales,db=env.DB,actorOverride?:ActorRef):Ctx{
  const actor:ActorRef=actorOverride??(p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`);
  return {db,now,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor,now:()=>now})};
}
async function cleanup(){
  const names=['billing_request_allocation_no_delete','billing_request_no_delete'];
  const trgs=await Promise.all(names.map(n=>env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{sql:string}>()));
  await env.DB.batch([...names.map(n=>env.DB.prepare('DROP TRIGGER '+n)),env.DB.prepare('DELETE FROM payment_request_allocations'),env.DB.prepare('DELETE FROM payment_requests'),...trgs.map(t=>env.DB.prepare(t!.sql))]);
}
beforeEach(async()=>{await cleanup();await env.DB.batch(['payment_allocations','invoice_lines','payments','invoices'].map(t=>env.DB.prepare('DELETE FROM '+t)));await resetFamilies();});
afterEach(cleanup);
const rows=async(t:string)=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY '+(t==='event_handlers_done'?'event_id, handler':'id')).all()).results;
async function snapshot(){
  const tables=['payment_requests','payment_request_allocations','payments','payment_allocations','invoices','invoice_lines','events','event_handlers_done','stage_history','families','audit_log'];
  return Object.fromEntries(await Promise.all(tables.map(async t=>[t,await rows(t)] as const)));
}
type Snapshot=Awaited<ReturnType<typeof snapshot>>;
async function expectError(fn:()=>Promise<unknown>,code:ApiErrorCode,message:string){
  const error=await fn().then(()=>null,(e:unknown)=>e);
  expect(error).toBeInstanceOf(ApiError);expect(error).toMatchObject({code,message});
  expect(API_ERROR_STATUS[(error as ApiError).code]).toBe(API_ERROR_STATUS[code]);
}
async function unchanged(fn:()=>Promise<unknown>,code:ApiErrorCode,message:string){
  const before=await snapshot();await expectError(fn,code,message);expect(await snapshot()).toEqual(before);
}
async function rawRejected(fn:()=>Promise<unknown>,message:RegExp){
  const before=await snapshot();await expect(fn()).rejects.toThrow(message);expect(await snapshot()).toEqual(before);
}
async function invoice(f:string){
  const id=ulid();await env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',1000,0,1000,'open',?3,?3)").bind(id,f,at).run();return id;
}
async function fixture(){
  const f=(await createCard('+12125550180')).family.id,i=await invoice(f);
  return {f,i,body:{family_id:f,amount:100,currency:'USD',paid_at:at,idempotency_key:key(),allocations:[{invoice_id:i,amount:100}]}};
}
const confirm=(id:string,p:Principal=admin,db=env.DB)=>decide(ctx(p,db),id,{decision:'confirm'});
const reject=(id:string,p:Principal=admin,db=env.DB)=>decide(ctx(p,db),id,{decision:'reject',reason_code:'no_proof'});
const generic='payment request conflicts with existing records',replayError='idempotency key already used for a different payment request',decidedError='payment request already decided',allocError='payment request allocations do not match amount';
const rawRequest=async(f:string)=>{
  const id=ulid();await env.DB.prepare("INSERT INTO payment_requests(id,family_id,amount,currency,paid_at,idempotency_key_hash,request_hash,status,created_at,created_by,updated_at) VALUES(?1,?2,100,'USD',?3,?4,?5,'pending',?3,'user:u_sales',?3)").bind(id,f,at,'a'.repeat(64),'b'.repeat(64)).run();return id;
};
const rawAlloc=(id:string,i:string,n:number)=>env.DB.prepare("INSERT INTO payment_request_allocations(id,request_id,invoice_id,currency,amount,created_at,created_by,updated_at) VALUES(?1,?2,?3,'USD',?4,?5,'user:u_sales',?5)").bind(ulid(),id,i,n,at).run();
const rawConfirm=(id:string,pid:string)=>env.DB.prepare("UPDATE payment_requests SET status='confirmed',decided_by='user:u_admin',decided_at=?3,confirmed_payment_id=?2,updated_at=?3 WHERE id=?1").bind(id,pid,at).run();
// Interleave an actual competing transaction before the real batch, not a mocked outcome.
function interleave(action:()=>Promise<void>){
  const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
  let ran=false;proxy.batch=async stmts=>{if(!ran){ran=true;await action();}return real.batch(stmts);};
  return {proxy,ran:()=>ran};
}
function noBatch(){
  const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
  let calls=0;proxy.batch=async stmts=>{calls++;return real.batch(stmts);};return {proxy,calls:()=>calls};
}
describe('E1 request domain mutation survivors (no HTTP routes yet)',()=>{
  it('01 actor mismatch: authorization and transaction actor must agree',async()=>{
    const {body}=await fixture();
    await unchanged(()=>createRequest(ctx(sales,env.DB,'user:u_admin'),body),'forbidden','request actor mismatch');
    const r=await createRequest(ctx(),body);
    await unchanged(()=>decide(ctx(admin,env.DB,'user:u_owner'),r.request_id,{decision:'reject',reason_code:'no_proof'}),'forbidden','request actor mismatch');
  });
  it('02 scope: rejects wrong permission or non-all scope even on internal calls',async()=>{
    const {body}=await fixture(),r=await createRequest(ctx(),body),c=ctx(admin);
    const readToken:Principal={kind:'service',tokenId:'fake_read',scopes:['billing.read']};
    const t=ctx(token,env.DB,'service:fake_read');
    const cases=[{...c,auth:authorize(admin,'billing.read')!},{...c,auth:{...c.auth,scope:'own' as const}},{...t,auth:authorize(readToken,'billing.read')!}];
    for(const bad of cases){
      await unchanged(()=>createRequest(bad,{...body,idempotency_key:key(2)}),'forbidden','billing scope is not supported');
      await unchanged(()=>decide(bad,r.request_id,{decision:'reject',reason_code:'no_proof'}),'forbidden','billing scope is not supported');
    }
  });
  it('03 replay: confirmed request replay precedes payment collision and balance checks',async()=>{
    const {body}=await fixture(),r=await createRequest(ctx(),body),confirmed=await confirm(r.request_id),before=await snapshot(),spy=noBatch();
    expect(await createRequest(ctx(sales,spy.proxy),body)).toEqual((({ledger_warning:_w,...c}:any)=>c)(confirmed));expect(spy.calls()).toBe(0);expect(await snapshot()).toEqual(before);
  });
  it('04 replay creator: same fingerprint and key cannot reveal another creator request',async()=>{
    const {body}=await fixture();await createRequest(ctx(),body);
    // قرار 7 ديسمبر 2026: إعادة نفس المفتاح من شخص تاني بقت 409 بسبب idempotency_key_reused بنص عربي
    // بيقول إن المفتاح مستخدم في طلب شخص آخر — نفس السلوك (مفيش كشف لطلب حد تاني)، والنص القديم كان إنجليزي.
    for(const other of [ctx(owner),ctx(admin)]){
      const before=await snapshot();
      await expect(createRequest(other,body)).rejects.toThrow(/شخص آخر/);
      expect(await snapshot()).toEqual(before);
    }
  });
  it('05 kind: scoped service token cannot confirm or reject',async()=>{
    const {body}=await fixture(),r=await createRequest(ctx(),body);
    await unchanged(()=>confirm(r.request_id,token),'forbidden','payment request decision requires administration');
    await unchanged(()=>reject(r.request_id,token),'forbidden','payment request decision requires administration');
  });
  it('06 keys: extra decision keys are rejected before writes',async()=>{
    const {body}=await fixture(),r=await createRequest(ctx(),body);
    for(const input of [{decision:'confirm',extra:1},{decision:'reject',reason_code:'no_proof',extra:1}]){
      await unchanged(()=>decide(ctx(admin),r.request_id,input),'validation','invalid payment request decision');
    }
  });
  it('07 decision: unsupported decision cannot become a rejection',async()=>{
    const {body}=await fixture(),r=await createRequest(ctx(),body);
    for(const decision of ['approve','pending',null,undefined])await unchanged(()=>decide(ctx(admin),r.request_id,{decision,reason_code:'no_proof'}),'validation','invalid payment request decision');
  });
  it('08 notfound: valid missing request ID returns not_found',async()=>{
    await unchanged(()=>confirm(ulid()),'not_found',REASON_TEXT.payment_not_found);
    await unchanged(()=>reject(ulid()),'not_found',REASON_TEXT.payment_not_found);
  });
  it('09 decided: terminal status errors precede self-decision and financial checks',async()=>{
    const {body}=await fixture(),r=await createRequest(ctx(),body);await confirm(r.request_id);
    await unchanged(()=>confirm(r.request_id),'conflict',decidedError);await unchanged(()=>reject(r.request_id),'conflict',decidedError);
    const other=await createRequest(ctx(),{...body,idempotency_key:key(2)});await reject(other.request_id);
    await unchanged(()=>confirm(other.request_id),'conflict',decidedError);await unchanged(()=>reject(other.request_id),'conflict',decidedError);
  });
  it('10 assert pending: concurrent rejection wins without a phantom decision audit',async()=>{
    const {body}=await fixture(),r=await createRequest(ctx(),body);let winner:Snapshot|undefined;
    const race=interleave(async()=>{expect((await reject(r.request_id,owner)).status).toBe('rejected');winner=await snapshot();});
    await expectError(()=>reject(r.request_id,admin,race.proxy),'conflict',generic);
    expect(race.ran()).toBe(true);expect(winner).toBeDefined();expect(await snapshot()).toEqual(winner);
  });
  it('11 alloc len: empty schema-valid pending header cannot be confirmed (sum guard also rejects)',async()=>{
    const {f}=await fixture(),id=await rawRequest(f);
    await unchanged(()=>confirm(id),'conflict',allocError);
  });
  it('12 alloc sum: raw under-allocation passes insert trigger but fails domain before any batch',async()=>{
    const {f,i}=await fixture(),id=await rawRequest(f);await rawAlloc(id,i,99);
    const spy=noBatch();await unchanged(()=>confirm(id,admin,spy.proxy),'conflict',allocError);expect(spy.calls()).toBe(0);
  });
  it.each(['key','ref'] as const)('13 nopay confirm: preflight collision by %s is rejected without a batch',async which=>{
    const {body}=await fixture(),input={...body,txn_ref:key(9)},r=await createRequest(ctx(),input);
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    const collision=which==='key'?{...input,txn_ref:null}:{...input,idempotency_key:key(2)};
    await unchanged(()=>record(ctx(admin),collision),'conflict','payment conflicts with existing records');
    await recordLegacyCollision(ctx(admin),collision);
    const spy=noBatch();await unchanged(()=>confirm(r.request_id,admin,spy.proxy),'conflict','payment conflicts with existing records');expect(spy.calls()).toBe(0);
  });
  it('14 plan key: confirmed payment keeps the exact reference hash and replay key',async()=>{
    const {body}=await fixture(),r=await createRequest(ctx(),{...body,txn_ref:key(9)}),before=(await rows('payment_requests'))[0]!;
    expect(before.txn_ref_hash).toMatch(/^[0-9a-f]{64}$/);
    const c=await confirm(r.request_id),p=(await rows('payments'))[0]!;
    expect(p).toMatchObject({id:c.confirmed_payment_id,txn_ref_hash:before.txn_ref_hash,idempotency_key_hash:before.idempotency_key_hash,request_hash:before.request_hash});
    await unchanged(()=>record(ctx(admin),{...body,idempotency_key:key(2),txn_ref:key(9)}),'conflict','payment conflicts with existing records');
  });
  it('15 update pending: concurrent confirmation cannot be followed by another decision or audit',async()=>{
    const {body}=await fixture(),r=await createRequest(ctx(),body);let winner:Snapshot|undefined;
    const race=interleave(async()=>{expect((await confirm(r.request_id,owner)).status).toBe('confirmed');winner=await snapshot();});
    await expectError(()=>reject(r.request_id,admin,race.proxy),'conflict',generic);
    expect(race.ran()).toBe(true);expect(winner).toBeDefined();expect(await snapshot()).toEqual(winner);
  });
  it('16 conflict map: competing request unique violation replays the winning request',async()=>{
    const {body}=await fixture();let winner:Awaited<ReturnType<typeof createRequest>>|undefined,settled:Snapshot|undefined;
    const race=interleave(async()=>{winner=await createRequest(ctx(),body);settled=await snapshot();});
    expect(await createRequest(ctx(sales,race.proxy),body)).toEqual(winner);
    expect(race.ran()).toBe(true);expect(winner).toBeDefined();expect(await snapshot()).toEqual(settled);
  });
  it('17 conflict decide: real SQL confirmation conflict maps to generic conflict and rolls back',async()=>{
    const {body}=await fixture(),r=await createRequest(ctx(),body);
    await env.DB.prepare("CREATE TRIGGER request_survivor_abort BEFORE UPDATE OF status ON payment_requests WHEN NEW.status='confirmed' BEGIN SELECT RAISE(ABORT,'billing_request_confirmation_conflict'); END").run();
    try{await unchanged(()=>confirm(r.request_id),'conflict',generic);}
    finally{await env.DB.prepare('DROP TRIGGER request_survivor_abort').run();}
    expect((await confirm(r.request_id)).status).toBe('confirmed');
  });
});
describe('E1 migration survivors: independent raw SQL defenses',()=>{
  // Raw financial facts intentionally bypass domain validation. All confirmation predicates except the named mutation match.
  async function rawPayment(f:string,i:string,id:string,amount:number,by:string){
    const pid=ulid();
    await env.DB.prepare("INSERT INTO payments(id,family_id,kind,amount,currency,paid_at,idempotency_key_hash,request_hash,txn_ref_hash,created_at,created_by,updated_at) SELECT ?1,family_id,'payment',?2,currency,paid_at,idempotency_key_hash,request_hash,txn_ref_hash,?3,?4,?3 FROM payment_requests WHERE id=?5 AND family_id=?6").bind(pid,amount,at,by,id,f).run();
    await env.DB.prepare("INSERT INTO payment_allocations(id,payment_id,invoice_id,currency,amount,invoice_status_after,created_at,updated_at,created_by) VALUES(?1,?2,?3,'USD',100,'partial',?4,?4,?5)").bind(ulid(),pid,i,at,by).run();
    await env.DB.prepare("UPDATE invoices SET status='partial' WHERE id=?1").bind(i).run();
    return pid;
  }
  it('18 mig confirm guard: raw payment amount must equal request even when allocations match',async()=>{
    const {f,i}=await fixture(),id=await rawRequest(f);await rawAlloc(id,i,100);
    const pid=await rawPayment(f,i,id,101,'user:u_admin');
    await rawRejected(()=>rawConfirm(id,pid),/billing_request_confirmation_conflict/);
    // Positive control: correcting only the mismatching fact makes the raw transition valid.
    await env.DB.prepare('UPDATE payments SET amount=100 WHERE id=?1').bind(pid).run();await rawConfirm(id,pid);
    expect((await rows('payment_requests'))[0]).toMatchObject({status:'confirmed',confirmed_payment_id:pid});
  });
  it('19 mig confirm by: raw payment creator must be the actual decider',async()=>{
    const {f,i}=await fixture(),id=await rawRequest(f);await rawAlloc(id,i,100);
    const pid=await rawPayment(f,i,id,100,'user:u_owner');
    await rawRejected(()=>rawConfirm(id,pid),/billing_request_confirmation_conflict/);
    await env.DB.prepare("UPDATE payments SET created_by='user:u_admin' WHERE id=?1").bind(pid).run();await rawConfirm(id,pid);
    expect((await rows('payment_requests'))[0]).toMatchObject({status:'confirmed',confirmed_payment_id:pid});
  });
  it('20 mig alloc count: ten raw allocations allowed, eleventh blocked despite available amount',async()=>{
    const {f,i}=await fixture(),id=await rawRequest(f),ids=[i];
    for(let n=1;n<11;n++)ids.push(await invoice(f));
    for(const iid of ids.slice(0,10))await rawAlloc(id,iid,1);
    expect(await rows('payment_request_allocations')).toHaveLength(10);
    await rawRejected(()=>rawAlloc(id,ids[10]!,1),/billing_request_allocation_conflict/);
  });
  it('21 mig alloc status: raw allocation to paid invoice forbidden',async()=>{
    const {f,i,body}=await fixture(),id=await rawRequest(f);
    await record(ctx(admin),{...body,idempotency_key:key(2),amount:1000,allocations:[{invoice_id:i,amount:1000}]});
    expect(await env.DB.prepare('SELECT status FROM invoices WHERE id=?1').bind(i).first()).toEqual({status:'paid'});
    await rawRejected(()=>rawAlloc(id,i,1),/billing_request_allocation_conflict/);
    const open=await invoice(f);await rawAlloc(id,open,1);expect(await rows('payment_request_allocations')).toHaveLength(1);
  });
});
