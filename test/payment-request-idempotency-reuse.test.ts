import { env } from 'cloudflare:test';
import { afterEach,beforeEach,expect,it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';
import { call } from './support/harness';
import { frt } from './support/families-harness';

// عيب 7 ديسمبر 2026 (قياس Gemini على البيلد الحقيقي): نفس مفتاح التكرار مرتين من نفس الشخص كان بيرجع
// 409 record_changed بنص «حد تاني عدّل السجل ده في نفس الوقت» — اتهام لحد ماعملش حاجة.
// العقود الجديدة: نفس المفتاح + نفس البيانات = إعادة إرسال (نفس الطلب، مفيش 409).
// نفس المفتاح + بيانات مختلفة = 409 بسبب idempotency_key_reused ونص بيقول الحقيقة.
// نفس المفتاح + شخص تاني = 409 بسبب idempotency_key_reused ونص بيقول إن المفتاح بتاع شخص تاني.
const at=new Date(Date.now()-86400000).toISOString(),key=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const post=(body:unknown,role:'admin'|'sales'='sales')=>call(frt,'POST','/api/billing/payment-requests',{role,body});
async function clearRequests(){
  const names=['billing_request_allocation_no_delete','billing_request_no_delete'];
  const trgs=await Promise.all(names.map(n=>env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{sql:string}>()));
  await env.DB.batch([...names.map(n=>env.DB.prepare('DROP TRIGGER '+n)),env.DB.prepare('DELETE FROM payment_request_allocations'),env.DB.prepare('DELETE FROM payment_requests'),...trgs.map(t=>env.DB.prepare(t!.sql))]);
}
beforeEach(async()=>{await clearRequests();await env.DB.batch(['payment_allocations','invoice_lines','payments','invoices'].map(t=>env.DB.prepare('DELETE FROM '+t)));await resetFamilies();});
afterEach(clearRequests);
async function fixture(){
  const f=(await createCard('+12125550180')).family.id,i=ulid();
  await env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',1000,0,1000,'open',?3,?3)").bind(i,f,at).run();
  return {family_id:f,amount:300,currency:'USD',paid_at:at,idempotency_key:key(1),txn_ref:key(9),allocations:[{invoice_id:i,amount:300}]};
}
const count=()=>env.DB.prepare('SELECT COUNT(*) AS n FROM payment_requests').first<{n:number}>();
const body=async(r:Response)=>await r.json() as {error?:{code:string;reason?:string;message:string};request_id?:string};

it('نفس المفتاح ونفس البيانات = إعادة إرسال، مش تعارض',async()=>{
  const v=await fixture();
  const first=await post(v);expect(first.status).toBe(200);const id=(await body(first)).request_id;
  const again=await post(v);expect(again.status).toBe(200);
  expect((await body(again)).request_id).toBe(id);
  expect((await count())!.n).toBe(1);
});

it('نفس المفتاح من نفس الشخص ببيانات مختلفة = idempotency_key_reused، ومش «حد تاني»',async()=>{
  const v=await fixture();
  expect((await post(v)).status).toBe(200);
  const r=await post({...v,amount:200,allocations:v.allocations.map(a=>({...a,amount:200}))});
  expect(r.status).toBe(409);
  const b=(await body(r)).error!;
  expect(b.reason).toBe('idempotency_key_reused');
  expect(b.message).toContain('بيانات مختلفة');
  // لازم يقول الفرق في إيه وبكام — مش «البيانات مختلفة» وبس.
  expect(b.message).toContain('المبلغ');
  expect(b.message).toContain('3.00 USD');
  expect(b.message).toContain('2.00 USD');
  expect(b.message).not.toContain('حد تاني');
  expect((await count())!.n).toBe(1);
});

it('نفس المفتاح من شخص تاني = idempotency_key_reused بنص بيقول إن المفتاح بتاع شخص تاني',async()=>{
  const v=await fixture();
  expect((await post(v,'sales')).status).toBe(200);
  const r=await post(v,'admin');
  expect(r.status).toBe(409);
  const b=(await body(r)).error!;
  expect(b.reason).toBe('idempotency_key_reused');
  expect(b.message).toContain('شخص آخر');
  expect((await count())!.n).toBe(1);
});

it('count=1 بيرجع إجمالي الطلبات بنفس الفلتر، وأي قيمة تانية بترجع 400',async()=>{
  const v=await fixture();
  expect((await post(v)).status).toBe(200);
  const all=await call(frt,'GET','/api/billing/payment-requests?count=1',{role:'admin'});
  expect(all.status).toBe(200);
  expect((await all.json() as {total?:number}).total).toBe(1);
  const filtered=await call(frt,'GET','/api/billing/payment-requests?count=1&status=rejected',{role:'admin'});
  expect((await filtered.json() as {total?:number}).total).toBe(0);
  expect((await call(frt,'GET','/api/billing/payment-requests?count=2',{role:'admin'})).status).toBe(400);
});
