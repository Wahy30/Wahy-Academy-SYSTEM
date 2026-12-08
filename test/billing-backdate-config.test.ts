// 3D2: request backdating with a fixed service clock and real D1/HTTP; fictional fixtures only.
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Equal receipts in this older scenario are intentional; acknowledge only the specified writes.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import type { ActorRef } from '../src/contracts/types';
import { ulid } from '../src/shared/ulid';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { createRequest, decide } from '../src/modules/billing/requests';
import { record, type Ctx } from '../src/modules/billing/service';
import { createCard, frt, resetFamilies } from './support/families-harness';
import { call } from './support/harness';
import { expectErrorBody } from './support/reason-body';

const at='2026-01-15T12:00:00.000Z',now=new Date(at),day=86400000,key='finance.backdate_days_sales',path='/api/billing/payment-requests';
const sales:Principal={kind:'user',userId:'u_sales',role:'sales'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'},owner:Principal={kind:'user',userId:'u_owner',role:'owner'},token:Principal={kind:'service',tokenId:'t_test',scopes:['billing.recordPayment']};
function ctx(p:Principal=sales,clock=now):Ctx{
  const actor:ActorRef=p.kind==='user'?'user:'+p.userId as ActorRef:'service:'+p.tokenId as ActorRef;
  return {db:env.DB,now:clock,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db:env.DB,module:def,actor,now:()=>clock})};
}
const run=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args).run();
const rows=async(t:string)=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY '+(t==='event_handlers_done'?'event_id,handler':'id')).all()).results;
const snapshot=()=>Promise.all(['payment_requests','payment_request_allocations','payments','payment_allocations','invoices','invoice_lines','families','stage_history','settings','events','event_handlers_done','audit_log'].map(rows));
async function cleanup(){
  const names=['billing_request_allocation_no_delete','billing_request_no_delete'];
  const trgs=await Promise.all(names.map(name=>env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(name).first<{sql:string}>()));
  if(trgs.some(t=>!t?.sql))throw new Error('missing request delete guard');
  await env.DB.batch([...names.map(name=>env.DB.prepare('DROP TRIGGER '+name)),...['payment_request_allocations','payment_requests','payment_allocations','invoice_lines','payments','invoices'].map(t=>env.DB.prepare('DELETE FROM '+t)),...trgs.map(t=>env.DB.prepare(t!.sql)),env.DB.prepare('DELETE FROM settings WHERE key=?1').bind(key)]);
}
beforeEach(async()=>{await cleanup();await resetFamilies();});afterEach(cleanup);
async function setting(raw:string|null,deleted=false){
  await run('DELETE FROM settings WHERE key=?1',key);
  if(raw!==null)await run('INSERT INTO settings(id,key,value_json,created_at,updated_at,deleted_at) VALUES(?1,?2,?3,?4,?4,?5)',ulid(),key,raw,at,deleted?at:null);
}
async function fixture(){
  const f=(await createCard('+12125550180')).family.id,i=ulid();
  await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',1000,0,1000,'open',?3,?3)",i,f,at);return {f,i};
}
const paid=(days:number,extraMs=0,clock=now)=>new Date(clock.getTime()-days*day-extraMs).toISOString();
const body=(f:string,i:string,n:number,paid_at:string,amt=10)=>({family_id:f,amount:amt,currency:'USD',paid_at,idempotency_key:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),allocations:[{invoice_id:i,amount:amt}]});
const message=(days:number)=>'تاريخ الدفع أقدم من المسموح ('+days+' يوم). لو الدفعة قديمة فعلًا، المالك أو المحاسب هو اللي يسجلها.';
async function unchanged(fn:()=>Promise<unknown>,code:string,msg:string){
  const before=await snapshot();await expect(fn()).rejects.toMatchObject({code,message:msg});expect(await snapshot()).toEqual(before);
}
async function rejectOld(p:Principal,input:unknown,days:number){const c=ctx(p);await unchanged(()=>createRequest(c,input),'validation',message(days));expect(c.tx.pending).toBe(0);}
describe('3D2 backdating policy',()=>{
  it.each([
    {raw:null,days:7},{raw:'3',days:3},{raw:'0',days:0},{raw:'30',days:30},{raw:'"3"',days:7},{raw:'true',days:7},{raw:'-1',days:7},{raw:'31',days:7},{raw:'2.5',days:7},{raw:'null',days:7},{raw:'[]',days:7},{raw:'{',days:7},{raw:'2',days:7,deleted:true},
  ] as {raw:string|null;days:number;deleted?:boolean}[])('sales and scoped token at exact boundary and one second over: $raw -> $days days',async({raw,days,deleted})=>{
    await setting(raw,deleted);const {f,i}=await fixture();
    for(const [p,n] of [[sales,1],[token,3]] as const){
      await rejectOld(p,body(f,i,n,paid(days,1000)),days);
      await rejectOld(p,body(f,i,n,paid(days,1)),days);
      const r=await createRequest(ctx(p),body(f,i,n+1,paid(days)));
      expect(r).toEqual({request_id:expect.any(String),status:'pending',confirmed_payment_id:null});
      expect(await env.DB.prepare('SELECT paid_at,created_by,status FROM payment_requests WHERE id=?1').bind(r.request_id).first()).toEqual({paid_at:paid(days),created_by:p.kind==='user'?'user:'+p.userId:'service:'+p.tokenId,status:'pending'});
    }
    expect(await rows('payments')).toEqual([]);expect(await rows('payment_request_allocations')).toHaveLength(2);
  });
  it('a simulated admin settings update takes effect on the next request; no cached policy',async()=>{
    // The audited admin write/permission test belongs to the future core Config Management API.
    // Here only the committed settings row is simulated, not an authorization grant.
    await setting('3');const {f,i}=await fixture();
    expect((await createRequest(ctx(),body(f,i,1,paid(3)))).status).toBe('pending');
    await rejectOld(sales,body(f,i,2,paid(4)),3);
    await run("UPDATE settings SET value_json='4',updated_at=?2 WHERE key=?1",key,new Date(now.getTime()+1000).toISOString());
    expect((await createRequest(ctx(),body(f,i,2,paid(4),11))).status).toBe('pending');
    await run("UPDATE settings SET value_json='0' WHERE key=?1",key);
    await rejectOld(sales,body(f,i,3,paid(1)),0);
    expect((await createRequest(ctx(),body(f,i,3,paid(0),12))).status).toBe('pending');
  });
  it('human owner/admin have no past cutoff, including direct payments; future skew still applies',async()=>{
    await setting('0');const {f,i}=await fixture(),old='2000-01-01T00:00:00.000Z';
    for(const [p,n] of [[owner,1],[admin,3]] as const){
      const r=await createRequest(ctx(p),body(f,i,n,old));expect(r.status).toBe('pending');
      const confirmBy=p===owner?admin:owner;
      expect((await decide(ctx(confirmBy),r.request_id,{decision:'confirm',duplicate_ack:true})).status).toBe('confirmed');
      expect((await record(ctx(p),{...body(f,i,n+1,old),duplicate_ack:true})).allocations).toHaveLength(1);
      await unchanged(()=>createRequest(ctx(p),body(f,i,n+10,new Date(now.getTime()+300001).toISOString())),'validation','paid_at must not be more than 5 minutes in the future');
    }
    expect(await rows('payments')).toHaveLength(4);
  });
  it.each(['owner','admin'] as const)('service kind cannot borrow %s exemption through synthetic role fields',async role=>{
    await setting('0');const {f,i}=await fixture();
    // Deliberately malformed test-only principal isolates the kind predicate, without changing authentication.
    const synthetic={kind:'service' as const,tokenId:'t_synthetic',scopes:['billing.recordPayment'] as const,role,userId:'u_'+role};
    const p={...synthetic,scopes:[...synthetic.scopes]};
    await rejectOld(p,body(f,i,1,paid(0,1000)),0);
  });
  it('old exact request replays survive tighter policy, a later clock and terminal decisions; changed inputs do not',async()=>{
    await setting('7');const {f,i}=await fixture(),input=body(f,i,1,paid(7)),r=await createRequest(ctx(),input),later=new Date(now.getTime()+day);
    await setting('0');const before=await snapshot();
    expect(await createRequest(ctx(sales,later),input)).toEqual(r);expect(await snapshot()).toEqual(before);
    await unchanged(()=>createRequest(ctx(sales,later),{...input,idempotency_key:body(f,i,2,input.paid_at).idempotency_key}),'validation',message(0));
    // 7 ديسمبر 2026: رسالة المفتاح بقت عربي مفصّل بسبب منظم idempotency_key_reused بدل النص الإنجليزي.
    await expect(createRequest(ctx(sales,later),{...input,paid_at:paid(6)})).rejects.toMatchObject({code:'conflict',reasonCode:'idempotency_key_reused'});
    await expect(createRequest(ctx(token,later),input)).rejects.toMatchObject({code:'conflict',reasonCode:'idempotency_key_reused'});
    const confirmed=await decide(ctx(admin,later),r.request_id,{decision:'confirm'}),settled=await snapshot();
    expect(confirmed.status).toBe('confirmed');expect(await createRequest(ctx(sales,later),input)).toEqual((({ledger_warning:_w,...c})=>c)(confirmed));expect(await snapshot()).toEqual(settled);
  });
  it('HTTP uses current clock, enforces sales and service token limit, and exempts human administration',async()=>{
    await setting('2');const {f,i}=await fixture(),clock=new Date(),before=await snapshot();
    for(const [opts,n] of [[{role:'sales' as const},1],[{token:'billing.recordPayment',origin:null},3]] as const){
      const r=await call(frt,'POST',path,{...opts,body:body(f,i,n,paid(3,0,clock))});
      expect(r.status).toBe(400);expectErrorBody(await r.json(),'validation',message(2),'field_invalid_format');expect(await snapshot()).toEqual(before);
    }
    for(const [opts,n,days] of [[{role:'sales' as const},1,1],[{token:'billing.recordPayment',origin:null},3,1],[{role:'owner' as const},5,365],[{role:'admin' as const},7,365]] as const){
      const r=await call(frt,'POST',path,{...opts,body:body(f,i,n,paid(days,0,clock))});expect(r.status).toBe(200);expect(await r.json()).toEqual({request_id:expect.any(String),status:'pending'});
    }
    expect(await rows('payment_requests')).toHaveLength(4);expect(await rows('payments')).toEqual([]);
  });
});
