// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional receipts and real owning-module posting services; no production data.
import { seedUsdEgpRate } from './support/fx';
import { it } from 'vitest';
import type { Currency } from '../src/contracts/types';
import { firstQualifyingPayments,netCashByRootFamily } from '../src/modules/reports/payment-facts';
import { record } from '../src/modules/billing/service';
import { reversePayment } from '../src/modules/billing/payment-reversals';
import { createRefundApproval,recordRefund } from '../src/modules/billing/refunds';
import { createCreditNote,confirmCreditNote } from '../src/modules/billing/credit-notes';
import { createCard } from './support/families-harness';
import { env,expect,resetFamilies,active,invoice,receipt,ctx,owner,refundGate,stmt,run,snapshot,rows } from './support/accounting-review-2';

const iso=(day:number)=>`2026-01-${String(day).padStart(2,'0')}T12:00:00.000Z`;
const end='2026-02-01T00:00:00.000Z';
const family=async(phone:string)=>(await createCard(phone)).family.id;
async function pay(f:string,id:string,amount:number,currency:Currency,day:number){
  return (await record(ctx(undefined,env.DB,new Date(iso(day))),{...receipt(f,id,amount,currency),paid_at:iso(day)})).payment_id;
}
const reverse=(id:string,mode:'cash_correction'|'to_credit',day:number)=>reversePayment(ctx(owner,env.DB,new Date(iso(day))),{payment_id:id,currency:'USD',mode,reason_code:'correction',reversal_reason:'تصحيح قيد مسجل',idempotency_key:crypto.randomUUID()});
const first=(f:string,currency:Currency,id:string,amount:number,day:number)=>({family_root_id:f,currency,payment_id:id,paid_at:iso(day),amount_minor:amount});
const net=(f:string,currency:Currency,amount:number)=>({family_root_id:f,currency,net_cash_minor:amount});
const byKey=<T extends {family_root_id:string;currency:Currency}>(v:T[])=>v.sort((a,b)=>a.family_root_id.localeCompare(b.family_root_id)||a.currency.localeCompare(b.currency));

