// Review 3 follow-up: raw DB constraints, fictional unreceipted fixtures only.
// Money logic reviewed by ChatGPT only, not an independent human review.
// Each negative probe isolates its intended INSERT guard; no service/trigger changes.
import { beforeAll,it } from 'vitest';
import { env,expect,resetFamilies,stmt,run,ulid,jan,snapshot } from './support/accounting-review-2';
import { createCard } from './support/families-harness';
const at=jan.toISOString(),timeout=120000;
type Currency='USD'|'EGP';
type Status='open'|'partial'|'paid'|'void';
beforeAll(async()=>{await resetFamilies();},timeout);
const family=async(phone:string)=>(await createCard(phone)).family.id;
const hash=()=>crypto.randomUUID().replace(/-/g,'').repeat(2);
async function invoice(f:string,start='2026-01-01',end='2026-02-01',currency:Currency='USD',status:Status='open',deleted=false){
  const id=ulid();
  await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at,created_by,deleted_at) VALUES(?1,?2,?3,?4,?3,?5,1000,0,1000,?6,?7,?7,'user:u_admin',?8)",id,f,start,end,currency,status,at,deleted?at:null);
  return id;
}
async function payment(f:string,amount:number,currency:Currency='USD'){
  const id=ulid();await run("INSERT INTO payments(id,family_id,kind,amount,currency,paid_at,idempotency_key_hash,request_hash,created_at,updated_at,created_by) VALUES(?1,?2,'payment',?3,?4,?5,?6,?7,?5,?5,'user:u_admin')",id,f,amount,currency,at,hash(),hash());return id;
}
const allocation=(p:string,i:string,amount:number,status:'partial'|'paid',currency:Currency='USD')=>stmt("INSERT INTO payment_allocations(id,payment_id,invoice_id,currency,amount,invoice_status_after,created_at,updated_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?7,'user:u_admin')",ulid(),p,i,currency,amount,status,at);
const setStatus=(i:string,status:Status)=>stmt('UPDATE invoices SET status=?2 WHERE id=?1',i,status);
const accept=(p:string,i:string,amount:number,status:'partial'|'paid',currency:Currency='USD')=>env.DB.batch([allocation(p,i,amount,status,currency),setStatus(i,status)]);
async function reject(candidate:D1PreparedStatement){
  const before=await snapshot();await expect(candidate.run()).rejects.toThrow(/billing_allocation_conflict/);expect(await snapshot()).toEqual(before);
}
const paymentFacts=(p:string)=>stmt('SELECT p.amount,COUNT(a.id) AS n,COALESCE(SUM(a.amount),0) AS allocated FROM payments p LEFT JOIN payment_allocations a ON a.payment_id=p.id AND a.deleted_at IS NULL WHERE p.id=?1 GROUP BY p.id',p).first();
const invoiceFacts=(i:string)=>stmt('SELECT i.status,i.total,COUNT(a.id) AS n,COALESCE(SUM(a.amount),0) AS allocated FROM invoices i LEFT JOIN payment_allocations a ON a.invoice_id=i.id AND a.deleted_at IS NULL WHERE i.id=?1 GROUP BY i.id',i).first();

// R3-05: 0037_credit_notes.sql:127-129, billing_allocation_payment_limit.
// Existing allocation 400 leaves payment remainder 600; target invoice has 1000 available,
// new pair, matching family/currency, and partial snapshot is correct for both 601 and 600.
it('R3-05 payment remainder rejects 601 and accepts exactly 600 on a different invoice',async()=>{
  const f=await family('+12025550175'),i=await invoice(f),j=await invoice(f,'2026-02-01','2026-03-01'),p=await payment(f,1000);
  await accept(p,i,400,'partial');
  expect(await paymentFacts(p)).toEqual({amount:1000,n:1,allocated:400});expect(await invoiceFacts(j)).toEqual({status:'open',total:1000,n:0,allocated:0});
  await reject(allocation(p,j,601,'partial'));
  await accept(p,j,600,'partial');
  expect(await paymentFacts(p)).toEqual({amount:1000,n:2,allocated:1000});expect(await invoiceFacts(j)).toEqual({status:'partial',total:1000,n:1,allocated:600});
},timeout);

// R3-06: 0038_credit_settlement.sql:278-281 replaces the original snapshot trigger.
// With no credit/reversal/application facts, invoice remainder is exactly 600 after 400.
// Both wrong snapshots fit the payment and invoice limits; reject before either valid control.
it('R3-06 rejects paid for a partial allocation and partial for the exact remainder',async()=>{
  const f=await family('+12025550176'),i=await invoice(f),p=await payment(f,400),q=await payment(f,600);
  await accept(p,i,400,'partial');
  expect(await invoiceFacts(i)).toEqual({status:'partial',total:1000,n:1,allocated:400});expect(await paymentFacts(q)).toEqual({amount:600,n:0,allocated:0});
  await reject(allocation(q,i,599,'paid'));await reject(allocation(q,i,600,'partial'));
  await accept(q,i,599,'partial');
  expect(await invoiceFacts(i)).toEqual({status:'partial',total:1000,n:2,allocated:999});
  const r=await payment(f,1);await accept(r,i,1,'paid');
  expect(await invoiceFacts(i)).toEqual({status:'paid',total:1000,n:3,allocated:1000});
  expect(await stmt('SELECT invoice_status_after FROM payment_allocations WHERE payment_id=?1 AND invoice_id=?2',q,i).first()).toEqual({invoice_status_after:'partial'});
  expect(await stmt('SELECT invoice_status_after FROM payment_allocations WHERE payment_id=?1 AND invoice_id=?2',r,i).first()).toEqual({invoice_status_after:'paid'});
},timeout);

// R3-07: 0037_credit_notes.sql:124-126, billing_allocation_guard requires live payment and
// invoice, kind=payment, same family and currency, invoice status open/partial. The invoice
// enum (0022_billing_slice1.sql:12) has paid and void, not separate closed/cancelled literals.
// A deliberately inconsistent historical paid header with no allocations isolates the status
// guard from the independent remainder trigger; this is NOT an authorized service state.
it('R3-07 rejects paid, void, deleted, other-family and cross-currency invoices at DB level',async()=>{
  const f=await family('+12025550177'),g=await family('+12025550178'),p=await payment(f,1000);
  const paid=await invoice(f,'2026-01-01','2026-02-01','USD','paid'),voided=await invoice(f,'2026-02-01','2026-03-01','USD','void');
  const deleted=await invoice(f,'2026-03-01','2026-04-01','USD','open',true);
  const foreign=await invoice(g),egp=await invoice(f,'2026-04-01','2026-05-01','EGP');
  const healthy=await invoice(f,'2026-05-01','2026-06-01');
  expect(await paymentFacts(p)).toEqual({amount:1000,n:0,allocated:0});
  for(const i of [paid,voided,deleted,foreign,egp]){
    expect(await invoiceFacts(i)).toMatchObject({total:1000,n:0,allocated:0});
    await reject(allocation(p,i,100,'partial'));
  }
  // Both source rows are USD; the candidate itself cannot substitute EGP.
  await reject(allocation(p,healthy,100,'partial','EGP'));
  await accept(p,healthy,100,'partial');
  expect(await paymentFacts(p)).toEqual({amount:1000,n:1,allocated:100});expect(await invoiceFacts(healthy)).toEqual({status:'partial',total:1000,n:1,allocated:100});
},timeout);
