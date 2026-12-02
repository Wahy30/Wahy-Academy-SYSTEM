// Review-3 mutation resistance, fictional D1 fixtures only. No production schema/trigger changes.
// Money logic reviewed by ChatGPT only, not an independent human review.
// Existing coverage (fcc8da6):
// 0037:125 status IN ('open','partial') and i.deleted_at: R3-07 (raw paid/void/deleted headers).
// 0037:128 payment <= remainder: R3-05; 0038:276 invoice <= remainder: R3-01.
// 0038:280 equality -> paid, otherwise partial: R3-06. Confirmed-note and credit-application
// subtraction: billing-credit-notes.test.ts:72-81,145-158 (positive service payment controls).
// 0038:280 sealed reversal exclusion: R3-09 checks retained evidence and effective settlement,
// but does not insert a new allocation against the reversed invoice. M08 exercises the INSERT.
// Missing direct isolated controls: 0037:125 p.deleted_at and NEW.deleted_at; 0037:128 and
// 0038:276,280 a.deleted_at inside the respective sums. M01-M07 add direct boundary controls.
// AUD-011b B1 already requires SQL keyset syntax, bound last keys and full ordered coverage,
// but equal timestamps and pending-only filtering can mask a non-strict boundary semantically.
// M09 executes the actual captured SELECT against untouched pending rows before any scrub write,
// with equal timestamps, later timestamps with smaller IDs, and unrelated scope decoys.
// No production mutations are installed; the assertions must fail if the corresponding predicate
// is mutated in a disposable test environment. Historical soft-delete fixtures are unposted,
// not authorized correction operations; A06 immutability remains a known owner-dependent gap.
import { beforeAll,it } from 'vitest';
import { env,expect,resetFamilies,stmt,run,ulid,jan,active,invoice as managedInvoice,ctx,admin,owner,receipt } from './support/accounting-review-2';
import { createCard } from './support/families-harness';
import { record } from '../src/modules/billing/service';
import { reversePayment } from '../src/modules/billing/payment-reversals';
import { redactAudit } from '../src/worker/audit-redaction';
const at=jan.toISOString(),timeout=120000;
type Status='open'|'partial'|'paid'|'void';
type Snapshot='partial'|'paid';
beforeAll(async()=>{await resetFamilies();},timeout);
const family=async(n:number)=>(await createCard('+1202555'+String(n).padStart(4,'0'))).family.id;
const hash=()=>crypto.randomUUID().replace(/-/g,'').repeat(2);
async function invoice(f:string,status:Status='open',deleted=false,start='2026-01-01',end='2026-02-01'){
  const id=ulid();await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at,created_by,deleted_at) VALUES(?1,?2,?3,?4,?3,'USD',1000,0,1000,?5,?6,?6,'user:u_admin',?7)",id,f,start,end,status,at,deleted?at:null);return id;
}
async function payment(f:string,amount:number,deleted=false){
  const id=ulid();await run("INSERT INTO payments(id,family_id,kind,amount,currency,paid_at,idempotency_key_hash,request_hash,created_at,updated_at,created_by,deleted_at) VALUES(?1,?2,'payment',?3,'USD',?4,?5,?6,?4,?4,'user:u_admin',?7)",id,f,amount,at,hash(),hash(),deleted?at:null);return id;
}
const allocation=(id:string,p:string,i:string,n:number,status:Snapshot,deleted=false)=>stmt("INSERT INTO payment_allocations(id,payment_id,invoice_id,currency,amount,invoice_status_after,created_at,updated_at,created_by,deleted_at) VALUES(?1,?2,?3,'USD',?4,?5,?6,?6,'user:u_admin',?7)",id,p,i,n,status,at,deleted?at:null);
const setStatus=(i:string,status:Status)=>stmt('UPDATE invoices SET status=?2 WHERE id=?1',i,status);
async function accept(p:string,i:string,n:number,status:Snapshot){
  const id=ulid();await env.DB.batch([allocation(id,p,i,n,status),setStatus(i,status)]);
  expect(await stmt('SELECT payment_id,invoice_id,amount,invoice_status_after,deleted_at FROM payment_allocations WHERE id=?1',id).first()).toEqual({payment_id:p,invoice_id:i,amount:n,invoice_status_after:status,deleted_at:null});return id;
}
async function reject(p:string,i:string,n:number,status:Snapshot,deleted=false){
  const id=ulid(),facts=()=>Promise.all([stmt('SELECT * FROM payments WHERE id=?1',p).first(),stmt('SELECT * FROM invoices WHERE id=?1',i).first(),stmt('SELECT * FROM payment_allocations WHERE payment_id=?1 OR invoice_id=?2 ORDER BY id',p,i).all().then(x=>x.results)]);
  const before=await facts();await expect(allocation(id,p,i,n,status,deleted).run()).rejects.toThrow(/billing_allocation_conflict/);expect(await facts()).toEqual(before);
}
const liveSum=(column:'payment_id'|'invoice_id',id:string)=>stmt('SELECT COALESCE(SUM(amount),0) AS n FROM payment_allocations WHERE '+column+'=?1 AND deleted_at IS NULL',id).first<{n:number}>();
async function historicalDeletedAllocation(p:string,i:string){
  const id=await accept(p,i,400,'partial');
  // Deliberate historical fixture; only unposted/unreceipted rows, never disable any guard.
  await env.DB.batch([stmt('UPDATE payment_allocations SET deleted_at=?2 WHERE id=?1',id,at),setStatus(i,'open')]);
  expect(await stmt('SELECT amount,deleted_at,invoice_status_after FROM payment_allocations WHERE id=?1',id).first()).toEqual({amount:400,deleted_at:at,invoice_status_after:'partial'});
  return id;
}