it('first receipts and signed posted customer cash are separate, per root and currency, with exclusive cutoff',async()=>{
  await resetFamilies();await seedUsdEgpRate(env.DB);await active('invoice','refund','payment_reversal','credit_note');await refundGate();
  const unposted=await family('+12025550180'),unpostedInvoice=await invoice(unposted);
  const noJournal=await pay(unposted,unpostedInvoice.id,50,'USD',16);
  expect(await stmt("SELECT id FROM journal_entries WHERE source_type='payment' AND source_id=?1",noJournal).first()).toBeNull();
  await active('payment');
  const a=await family('+12025550181'),b=await family('+12025550182'),c=await family('+12025550183');
  const refunded=await family('+12025550184'),credit=await family('+12025550185'),corrected=await family('+12025550186');
  const ai=await invoice(a),bi=await invoice(b),ci=await invoice(c,'EGP'),ri=await invoice(refunded,'USD',false),ti=await invoice(credit),xi=await invoice(corrected);
  const pa=await pay(a,ai.id,1,'USD',16),pb=await pay(b,bi.id,200,'USD',17),pc=await pay(c,ci.id,300,'EGP',18);
  const pr=await pay(refunded,ri.id,400,'USD',16),pt=await pay(credit,ti.id,500,'USD',16),px=await pay(corrected,xi.id,600,'USD',16);
  const allocation=await stmt('SELECT id FROM payment_allocations WHERE payment_id=?1',pr).first<{id:string}>();
  const body={payment_id:pr,amount:400,currency:'USD',reason_code:'service_cancelled',allocations:[{allocation_id:allocation!.id,amount:400}],idempotency_key:crypto.randomUUID(),requester_user_id:'u_admin'};
  const approval=await createRefundApproval(ctx(owner,env.DB,new Date(iso(19))),body);
  await recordRefund(ctx(undefined,env.DB,new Date(iso(20))),{approval_id:approval.approval_id,idempotency_key:body.idempotency_key});
  await reverse(pt,'to_credit',20);await reverse(px,'cash_correction',20);
  const next=await pay(corrected,xi.id,700,'USD',21);
  // Debt-only credit note is not customer cash. Keep it on a different invoice from the reversed receipt.
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Nonoverlapping period, as in accounting-review-2-allocation.test.ts:8; overlap is family-wide, not currency-specific.
  const debt=await invoice(c,'USD',true,'2026-02-01','2026-03-01'),note=await createCreditNote(ctx(undefined,env.DB,new Date(iso(20))),{invoice_id:debt.id,amount:100,currency:'USD',reason_code:'correction',idempotency_key:crypto.randomUUID()});
  await confirmCreditNote(ctx(owner,env.DB,new Date(iso(20))),note.credit_note_id);
  // Existing delayed-merge fixture pattern (pipeline.test.ts:470–473): original financial rows stay at aliases.
  await run('UPDATE families SET merged_into_id=?2,deleted_at=?3,updated_at=?3 WHERE id=?1',a,b,iso(22));
  await run('UPDATE families SET merged_into_id=?2,deleted_at=?3,updated_at=?3 WHERE id=?1',b,c,iso(22));
  const before=await snapshot(),reversals=await rows('payment_reversals');
  expect(byKey(await firstQualifyingPayments(env.DB,end))).toEqual(byKey([first(c,'USD',pa,1,16),first(c,'EGP',pc,300,18),first(refunded,'USD',pr,400,16),first(credit,'USD',pt,500,16),first(corrected,'USD',next,700,21)]));
  expect(byKey(await netCashByRootFamily(env.DB,end))).toEqual(byKey([net(c,'USD',201),net(c,'EGP',300),net(refunded,'USD',0),net(credit,'USD',500),net(corrected,'USD',700)]));
  const early=await firstQualifyingPayments(env.DB,iso(20));expect(early).toContainEqual(first(corrected,'USD',px,600,16));
  expect(await netCashByRootFamily(env.DB,iso(20))).toContainEqual(net(refunded,'USD',400));
  const correctedAt=await firstQualifyingPayments(env.DB,iso(21));expect(correctedAt.some(r=>r.family_root_id===corrected)).toBe(false);
  expect(await netCashByRootFamily(env.DB,iso(21))).toContainEqual(net(corrected,'USD',0));
  // Project impossible zero and deleted receipts at the read boundary, preserving real journal SQL/guards.
  // A zero receipt cannot be inserted under 0022; the projection isolates eligibility from storage constraints.
  for(const field of ['amount','deleted_at'] as const){
    const real=env.DB,db=Object.create(real) as D1Database;
    db.prepare=(sql:string)=>real.prepare(sql.replace('WITH RECURSIVE ',`WITH RECURSIVE payments AS (SELECT id,family_id,kind,currency,paid_at,${field==='amount'?`CASE WHEN id='${pa}' THEN 0 ELSE amount END`:'amount'} AS amount,${field==='deleted_at'?`CASE WHEN id='${pa}' THEN '${iso(22)}' ELSE deleted_at END`:'deleted_at'} AS deleted_at FROM main.payments), `));
    expect(await firstQualifyingPayments(db,end)).toContainEqual(first(c,'USD',pb,200,17));
    expect((await firstQualifyingPayments(db,end)).some(r=>r.payment_id===pa)).toBe(false);
  }
  await expect(firstQualifyingPayments(env.DB,'2026-01-01')).rejects.toMatchObject({code:'validation'});
  await expect(netCashByRootFamily(env.DB,'not-an-instant')).rejects.toMatchObject({code:'validation'});
  expect(await snapshot()).toEqual(before);expect(await rows('payment_reversals')).toEqual(reversals);
},120000);
