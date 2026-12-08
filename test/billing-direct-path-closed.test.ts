// E4: owner-approved direct payment restriction; reviewed by ChatGPT only. Fictional fixtures.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { record, type Ctx } from '../src/modules/billing/service';
import { createCard, frt, resetFamilies } from './support/families-harness';
import { call } from './support/harness';
import { REASON_TEXT } from '../src/shared/reason-text';

const direct='/api/billing/payments',requests='/api/billing/payment-requests',at=new Date(Date.now()-2*86400000).toISOString(),message='direct payment requires administration';
const key=(n=1)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
async function cleanup(){
  const names=['billing_request_allocation_no_delete','billing_request_no_delete'];
  const trgs=await Promise.all(names.map(n=>env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{sql:string}>()));
  await env.DB.batch([...names.map(n=>env.DB.prepare('DROP TRIGGER '+n)),env.DB.prepare('DELETE FROM payment_request_allocations'),env.DB.prepare('DELETE FROM payment_requests'),...trgs.map(t=>env.DB.prepare(t!.sql))]);
}
beforeEach(async()=>{await cleanup();await env.DB.batch(['payment_allocations','invoice_lines','payments','invoices'].map(t=>env.DB.prepare('DELETE FROM '+t)));await resetFamilies();});
afterEach(cleanup);
async function fixture(){
  const f=(await createCard('+12125550180')).family.id,i=ulid();
  await env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',1000,0,1000,'open',?3,?3)").bind(i,f,at).run();
  return {f,i,body:{family_id:f,amount:100,currency:'USD',paid_at:at,idempotency_key:key(),txn_ref:key(9),allocations:[{invoice_id:i,amount:100}]}};
}
const rows=async(t:string)=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY '+(t==='event_handlers_done'?'event_id, handler':'id')).all()).results;
const financial=async()=>({payments:await rows('payments'),allocations:await rows('payment_allocations'),invoices:await rows('invoices'),lines:await rows('invoice_lines'),events:await rows('events'),markers:await rows('event_handlers_done'),families:await rows('families'),history:await rows('stage_history')});
const snapshot=async()=>({financial:await financial(),requests:await rows('payment_requests'),requested:await rows('payment_request_allocations'),audit:await rows('audit_log')});
async function denied(run:()=>Promise<Response>,expected=message,status=403,code='forbidden'){
  const before=await snapshot(),r=await run();expect(r.status).toBe(status);// عقد رسائل الخطأ: رفض الدور بيحمل سبب not_permitted؛ رفض توكن الخدمة مالوش سبب (مسار تاني)
  const body=await r.json() as {error:{code:string;message:string;reason?:string;details?:Record<string,string>}};
  expect(body.error.code).toBe(code);
  if(expected.startsWith('token ')){
    // مسار توكن الخدمة: مفيش سبب منظم، فالنص الإنجليزي بيتسجل في details.detail والرسالة المعروضة عربي.
    expect(body.error.reason).toBeUndefined();
    expect(body.error.details).toEqual({detail:expected});
    expect(body.error.message).toMatch(/[\u0600-\u06FF]/);
  }else{
    expect(body.error.reason).toBe('not_permitted');
    expect(body.error.message).toBe(REASON_TEXT.not_permitted);
  }
  expect(await snapshot()).toEqual(before);
}
describe('E4 direct payment is human administration only',()=>{
  it('sales cannot record a valid direct payment or probe validation, but can create and read its pending request',async()=>{
    const {f,i,body}=await fixture();
    await denied(()=>call(frt,'POST',direct,{role:'sales',body}));
    await denied(()=>call(frt,'POST',direct,{role:'sales',body:{}}));
    const before=await financial(),r=await call(frt,'POST',requests,{role:'sales',body});
    expect(r.status).toBe(200);const v=await r.json<{request_id:string;status:string}>();expect(v).toEqual({request_id:expect.any(String),status:'pending'});
    expect(await financial()).toEqual(before);
    expect(await rows('payment_requests')).toMatchObject([{id:v.request_id,family_id:f,status:'pending',created_by:'user:u_sales',confirmed_payment_id:null}]);
    expect(await rows('payment_request_allocations')).toMatchObject([{request_id:v.request_id,invoice_id:i,amount:100}]);
    await denied(()=>call(frt,'POST',direct,{role:'sales',body}));
    const mine=await call(frt,'GET',requests+'/mine',{role:'sales'});expect(mine.status).toBe(200);
    expect(await mine.json()).toMatchObject({rows:[{id:v.request_id,status:'pending'}],next_cursor:null});
    const confirm=await call(frt,'POST',requests+'/'+v.request_id+'/confirm',{role:'admin',body:{}});expect(confirm.status).toBe(200);
    expect(await confirm.json()).toMatchObject({status:'confirmed',ledger_warning:expect.any(String)}); // audit #7: approval shows the no-journal warning at once
    expect(await rows('payments')).toMatchObject([{family_id:f,amount:100,created_by:'user:u_admin'}]);
    expect(await rows('payment_allocations')).toMatchObject([{invoice_id:i,amount:100}]);
    await denied(()=>call(frt,'POST',direct,{role:'sales',body}));
  });
  it.each(['owner','admin'] as const)('%s can still record directly and replay; sales cannot retrieve the same payment by key',async role=>{
    const {f,i,body}=await fixture(),r=await call(frt,'POST',direct,{role,body});expect(r.status).toBe(200);
    const result=await r.json<{payment_id:string}>();expect(result).toEqual({payment_id:expect.any(String),reference:expect.stringMatching(/^PAY\/\d{4}\/\d{5}$/),amount:100,currency:'USD',allocations:[{invoice_id:i,amount:100,status:'partial'}],ledger_warning:expect.any(String)});
    expect(await rows('payments')).toMatchObject([{id:result.payment_id,family_id:f,amount:100,created_by:'user:u_'+role}]);
    expect(await rows('payment_allocations')).toMatchObject([{payment_id:result.payment_id,invoice_id:i,amount:100}]);
    expect((await rows('events')).filter(e=>e.name==='payment.recorded')).toHaveLength(1);
    await denied(()=>call(frt,'POST',direct,{role:'sales',body}));
    const before=await financial(),replay=await call(frt,'POST',direct,{role,body});expect(replay.status).toBe(200);expect(await replay.json()).toEqual(result);expect(await financial()).toEqual(before);
  });
  it('service tokens cannot record or replay direct payments even with both billing grants',async()=>{
    const {body}=await fixture();
    for(const token of ['billing.recordPayment','billing.read,billing.recordPayment'])await denied(()=>call(frt,'POST',direct,{token,origin:null,body}));
    await denied(()=>call(frt,'POST',direct,{token:'billing.read',origin:null,body}),'token lacks "billing.recordPayment"');
    expect((await call(frt,'POST',direct,{role:'owner',body})).status).toBe(200);
    for(const token of ['billing.recordPayment','billing.read,billing.recordPayment'])await denied(()=>call(frt,'POST',direct,{token,origin:null,body}));
  });
  it.each(['marketing','coordinator','teacher'] as const)('%s remains denied by RBAC',async role=>{
    const {body}=await fixture();await denied(()=>call(frt,'POST',direct,{role,body}),'role "'+role+'" lacks "billing.recordPayment"');
  });
  it('record service itself rejects sales even without HTTP middleware',async()=>{
    const {body}=await fixture(),before=await snapshot(),auth=authorize({kind:'user',userId:'u_sales',role:'sales'},'billing.recordPayment')!,now=new Date(at);
    const ctx:Ctx={db:env.DB,auth,now,tx:new TxImpl({db:env.DB,module:def,actor:'user:u_sales',now:()=>now})};
    await expect(record(ctx,body)).rejects.toMatchObject({code:'forbidden',message});expect(await snapshot()).toEqual(before);
  });
});