// M01: both <= boundaries must accept equality. Wrong snapshot must fail even though
// payment and invoice remainders permit it. Keep these cases separate from UPDATE guards.
it('M01 0038 invoice status and <= invoice/payment remainder boundaries',async()=>{
  const f=await family(184),i=await invoice(f),p=await payment(f,400),q=await payment(f,600),over=await payment(f,601);
  await accept(p,i,400,'partial');
  await reject(q,i,599,'paid');await reject(q,i,600,'partial');
  await reject(over,i,601,'partial');
  await accept(q,i,600,'paid');expect(await liveSum('invoice_id',i)).toEqual({n:1000});
},timeout);

// M02: status IN must reject each extra schema-valid status independently, with ample
// available debt/cash. The raw paid header is deliberately inconsistent historical data.
for(const [status,phone] of [['paid',185],['void',186]] as const)it('M02 guard rejects extra invoice status '+status,async()=>{
  const f=await family(phone),i=await invoice(f,status),p=await payment(f,1000),good=await invoice(f,'open',false,'2026-02-01','2026-03-01');
  expect(await stmt('SELECT status,total,deleted_at FROM invoices WHERE id=?1',i).first()).toEqual({status,total:1000,deleted_at:null});
  await reject(p,i,100,'partial');await accept(p,good,100,'partial');
},timeout);

// M03: each of the three deleted_at predicates in 0037:125 independently rejects an
// otherwise valid candidate. Positive control differs only in the tested live dimension.
for(const [dimension,phone] of [['payment',187],['invoice',188],['new allocation',189]] as const)it('M03 allocation guard independently rejects deleted '+dimension,async()=>{
  const f=await family(phone),p=await payment(f,1000,dimension==='payment'),i=await invoice(f,'open',dimension==='invoice');
  expect(await stmt('SELECT amount,deleted_at FROM payments WHERE id=?1',p).first()).toEqual({amount:1000,deleted_at:dimension==='payment'?at:null});
  expect(await stmt('SELECT total,status,deleted_at FROM invoices WHERE id=?1',i).first()).toEqual({total:1000,status:'open',deleted_at:dimension==='invoice'?at:null});
  await reject(p,i,100,'partial',dimension==='new allocation');
  const goodP=dimension==='payment'?await payment(f,1000):p,goodI=dimension==='invoice'?await invoice(f,'open',false,'2026-02-01','2026-03-01'):i;
  await accept(goodP,goodI,100,'partial');
},timeout);

