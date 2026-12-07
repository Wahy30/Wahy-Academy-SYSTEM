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

it('طلب توأم لنفس الشخص: مرفوض وقت الإنشاء، والرسالة بتقول اللي حصل وامتى وإيه اللي يعمله',async()=>{
  const v=await fixture();
  const first=await post(v);expect(first.status).toBe(200);
  const twin=await post({...v,idempotency_key:key(2),txn_ref:key(8)});
  expect(twin.status).toBe(409);
  const b=(await body(twin)).error!;
  expect(b.code).toBe('conflict');
  expect(b.reason).toBe('duplicate_record');
  // أسماء الحقول زي الشاشة + امتى اتعمل + إيه اللي يعمله
  expect(b.message).toContain('طلب دفع معلّق');
  expect(b.message).toContain('المبلغ');
  expect(b.message).toContain('3.00 USD');
  expect(b.message).toContain('تاريخ الدفع');
  expect(b.message).toContain('الفواتير');
  expect(b.message).toMatch(/اتعمل \d+ \S+ \d{4} الساعة \d+:\d\d [صم]/);
  expect(b.message).toContain('راجعه أو ارفضه');
  expect((await count())!.n).toBe(1);
});

it('نفس البيانات من شخص تاني: مسموح (مش توأم)',async()=>{
  const v=await fixture();
  expect((await post(v,'sales')).status).toBe(200);
  expect((await post({...v,idempotency_key:key(3),txn_ref:key(7)},'admin')).status).toBe(200);
  expect((await count())!.n).toBe(2);
});

it('نفس الشخص بمبلغ مختلف: مسموح (مش توأم)',async()=>{
  const v=await fixture();
  expect((await post(v)).status).toBe(200);
  expect((await post({...v,idempotency_key:key(4),txn_ref:key(6),amount:100,allocations:v.allocations.map(a=>({...a,amount:100}))})).status).toBe(200);
  expect((await count())!.n).toBe(2);
});
