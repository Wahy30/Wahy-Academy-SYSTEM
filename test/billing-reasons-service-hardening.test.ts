import { expectErrorBody } from './support/reason-body';
// 3B mutation regressions: direct domain calls and HTTP over actual D1, fictional fixtures only.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ApiError, API_ERROR_STATUS, type ApiErrorCode, type Principal } from '../src/contracts/api';
import { ulid } from '../src/shared/ulid';
import { TxImpl } from '../src/worker/tx';
import { authorize } from '../src/worker/rbac';
import { def } from '../src/modules/billing/module';
import { decide } from '../src/modules/billing/requests';
import type { Ctx } from '../src/modules/billing/service';
import { createCard, frt, resetFamilies } from './support/families-harness';
import { call } from './support/harness';

const path='/api/billing/payment-requests',at=new Date(Date.now()-2*86400000).toISOString(),now=new Date(at);
const admin:Principal={kind:'user',userId:'u_admin',role:'admin'};
const invalidReason='invalid payment request reason',unknownReason='payment request rejection reason unavailable or requires a note';
function ctx():Ctx{return {db:env.DB,now,auth:authorize(admin,'billing.recordPayment')!,tx:new TxImpl({db:env.DB,module:def,actor:'user:u_admin',now:()=>now})};}
async function cleanup(){
  const names=['billing_request_allocation_no_delete','billing_request_no_delete'];
  const trgs=await Promise.all(names.map(name=>env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(name).first<{sql:string}>()));
  if(trgs.some(t=>!t?.sql))throw new Error('missing request delete guard');
  await env.DB.batch([...names.map(name=>env.DB.prepare('DROP TRIGGER '+name)),...['payment_request_allocations','payment_requests','payment_allocations','invoice_lines','payments','invoices'].map(table=>env.DB.prepare('DELETE FROM '+table)),...trgs.map(t=>env.DB.prepare(t!.sql))]);
}
beforeEach(async()=>{await cleanup();await resetFamilies();});
afterEach(cleanup);
const rows=async(t:string)=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY '+(t==='event_handlers_done'?'event_id,handler':'id')).all()).results;
async function snapshot(){
  const tables=['payment_requests','payment_request_allocations','payments','payment_allocations','invoices','invoice_lines','events','event_handlers_done','stage_history','families','audit_log','payment_rejection_reasons'];
  return Object.fromEntries(await Promise.all(tables.map(async t=>[t,await rows(t)] as const)));
}
async function fixture(){
  const f=(await createCard('+12125550180')).family.id,i=ulid();
  await env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',1000,0,1000,'open',?3,?3)").bind(i,f,at).run();
  const r=await call(frt,'POST',path,{role:'sales',body:{family_id:f,amount:100,currency:'USD',paid_at:at,idempotency_key:'00000000-0000-4000-8000-000000000001',allocations:[{invoice_id:i,amount:100}]}});
  expect(r.status).toBe(200);const v=await r.json<{request_id:string;status:string}>();expect(v).toEqual({request_id:expect.any(String),status:'pending'});
  return v.request_id;
}
async function assertPending(id:string,before:Awaited<ReturnType<typeof snapshot>>){
  expect(await snapshot()).toEqual(before);
  expect(await env.DB.prepare('SELECT status,reason_code,reason_note,confirmed_payment_id,decided_by,decided_at FROM payment_requests WHERE id=?1').bind(id).first()).toEqual({status:'pending',reason_code:null,reason_note:null,confirmed_payment_id:null,decided_by:null,decided_at:null});
  expect(await rows('payments')).toEqual([]);expect(await rows('payment_allocations')).toEqual([]);
}
async function domainError(id:string,input:unknown,code:ApiErrorCode,status:number,message:string){
  const before=await snapshot(),error=await decide(ctx(),id,input).then(()=>null,(e:unknown)=>e);
  expect(error).toBeInstanceOf(ApiError);expect(error).toMatchObject({code,message});
  expect(API_ERROR_STATUS[(error as ApiError).code]).toBe(status);await assertPending(id,before);
}
describe('3B rejection guard mutation survivors',()=>{
  // ٨ ديسمبر ٢٠٢٦ (3616db0c، بند ٥): الكتالوج مش بيتحدد بالطول — أي مفتاح مش نشط = 400 field_required
  it.each([[64,400,'validation',unknownReason],[65,400,'validation',invalidReason]] as const)('service and HTTP agree at the %i-character code boundary',async(length,status,code,message)=>{
    const id=await fixture(),reason_code='a'.repeat(length);
    expect(reason_code).toHaveLength(length);expect(reason_code).toMatch(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/);
    expect(await env.DB.prepare('SELECT code FROM payment_rejection_reasons WHERE code=?1').bind(reason_code).first()).toBeNull();
    await domainError(id,{decision:'reject',reason_code},code,status,message);
    const before=await snapshot(),r=await call(frt,'POST',path+'/'+id+'/reject',{role:'admin',body:{reason_code}});
    expect(r.status).toBe(status);expectErrorBody(await r.json(),code,message);await assertPending(id,before);
  });
  it('direct confirm rejects reason_note independently of reason_code, and rejects reason_code with or without note',async()=>{
    const id=await fixture();
    // The note-only case kills removal of reason_note!==undefined; both fields alone must be guarded.
    for(const fields of [{reason_note:'Fake explanation'},{reason_note:''},{reason_note:null},{reason_code:'no_proof'},{reason_code:'other',reason_note:'Fake explanation'}]){
      await domainError(id,{decision:'confirm',...fields},'validation',400,invalidReason);
    }
    // Positive control: the very same pending request is otherwise confirmable.
    const confirmed=await decide(ctx(),id,{decision:'confirm'});
    expect(confirmed).toMatchObject({request_id:id,status:'confirmed',confirmed_payment_id:expect.any(String)});
    expect(await rows('payments')).toMatchObject([{id:confirmed.confirmed_payment_id,amount:100,currency:'USD'}]);
    expect(await rows('payment_allocations')).toMatchObject([{payment_id:confirmed.confirmed_payment_id,amount:100}]);
  });
});