// M04: removing a.deleted_at from payment SUM would reduce available cash to 600.
// New invoice has 1000 available; 601 partial is legal only if deleted history is excluded.
it('M04 0037 payment limit ignores deleted allocations independently',async()=>{
  const f=await family(190),i=await invoice(f),j=await invoice(f,'open',false,'2026-02-01','2026-03-01'),p=await payment(f,1000);
  const old=await historicalDeletedAllocation(p,i);
  expect(await liveSum('payment_id',p)).toEqual({n:0});await accept(p,j,601,'partial');
  expect(await liveSum('payment_id',p)).toEqual({n:601});
  expect(await stmt('SELECT deleted_at FROM payment_allocations WHERE id=?1',old).first()).toEqual({deleted_at:at});
},timeout);

// M05: removing a.deleted_at from invoice limit SUM would leave only 600 debt.
// Different payment, 601 partial is the correct status under both invoice-status variants.
it('M05 0038 invoice limit ignores deleted allocations independently',async()=>{
  const f=await family(191),i=await invoice(f),p=await payment(f,400),q=await payment(f,601);
  await historicalDeletedAllocation(p,i);expect(await liveSum('invoice_id',i)).toEqual({n:0});
  await accept(q,i,601,'partial');expect(await liveSum('invoice_id',i)).toEqual({n:601});
},timeout);

// M06: same deleted history but 600 fits both versions of the invoice-limit predicate.
// Correct status is partial, not paid. Removing a.deleted_at from invoice-status SUM
// would incorrectly accept the negative paid candidate and reject the positive partial.
it('M06 0038 invoice status excludes deleted history, with both limits satisfied',async()=>{
  const f=await family(192),i=await invoice(f),p=await payment(f,400),q=await payment(f,600);
  await historicalDeletedAllocation(p,i);expect(await liveSum('invoice_id',i)).toEqual({n:0});
  await reject(q,i,600,'paid');await accept(q,i,600,'partial');
  expect(await liveSum('invoice_id',i)).toEqual({n:600});
},timeout);

// M07: dropping partial from the allowlist must also be caught by a positive control.
it('M07 guard accepts both open and genuinely partial invoice headers',async()=>{
  const f=await family(193),i=await invoice(f),p=await payment(f,400),q=await payment(f,600);
  await accept(p,i,400,'partial');
  expect(await stmt('SELECT status FROM invoices WHERE id=?1',i).first()).toEqual({status:'partial'});
  await accept(q,i,600,'paid');
},timeout);

// M08: use the actual sealed reversal service for the historical 400 allocation.
// Candidate 600 fits both versions of the limit; only the correct effective-settlement
// snapshot is partial. A raw paid candidate is rejected before the normal service control.
it('M08 0038 invoice status excludes a genuinely sealed reversed allocation',async()=>{
  await active('invoice','payment','payment_reversal');
  const f=await family(194),i=(await managedInvoice(f)).id;
  const p=await record(ctx(admin,env.DB,jan),{...receipt(f,i,400),paid_at:at});
  const reversal=await reversePayment(ctx(owner,env.DB,jan),{payment_id:p.payment_id,currency:'USD',mode:'cash_correction',reason_code:'correction',reversal_reason:'تصحيح قيد مسجل',idempotency_key:crypto.randomUUID()});
  expect(await stmt('SELECT id FROM payment_reversal_receipts WHERE id=?1',reversal.payment_reversal_id).first()).toEqual({id:reversal.payment_reversal_id});
  expect(await stmt('SELECT status FROM invoices WHERE id=?1',i).first()).toEqual({status:'open'});
  expect(await liveSum('invoice_id',i)).toEqual({n:400}); // original evidence still exists
  const q=await payment(f,600);await reject(q,i,600,'paid');await accept(q,i,600,'partial');
  expect(await liveSum('invoice_id',i)).toEqual({n:1000});
},timeout);

