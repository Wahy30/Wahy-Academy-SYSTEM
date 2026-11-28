// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional fixtures; money logic reviewed by ChatGPT only, not an independent human review.
import { env } from 'cloudflare:test';
import { afterEach,beforeEach,expect,it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { createCard,frt,resetFamilies } from './support/families-harness';
import { call } from './support/harness';
import { paymentIdentity } from '../src/modules/billing/service';
import { normalize } from '../src/modules/billing/validation';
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
const post=(path:string,body:unknown,role:'admin'|'sales'='admin',db=env.DB)=>call(frt,'POST',path,{role,body,envOverride:{DB:db}});
const confirm=(id:string)=>post(requests+'/'+id+'/confirm',{});
const snapshot=async()=>Object.fromEntries(await Promise.all(['payments','payment_allocations','payment_requests','payment_request_allocations','invoices','audit_log','events','stage_history','families'].map(async t=>[t,(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY id').all()).results])));
async function fixture(){
  const f=(await createCard('+12125550180')).family.id;
  const invoice=async()=>{const i=ulid();await env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',1000,0,1000,'open',?3,?3)").bind(i,f,at).run();return i;};
  const i=await invoice(),j=await invoice();
  return {i,j,body:{family_id:f,amount:100,currency:'USD',paid_at:at,idempotency_key:key(1),txn_ref:key(9),allocations:[{invoice_id:i,amount:100}]}};
}
async function create(body:unknown){const r=await post(requests,body,'sales');expect(r.status).toBe(200);return (await r.json<{request_id:string}>()).request_id;}
async function denied(fn:()=>Promise<Response>){const before=await snapshot(),r=await fn();expect(r.status).toBe(409);expect(await r.json()).toMatchObject({error:{code:'conflict'}});expect(await snapshot()).toEqual(before);}
it('stale pending request cannot be confirmed after a separate full direct payment',async()=>{
  const {i,body}=await fixture(),id=await create(body);
  const paid=await post(direct,{...body,idempotency_key:key(2),txn_ref:key(8),amount:1000,allocations:[{invoice_id:i,amount:1000}]});expect(paid.status).toBe(200);
  await denied(()=>confirm(id));
  expect(await env.DB.prepare('SELECT status,confirmed_payment_id FROM payment_requests WHERE id=?1').bind(id).first()).toEqual({status:'pending',confirmed_payment_id:null});
  expect(await env.DB.prepare('SELECT COUNT(*) AS n,SUM(amount) AS amount FROM payment_allocations WHERE invoice_id=?1').bind(i).first()).toEqual({n:1,amount:1000});
});
it.each(['key','ref'] as const)('request first reserves %s across routes and request replays stay read-only',async which=>{
  const {body,j}=await fixture(),id=await create(body);
  const other={...body,idempotency_key:which==='key'?key(1):key(2),txn_ref:which==='ref'?key(9):key(8),allocations:[{invoice_id:j,amount:100}]};
  await denied(()=>post(direct,other));
  await denied(()=>post(direct,body));
  await denied(()=>post(requests,{...body,idempotency_key:key(3)},'sales'));
  const replay=await post(requests,body,'sales');expect(replay.status).toBe(200);expect(await replay.json()).toMatchObject({request_id:id,status:'pending'});
  expect((await confirm(id)).status).toBe(200);
  await denied(()=>post(direct,body));
  expect(await env.DB.prepare('SELECT COUNT(*) AS n,SUM(amount) AS amount FROM payments').first()).toEqual({n:1,amount:100});
});
it('direct first keeps exact direct replay and refuses either identity on requests',async()=>{
  const {body}=await fixture(),r=await post(direct,body);expect(r.status).toBe(200);const result=await r.json();
  await denied(()=>post(requests,body,'sales'));
  await denied(()=>post(requests,{...body,idempotency_key:key(2)},'sales'));
  const replay=await post(direct,body);expect(replay.status).toBe(200);expect(await replay.json()).toEqual(result);
});
it('rejected request retains both identities permanently',async()=>{
  const {body}=await fixture(),id=await create(body);
  expect((await post(requests+'/'+id+'/reject',{reason_code:'no_proof'})).status).toBe(200);
  await denied(()=>post(direct,body));await denied(()=>post(requests,{...body,idempotency_key:key(2)},'sales'));
});
it('direct batch loses when a request reserves the identity after its preflight',async()=>{
  const {body,j}=await fixture(),real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
  let fired=false,settled:Awaited<ReturnType<typeof snapshot>>|undefined;
  proxy.batch=async stmts=>{if(!fired){fired=true;await create({...body,allocations:[{invoice_id:j,amount:100}]});settled=await snapshot();}return real.batch(stmts);};
  const r=await post(direct,body,'admin',proxy);expect(fired).toBe(true);expect(r.status).toBe(409);expect(settled).toBeDefined();expect(await snapshot()).toEqual(settled);
});
it('legacy payment with the same reference refuses confirmation even with available balance',async()=>{
  const {body,i}=await fixture(),id=await create(body),identity=await paymentIdentity(normalize({...body,idempotency_key:key(2)}));
  // Historical collision fixture: insert only a payment fact with a different key, no allocation.
  await env.DB.prepare("INSERT INTO payments(id,family_id,kind,amount,currency,paid_at,idempotency_key_hash,request_hash,txn_ref_hash,created_at,updated_at,created_by) VALUES(?1,?2,'payment',?3,?4,?5,?6,?7,?8,?5,?5,'user:u_admin')").bind(ulid(),body.family_id,body.amount,body.currency,body.paid_at,identity.key,identity.fingerprint,identity.ref).run();
  await denied(()=>confirm(id));
  expect(await env.DB.prepare('SELECT status FROM invoices WHERE id=?1').bind(i).first()).toEqual({status:'open'});
});
