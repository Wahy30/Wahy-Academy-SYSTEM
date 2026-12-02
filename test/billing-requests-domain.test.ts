import { recordLegacyCollision } from './support/payment-legacy-collision';
// UNAPPROVED DRAFT, owner to confirm; reviewed by ChatGPT only. Fictional fixtures.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import type { ActorRef } from '../src/contracts/types';
import { ulid } from '../src/shared/ulid';
import { TxImpl } from '../src/worker/tx';
import { authorize } from '../src/worker/rbac';
import { def } from '../src/modules/billing/module';
import { createRequest, decide } from '../src/modules/billing/requests';
import { record, type Ctx } from '../src/modules/billing/service';
import { createCard, req, resetFamilies } from './support/families-harness';
import { count } from './support/harness';

const at='2026-01-15T12:00:00.000Z',now=new Date(at);
const sales:Principal={kind:'user',userId:'u_sales',role:'sales'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'},owner:Principal={kind:'user',userId:'u_owner',role:'owner'},token:Principal={kind:'service',tokenId:'fake_billing',scopes:['billing.recordPayment']};
const key=(n=1)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
function ctx(p:Principal=sales,db=env.DB):Ctx{
  const actor:ActorRef=p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`;
  return {db,now,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor,now:()=>now})};
}
// Only this test file makes request rows. Temporarily drop and restore the two hard-delete guards for fixture cleanup.
async function clearRequests(){
  const names=['billing_request_allocation_no_delete','billing_request_no_delete'];
  const trgs=await Promise.all(names.map(n=>env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{sql:string}>()));
  await env.DB.batch([...names.map(n=>env.DB.prepare('DROP TRIGGER '+n)),env.DB.prepare('DELETE FROM payment_request_allocations'),env.DB.prepare('DELETE FROM payment_requests'),...trgs.map(t=>env.DB.prepare(t!.sql))]);
}
beforeEach(async()=>{await clearRequests();await env.DB.batch(['payment_allocations','invoice_lines','payments','invoices'].map(t=>env.DB.prepare('DELETE FROM '+t)));await resetFamilies();});
afterEach(clearRequests);
let seq=0;
async function family(){return (await createCard('+121255501'+String(20+(++seq)%70).padStart(2,'0'))).family.id;}
async function invoice(f:string,currency='USD'){
  const i=ulid();await env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05',?3,1000,0,1000,'open',?4,?4)").bind(i,f,currency,at).run();return i;
}
async function fixture(){
  const f=await family(),i=await invoice(f);
  return {f,i,body:{family_id:f,amount:100,currency:'USD',paid_at:at,idempotency_key:key(),allocations:[{invoice_id:i,amount:100}]}};
}
const rows=async(t:string)=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY id').all()).results;
const audit=async()=>rows('audit_log');
const financial=async()=>({payments:await rows('payments'),allocations:await rows('payment_allocations'),invoices:await rows('invoices'),events:await rows('events'),history:await rows('stage_history'),revenue:(await env.DB.prepare("SELECT currency,SUM(CASE WHEN kind='payment' THEN amount ELSE -amount END) AS amount FROM payments WHERE deleted_at IS NULL GROUP BY currency ORDER BY currency").all<{currency:string;amount:number}>()).results});
const snapshot=async()=>({financial:await financial(),requests:await rows('payment_requests'),requested:await rows('payment_request_allocations'),audit:await audit()});
const requestRow=(id:string)=>env.DB.prepare('SELECT * FROM payment_requests WHERE id=?1').bind(id).first();
const confirm=(id:string,p:Principal=admin,db=env.DB)=>decide(ctx(p,db),id,{decision:'confirm'});
const reject=(id:string,p:Principal=admin,reason_code:unknown='no_proof')=>decide(ctx(p),id,{decision:'reject',reason_code});
async function unchanged(fn:()=>Promise<unknown>,code:string){
  const before=await snapshot();await expect(fn()).rejects.toMatchObject({code});expect(await snapshot()).toEqual(before);
}
async function delta(before:Awaited<ReturnType<typeof audit>>){
  const all=await audit(),ids=new Set(before.map(x=>x.id));expect(all.filter(x=>ids.has(x.id))).toEqual(before);return all.filter(x=>!ids.has(x.id));
}
const reason='no_proof',created='user:u_sales',decided='user:u_admin';
async function insertRaw(f:string,over:Record<string,unknown>={}){
  const vals:Record<string,unknown>={id:ulid(),family_id:f,amount:100,currency:'USD',paid_at:at,idempotency_key_hash:'a'.repeat(64),request_hash:'b'.repeat(64),txn_ref_hash:null,status:'pending',created_at:at,created_by:created,updated_at:at,deleted_at:null,decided_by:null,decided_at:null,reason_code:null,confirmed_payment_id:null,...over};
  const names=Object.keys(vals);
  await env.DB.prepare('INSERT INTO payment_requests('+names.join(',')+') VALUES('+names.map((_,i)=>'?'+(i+1)).join(',')+')').bind(...Object.values(vals)).run();
  return vals.id as string;
}
async function update(id:string,set:string,...params:unknown[]){return env.DB.prepare('UPDATE payment_requests SET '+set+' WHERE id=?1').bind(id,...params).run();}
describe('request domain: separate from financial ledger',()=>{
  it('pending creates only request facts and audits, no payment, invoice change, revenue or event; exact replay is read-only',async()=>{
    const {f,i,body}=await fixture(),before=await financial(),base=await audit();
    const r=await createRequest(ctx(),{...body,txn_ref:key(9)});
    expect(r).toEqual({request_id:expect.any(String),status:'pending',confirmed_payment_id:null});
    expect(await financial()).toEqual(before);
    expect(await requestRow(r.request_id)).toMatchObject({family_id:f,amount:100,currency:'USD',paid_at:at,status:'pending',created_by:created,decided_by:null,decided_at:null,reason_code:null,confirmed_payment_id:null,idempotency_key_hash:expect.stringMatching(/^[0-9a-f]{64}$/),txn_ref_hash:expect.stringMatching(/^[0-9a-f]{64}$/)});
    expect(await rows('payment_request_allocations')).toMatchObject([{request_id:r.request_id,invoice_id:i,amount:100,currency:'USD'}]);
    expect((await delta(base)).map(a=>[a.entity,a.action]).sort()).toEqual([['payment_request_allocations','create'],['payment_requests','create']]);
    const settled=await snapshot();expect(await createRequest(ctx(),{...body,txn_ref:key(9)})).toEqual(r);expect(await snapshot()).toEqual(settled);
    await unchanged(()=>createRequest(ctx(),{...body,txn_ref:key(8)}),'conflict');
    await unchanged(()=>createRequest(ctx(owner),{...body,txn_ref:key(9)}),'conflict');
  });
  it('confirms once with exact financial facts and one payment.recorded event, with atomic audit',async()=>{
    const {f,i,body}=await fixture(),r=await createRequest(ctx(),body),base=await audit();
    const result=await confirm(r.request_id);
    expect(result).toMatchObject({request_id:r.request_id,status:'confirmed',confirmed_payment_id:expect.any(String)});
    const pid=result.confirmed_payment_id!;
    expect(await requestRow(r.request_id)).toMatchObject({status:'confirmed',decided_by:decided,decided_at:at,reason_code:null,confirmed_payment_id:pid});
    expect(await rows('payments')).toMatchObject([{id:pid,family_id:f,kind:'payment',amount:100,currency:'USD',paid_at:at,created_by:decided}]);
    expect(await rows('payment_allocations')).toMatchObject([{payment_id:pid,invoice_id:i,amount:100,currency:'USD',invoice_status_after:'partial'}]);
    expect(await env.DB.prepare('SELECT status FROM invoices WHERE id=?1').bind(i).first()).toEqual({status:'partial'});
    const events=(await rows('events')).filter(e=>e.name==='payment.recorded');expect(events).toHaveLength(1);
    expect(JSON.parse(String(events[0]!.payload_json))).toEqual({paymentId:pid,familyId:f,amountMinor:100,currency:'USD'});
    expect((await delta(base)).map(a=>[a.entity,a.action]).sort()).toEqual([['invoices','update'],['payment_allocations','create'],['payment_requests','confirm'],['payments','create']]);
    await unchanged(()=>confirm(r.request_id),'conflict');await unchanged(()=>reject(r.request_id),'conflict');
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    // Request-owned identity is reserved even after confirmation; exact same-route replay stays read-only.
    await unchanged(()=>record(ctx(admin),body),'conflict');
    const settled=await snapshot();expect(await createRequest(ctx(),body)).toEqual((({ledger_warning:_w,...c})=>c)(result));expect(await snapshot()).toEqual(settled);
  });
  it('reject requires an allowed reason and remains permanently nonfinancial',async()=>{
    const {body}=await fixture(),r=await createRequest(ctx(),body),before=await financial(),base=await audit();
    for(const input of [{decision:'reject'},{decision:'reject',reason_code:'free text'},{decision:'confirm',reason_code:reason}])await unchanged(()=>decide(ctx(admin),r.request_id,input),'validation');
    expect(await reject(r.request_id)).toEqual({request_id:r.request_id,status:'rejected',confirmed_payment_id:null});
    expect(await requestRow(r.request_id)).toMatchObject({status:'rejected',reason_code:reason,decided_by:decided,decided_at:at});
    expect(await financial()).toEqual(before);expect((await delta(base)).map(a=>[a.entity,a.action])).toEqual([['payment_requests','reject']]);
    await unchanged(()=>confirm(r.request_id),'conflict');await unchanged(()=>reject(r.request_id),'conflict');
  });
  it('only a different human administrator can decide; service tokens and sales cannot',async()=>{
    const {body}=await fixture(),r=await createRequest(ctx(admin),body);
    for(const p of [sales,token,admin]){await unchanged(()=>confirm(r.request_id,p),'forbidden');await unchanged(()=>reject(r.request_id,p),'forbidden');}
    expect((await confirm(r.request_id,owner)).status).toBe('confirmed');
  });
  it('pending does not reserve balance; changed balance rejects confirm without writes',async()=>{
    const {f,i,body}=await fixture(),r=await createRequest(ctx(),body);
    await record(ctx(admin),{...body,idempotency_key:key(2),amount:1000,allocations:[{invoice_id:i,amount:1000}]});
    await unchanged(()=>confirm(r.request_id),'conflict');expect(await requestRow(r.request_id)).toMatchObject({family_id:f,status:'pending'});
  });
  it('direct payment collision by key or reference never creates or adopts a second payment',async()=>{
    const {body}=await fixture(),r=await createRequest(ctx(),{...body,txn_ref:key(9)});
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    const other={...body,txn_ref:key(9),idempotency_key:key(2)};
    await unchanged(()=>record(ctx(admin),other),'conflict');
    await recordLegacyCollision(ctx(admin),other);
    await unchanged(()=>confirm(r.request_id),'conflict');
    await unchanged(()=>createRequest(ctx(),{...body,txn_ref:key(9),idempotency_key:key(3)}),'conflict');
  });
  it('future timestamps still rejected at create and at confirmation',async()=>{
    const {body}=await fixture(),future={...body,paid_at:new Date(now.getTime()+300001).toISOString()};
    await unchanged(()=>createRequest(ctx(),future),'validation');
    const r=await createRequest(ctx(),body),earlier=new Date(now.getTime()-300001),c=ctx(admin);
    await unchanged(()=>decide({...c,now:earlier},r.request_id,{decision:'confirm'}),'validation');
  });
  it('rolls back the entire confirmation if recording the financial allocation fails',async()=>{
    const {body}=await fixture(),r=await createRequest(ctx(),body),before=await snapshot();
    await env.DB.prepare("CREATE TRIGGER request_test_abort BEFORE INSERT ON payment_allocations BEGIN SELECT RAISE(ABORT,'request_test_abort'); END").run();
    try{await expect(confirm(r.request_id)).rejects.toThrow(/request_test_abort/);expect(await snapshot()).toEqual(before);}
    finally{await env.DB.prepare('DROP TRIGGER request_test_abort').run();}
    expect((await confirm(r.request_id)).status).toBe('confirmed');
  });
  it('merge moves ownership and preserves hashes, then confirmation uses the canonical family',async()=>{
    const {f,body}=await fixture(),target=await family(),r=await createRequest(ctx(),body),before=await requestRow(r.request_id);
    const stamp=async(id:string)=>(await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(id).first<{updated_at:string}>())!.updated_at;
    expect((await req('POST','/families/'+target+'/merge','admin',{source_family_id:f,expected_updated_at:await stamp(target),source_expected_updated_at:await stamp(f)})).status).toBe(200);
    expect(await requestRow(r.request_id)).toMatchObject({family_id:target,request_hash:before!.request_hash,idempotency_key_hash:before!.idempotency_key_hash});
    expect((await confirm(r.request_id)).status).toBe('confirmed');expect(await rows('payments')).toMatchObject([{family_id:target}]);
  });
  it('anonymization retains opaque request facts but prevents confirmation',async()=>{
    const {f,body}=await fixture(),r=await createRequest(ctx(),body),before=await requestRow(r.request_id);
    const card=await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(f).first<{updated_at:string}>();
    expect((await req('POST','/families/'+f+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:card!.updated_at})).status).toBe(200);
    expect(await requestRow(r.request_id)).toEqual(before);await unchanged(()=>confirm(r.request_id),'conflict');
  });
});
describe('0023 database constraints independently of domain',()=>{
  it.each([{amount:0},{amount:-1},{amount:1.5},{amount:2**53},{currency:'EUR'},{currency:null},{paid_at:'bad'},{paid_at:'2026-01-15T12:00:00Z'},{status:'unknown'},{created_by:null},{created_by:'fake'},{idempotency_key_hash:'bad'},{request_hash:'A'.repeat(64)},{txn_ref_hash:'x'},{deleted_at:at},{decided_by:decided},{decided_at:at},{reason_code:reason},{confirmed_payment_id:'missing'},{status:'confirmed',decided_by:decided,decided_at:at},{status:'rejected',decided_by:decided,decided_at:at,reason_code:reason}])('rejects malformed initial request %j',async over=>{
    const {f}=await fixture();await expect(insertRaw(f,over)).rejects.toThrow();expect(await rows('payment_requests')).toEqual([]);
  });
  it('unique replay key, no family reassignment, financial fact rewrite, soft-delete or physical delete',async()=>{
    const {f}=await fixture(),g=await family(),id=await insertRaw(f);
    await expect(insertRaw(f)).rejects.toThrow(/UNIQUE|billing_payment_request_immutable/); // the 0102 no_replace guard fires before the UNIQUE error; the duplicate is still refused
    for(const [set,value] of [['amount=?2',101],['family_id=?2',g],['currency=?2','EGP'],['deleted_at=?2',at],['created_by=?2',decided],['request_hash=?2','c'.repeat(64)],['idempotency_key_hash=?2','d'.repeat(64)],['txn_ref_hash=?2','e'.repeat(64)],['paid_at=?2','2026-01-14T12:00:00.000Z']] as const)await expect(update(id,set,value)).rejects.toThrow(/append_only/);
    await expect(env.DB.prepare('DELETE FROM payment_requests WHERE id=?1').bind(id).run()).rejects.toThrow(/append_only/);
    expect(await requestRow(id)).toMatchObject({status:'pending',amount:100,family_id:f});
  });
  it('requires complete decision fields, distinct human decider, allowed reason and real matching payment',async()=>{
    const {f}=await fixture(),id=await insertRaw(f);
    for(const [by,when,why] of [[null,at,reason],[decided,null,reason],[decided,at,null],[decided,at,'free text'],[created,at,reason],['service:fake',at,reason],[decided,'bad',reason]]){
      await expect(update(id,"status='rejected',decided_by=?2,decided_at=?3,reason_code=?4",by,when,why)).rejects.toThrow();
    }
    await expect(update(id,"status='confirmed',decided_by=?2,decided_at=?3,confirmed_payment_id=?4",decided,at,ulid())).rejects.toThrow(/confirmation_conflict/);
    await update(id,"status='rejected',decided_by=?2,decided_at=?3,reason_code=?4",decided,at,reason);
    await expect(update(id,"status='pending',decided_by=NULL,decided_at=NULL,reason_code=NULL")).rejects.toThrow(/append_only/);
    await expect(update(id,"reason_code='other'")).rejects.toThrow(/append_only/);
  });
  it('allocation constraints reject wrong family/currency, over-allocation, duplicate, edits, deletes and terminal insertion',async()=>{
    const {f,i}=await fixture(),g=await family(),other=await invoice(g),egp=await invoice(f,'EGP'),j=await invoice(f),id=await insertRaw(f);
    const add=(invoiceId:string,n:number,currency='USD')=>env.DB.prepare('INSERT INTO payment_request_allocations(id,request_id,invoice_id,currency,amount,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?6)').bind(ulid(),id,invoiceId,currency,n,at,created).run();
    for(const [iid,n,currency] of [[other,1,'USD'],[egp,1,'EGP'],[i,101,'USD'],[i,0,'USD'],[i,1.5,'USD'],[i,1,'EUR']] as const)await expect(add(iid,n,currency)).rejects.toThrow();
    await add(i,50);await expect(add(i,1)).rejects.toThrow(/UNIQUE/);await expect(add(j,51)).rejects.toThrow(/allocation_conflict/);
    await expect(env.DB.prepare('UPDATE payment_request_allocations SET amount=1 WHERE request_id=?1').bind(id).run()).rejects.toThrow(/append_only/);
    await expect(env.DB.prepare('DELETE FROM payment_request_allocations WHERE request_id=?1').bind(id).run()).rejects.toThrow(/append_only/);
    await update(id,"status='rejected',decided_by=?2,decided_at=?3,reason_code=?4",decided,at,reason);
    await expect(add(j,1)).rejects.toThrow(/allocation_conflict/);
  });
  it('confirmed decision is immutable even through raw SQL',async()=>{
    const {body}=await fixture(),r=await createRequest(ctx(),body);await confirm(r.request_id);
    await expect(update(r.request_id,"status='pending',decided_by=NULL,decided_at=NULL,confirmed_payment_id=NULL")).rejects.toThrow(/append_only/);
    await expect(update(r.request_id,"decided_at=?2",'2026-01-16T12:00:00.000Z')).rejects.toThrow(/append_only/);
  });
});