// M09: the real page SELECT is captured at its D1 boundary before any write, so the
// pending filter cannot make >= equivalent to >. Keys deliberately break correlation
// between id and timestamp. Independent expected order is derived from the seed manifest.
type Key={at:string;id:string};
const keyOrder=(a:Key,b:Key)=>a.at<b.at?-1:a.at>b.at?1:a.id<b.id?-1:a.id>b.id?1:0;
it('M09 actual keyset SELECT is strict on the untouched mixed-time scope',async()=>{
  const entity='payment_requests',target=ulid(),other=ulid(),ids=Array.from({length:103},()=>ulid()).sort(),later='2026-01-16T12:00:00.000Z';
  const keys=ids.map((id,k)=>({id,at:k<2?later:at})).sort(keyOrder);
  const insert=(k:Key,e:string,t:string)=>stmt("INSERT INTO audit_log(id,actor,user_id,entity,entity_id,action,after_json,at) VALUES(?1,'user:u_admin','u_admin',?2,?3,'update',?4,?5)",k.id,e,t,JSON.stringify({reason_note:'Fake mutation probe',amount:1}),k.at);
  for(let k=0;k<keys.length;k+=50)await env.DB.batch(keys.slice(k,k+50).map(x=>insert(x,entity,target)));
  await env.DB.batch([insert({at,id:ulid()},entity,other),insert({at,id:ulid()},'families',target)]);
  const pending=()=>stmt('SELECT COUNT(*) AS n FROM audit_log WHERE entity=?1 AND entity_id=?2 AND redaction_id IS NULL',entity,target).first();
  expect(await pending()).toEqual({n:103});
  const real=env.DB,probe=Object.create(real) as D1Database;
  let captured:{sql:string;args:unknown[]}|undefined;
  probe.prepare=(sql:string)=>{
    const p=real.prepare(sql);
    if(!/^\s*SELECT\b/i.test(sql)||!/\bFROM\s+audit_log\b/i.test(sql)||!/\bbefore_json\b/i.test(sql)||!/\bafter_json\b/i.test(sql))return p;
    return new Proxy(p,{get(t,k){if(k==='bind')return (...args:unknown[])=>{captured={sql,args};return t.bind(...args);};const v=Reflect.get(t,k,t);return typeof v==='function'?v.bind(t):v;}});
  };
  probe.batch=async()=>{throw Error('M09 stop before first audit write');};
  const request={targets:[{entity,entityId:target}],fields:['reason_note'],reason:'erasure_request',actor:'user:u_admin' as const,userId:'u_admin',now:jan};
  await expect(redactAudit(probe,request)).rejects.toThrow(/M09 stop before first audit write/);
  expect(await pending()).toEqual({n:103});
  if(!captured)throw Error('M09 actual page SELECT not observed');
  const {sql,args}=captured;expect(args.slice(1,3)).toEqual([null,null]);
  expect(sql).toMatch(/\bWHERE\b[\s\S]*\(\s*(?:\w+\.)?at\s*,\s*(?:\w+\.)?id\s*\)\s*>\s*\(\s*\?2\s*,\s*\?3\s*\)/i);
  expect(sql).not.toMatch(/\bOFFSET\b/i);
  async function page(cursor:Key|null){
    const binds=[...args];binds[1]=cursor?.at??null;binds[2]=cursor?.id??null;
    return (await real.prepare(sql).bind(...binds).all<Key>()).results.map(x=>({at:x.at,id:x.id}));
  }
  expect(await page(null)).toEqual(keys.slice(0,100));
  const boundary=keys[99]!;expect(keys[100]!.at).toBe(boundary.at);expect(keys[101]!.id<boundary.id).toBe(true);
  expect(await page(boundary)).toEqual(keys.slice(100)); // strict equality excluded
  expect(await page(keys[100]!)).toEqual(keys.slice(101)); // later time, smaller ID
  expect(await page(keys[102]!)).toEqual([]);
  expect(await pending()).toEqual({n:103});
  const r=await redactAudit(real,request);expect(r.rows).toBe(103);expect(await pending()).toEqual({n:0});
  expect(await stmt("SELECT COUNT(*) AS n FROM audit_log WHERE ((entity=?1 AND entity_id=?2) OR (entity='families' AND entity_id=?3)) AND redaction_id IS NULL",entity,other,target).first()).toEqual({n:2});
},timeout);
