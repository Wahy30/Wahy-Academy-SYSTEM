// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Money logic reviewed by ChatGPT and Gemini only, not an independent human review.
import { beforeAll,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import type { Currency } from '../src/contracts/types';
import { authorize } from '../src/worker/rbac';
import { monthlyRevenue } from '../src/modules/reports/service';
import { record } from '../src/modules/billing/service';
import { createRefundApproval,recordRefund } from '../src/modules/billing/refunds';
import { createCard } from './support/families-harness';
import { reversePayment } from '../src/modules/billing/payment-reversals';
import { backfillLedgerSource } from '../src/modules/billing/ledger-reconciliation';
import { active,invoice as managedInvoice,env,expect,resetFamilies,admin,owner,ctx,run,stmt,ulid,receipt,refundGate,snapshot } from './support/accounting-review-2';

beforeAll(resetFamilies,120000);
let phone=180;const phoneNext=()=>'+1202555'+String(++phone).padStart(4,'0');
const read=async(month:string,p:Principal=admin)=>monthlyRevenue({db:env.DB,auth:authorize(p,'reports.read')!},{month:[month]});
type Report=Awaited<ReturnType<typeof monthlyRevenue>>;
const delta=(after:Report,before:Report)=>after.currencies.map(r=>{
  const old=before.currencies.find(v=>v.currency===r.currency)!;
  return {currency:r.currency,gross_received:r.gross_received-old.gross_received,refunded:r.refunded-old.refunded,net:r.net-old.net};
});
const money=(currency:Currency,gross_received:number,refunded:number,net:number)=>({currency,gross_received,refunded,net});
async function pay(currency:Currency,amount:number,paid_at:string,created_at=paid_at){
  const f=(await createCard(phoneNext())).family.id,id=ulid(),at='2026-01-01T12:00:00.000Z';
  await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-31',?3,1000,0,1000,'open',?4,?4)",id,f,currency,at);
  return record(ctx(admin,env.DB,new Date(created_at)),{...receipt(f,id,amount,currency),paid_at});
}
async function approve(payment_id:string,currency:Currency,amount:number,at:string){
  const allocation=await stmt('SELECT id FROM payment_allocations WHERE payment_id=?1',payment_id).first<{id:string}>();
  if(!allocation)throw Error('missing fictional refund allocation');
  const idempotency_key=crypto.randomUUID();
  const a=await createRefundApproval(ctx(owner,env.DB,new Date(at)),{payment_id,currency,amount,reason_code:'service_cancelled',requester_user_id:'u_admin',idempotency_key,allocations:[{allocation_id:allocation.id,amount}]});
  return {approval_id:a.approval_id,idempotency_key};
}

it.each([
  ['2026-01','2026-02','2026-01-31T21:59:00.000Z','2026-01-31T22:00:00.000Z'],
  ['2026-07','2026-08','2026-07-31T20:59:00.000Z','2026-07-31T21:00:00.000Z']
])('P1-T09-13: %s to %s uses actual Cairo payment dates, not recording dates',async(month,next,beforeMidnight,midnight)=>{
  const first=await read(month),second=await read(next),recorded=new Date(Date.parse(midnight)+2*86400000).toISOString();
  for(const currency of ['USD','EGP'] as const){
    const n=currency==='USD'?100:200;
    await pay(currency,n,beforeMidnight,recorded);
    await pay(currency,n+10,midnight,recorded);
  }
  const stable=await snapshot(),a=await read(month),b=await read(next);
  expect(a).toMatchObject({month,timezone:'Africa/Cairo'});
  expect(delta(a,first)).toEqual([money('USD',100,0,100),money('EGP',200,0,200)]);
  expect(delta(b,second)).toEqual([money('USD',110,0,110),money('EGP',210,0,210)]);
  expect(await snapshot()).toEqual(stable);
});

it('P1-T09-13: later refund leaves receipt month unchanged; same-day refund and native currencies remain separate',async()=>{
  await refundGate();
  const march=await read('2026-03'),april=await read('2026-04'),may=await read('2026-05');
  const p=await pay('USD',1000,'2026-03-20T12:00:00.000Z');
  const approved=await approve(p.payment_id,'USD',400,'2026-03-31T21:59:00.000Z'),receiptMonth=await read('2026-03');
  expect(delta(receiptMonth,march)).toEqual([money('USD',1000,0,1000),money('EGP',0,0,0)]);
  expect(await read('2026-04')).toEqual(april);
  const refund=await recordRefund(ctx(admin,env.DB,new Date('2026-03-31T22:00:00.000Z')),approved);
  expect(await stmt('SELECT created_at FROM refunds WHERE id=?1',refund.refund_id).first()).toEqual({created_at:'2026-03-31T22:00:00.000Z'});
  expect(await read('2026-03')).toEqual(receiptMonth);
  expect(delta(await read('2026-04'),april)).toEqual([money('USD',0,400,-400),money('EGP',0,0,0)]);
  const e=await pay('EGP',800,'2026-05-15T10:00:00.000Z'),sameDay=await approve(e.payment_id,'EGP',300,'2026-05-15T11:00:00.000Z');
  await recordRefund(ctx(admin,env.DB,new Date('2026-05-15T12:00:00.000Z')),sameDay);
  const stable=await snapshot();
  expect(delta(await read('2026-05'),may)).toEqual([money('USD',0,0,0),money('EGP',800,300,500)]);
  expect(await read('2026-03')).toEqual(receiptMonth);expect(await snapshot()).toEqual(stable);
});

it('P1-T09-13: summer-time refund boundary and two partial refunds on one payment land in their own Cairo months',async()=>{
  const jul=await read('2026-07'),aug=await read('2026-08');
  const p=await pay('USD',1000,'2026-07-10T12:00:00.000Z');
  const first=await approve(p.payment_id,'USD',200,'2026-07-31T20:00:00.000Z'),second=await approve(p.payment_id,'USD',150,'2026-07-31T20:00:00.000Z');
  await recordRefund(ctx(admin,env.DB,new Date('2026-07-31T20:59:00.000Z')),first);
  await recordRefund(ctx(admin,env.DB,new Date('2026-07-31T21:00:00.000Z')),second);
  expect(delta(await read('2026-07'),jul)).toEqual([money('USD',1000,200,800),money('EGP',0,0,0)]);
  expect(delta(await read('2026-08'),aug)).toEqual([money('USD',0,150,-150),money('EGP',0,0,0)]);
});

it('P1-T09-13: only active human owner/admin may read monthly revenue',async()=>{
  expect(await read('2026-01',owner)).toEqual(await read('2026-01',admin));
  for(const role of ['sales','marketing','coordinator','teacher'] as const)await expect(read('2026-01',{kind:'user',userId:'u_'+role,role})).rejects.toMatchObject({code:'forbidden'});
  await expect(read('2026-01',{kind:'service',tokenId:'fictional',scopes:['reports.read','billing.read','billing.revenueAggregate']})).rejects.toMatchObject({code:'forbidden'});
  for(const month of ['2026-1','2026-00','2026-13','0000-01'])await expect(read(month)).rejects.toMatchObject({code:'validation'});
  await run("UPDATE users SET active=0 WHERE id='u_admin'");
  try{await expect(read('2026-01')).rejects.toMatchObject({code:'forbidden'});}
  finally{await run("UPDATE users SET active=1 WHERE id='u_admin'");}
});

it('P1-T09-13: a sealed payment reversal makes the month unavailable instead of overstating revenue',async()=>{
  await active('invoice','payment','payment_reversal');
  const f=(await createCard(phoneNext())).family.id,j=await managedInvoice(f),at=new Date('2026-10-05T12:00:00.000Z');
  const p=await record(ctx(admin,env.DB,new Date('2026-09-10T12:00:00.000Z')),{...receipt(f,j.id,500,'USD'),paid_at:'2026-09-10T12:00:00.000Z'});
  await backfillLedgerSource(ctx(admin,env.DB,at),{source_type:'payment',source_id:p.payment_id});
  await reversePayment(ctx(admin,env.DB,at),{payment_id:p.payment_id,currency:'USD',mode:'cash_correction',reason_code:'correction',idempotency_key:crypto.randomUUID()});
  await expect(read('2026-09')).rejects.toMatchObject({code:'conflict'});
  await expect(read('2026-10')).rejects.toMatchObject({code:'conflict'});
  await expect(read('2026-08')).resolves.toMatchObject({month:'2026-08'});
});

it.each([
  ['USD','2027-01','2027-02','2027-03','2027-01-10T12:00:00.000Z','2027-01-31T22:00:00.000Z'],
  ['EGP','2027-04','2027-05','2027-06','2027-04-10T12:00:00.000Z','2027-04-30T21:00:00.000Z'],
] as const)('P1-T09-13: sealed %s to_credit reversal blocks both Cairo months independently',async(currency,paidMonth,reversalMonth,unaffected,paid_at,reversed_at)=>{
  await active('invoice','payment','payment_reversal');
  const f=(await createCard(phoneNext())).family.id,j=await managedInvoice(f,currency),at=new Date(reversed_at);
  const before=await read(paidMonth),next=await read(reversalMonth),control=await read(unaffected);
  const p=await record(ctx(admin,env.DB,new Date(paid_at)),{...receipt(f,j.id,500,currency),paid_at});
  await backfillLedgerSource(ctx(admin,env.DB,at),{source_type:'payment',source_id:p.payment_id});
  expect(delta(await read(paidMonth),before)).toEqual([money('USD',currency==='USD'?500:0,0,currency==='USD'?500:0),money('EGP',currency==='EGP'?500:0,0,currency==='EGP'?500:0)]);
  expect(await read(reversalMonth)).toEqual(next);
  const r=await reversePayment(ctx(admin,env.DB,at),{payment_id:p.payment_id,currency,mode:'to_credit',reason_code:'reallocate',idempotency_key:crypto.randomUUID()});
  expect(r.credit_lot_id).not.toBeNull();
  expect(await stmt('SELECT mode,currency,amount FROM payment_reversals WHERE id=?1',r.payment_reversal_id).first()).toEqual({mode:'to_credit',currency,amount:500});
  expect(await stmt('SELECT id FROM payment_reversal_receipts WHERE id=?1',r.payment_reversal_id).first()).toEqual({id:r.payment_reversal_id});
  expect(await stmt('SELECT source_type,source_id,currency,amount FROM credit_ledger WHERE id=?1',r.credit_lot_id).first()).toEqual({source_type:'payment_reversal',source_id:r.payment_reversal_id,currency,amount:500});
  const stable=await snapshot();
  await expect(read(paidMonth)).rejects.toMatchObject({code:'conflict'});
  await expect(read(reversalMonth)).rejects.toMatchObject({code:'conflict'});
  expect(await read(unaffected)).toEqual(control);expect(await snapshot()).toEqual(stable);
},120000);
