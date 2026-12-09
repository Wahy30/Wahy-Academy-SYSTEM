// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Real D1 and existing owning-module services, fictional financial facts only.
import { it } from 'vitest';
import type { Currency } from '../src/contracts/types';
import type { Principal } from '../src/contracts/api';
import { cohortFacts } from '../src/modules/reports/cohort-facts';
import { firstQualifyingPayments } from '../src/modules/reports/payment-facts';
import { record } from '../src/modules/billing/service';
import { backfillLedgerSource } from '../src/modules/billing/ledger-reconciliation';
import { createRefundApproval,recordRefund } from '../src/modules/billing/refunds';
import { createCreditNote,confirmCreditNote } from '../src/modules/billing/credit-notes';
import { createCard } from './support/families-harness';
import { env,expect,resetFamilies,active,invoice,receipt,ctx,owner,refundGate,stmt,run,snapshot,rows,ulid,jan } from './support/accounting-review-2';

const at=jan.toISOString(),beforeMay='2026-04-30T20:59:59.999Z',may='2026-04-30T21:00:00.000Z';
const family=async(phone:string)=>(await createCard(phone)).family.id;
// Same unreceipted legacy invoice fixture as accounting-review-2-family.test.ts:12–13,
// parameterized for larger arithmetic; posting still uses the real backfill service.
async function legacy(f:string,currency:Currency,amount:number,start='2026-01-01',end='2026-02-01',post=true){
  const id=ulid();
  await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at,created_by) VALUES(?1,?2,?3,?4,?3,?5,?6,0,?6,'open',?7,?7,'user:u_admin')",id,f,start,end,currency,amount,at);
  if(post)await backfillLedgerSource(ctx(undefined,env.DB,jan),{source_type:'invoice',source_id:id});
  return id;
}
// ٨ ديسمبر ٢٠٢٦: الدفع بيتسجل بعضو admin تالت غير منفّذ الاسترداد — القاعدة في refunds.ts:196
// بترفض منفّذ استرداد يكون هو نفسه مسجّل الدفعة (maker-checker)، والـfixture القديم كان بيسجّل
// الاتنين بـ u_admin فكان بيفشل عند recordRefund مش عند التوقّعات.
let rec:Principal;
async function recorder():Promise<Principal>{
  const userId=ulid();
  await run("INSERT INTO users(id,name,username,password_hash,role,active,created_at,updated_at) VALUES(?1,'Fake Recorder',?1,'x','admin',1,?2,?2)",userId,at);
  return {kind:'user',userId,role:'admin'};
}
const pay=async(f:string,id:string,amount:number,currency:Currency,paid_at:string)=>(await record(ctx(rec,env.DB,new Date(paid_at)),{...receipt(f,id,amount,currency),paid_at})).payment_id;
async function touch(f:string,account:'usd'|'egp',clicked:string,kind:'first'|'subsequent'='first'){
  await run('INSERT INTO ads_attribution(id,family_id,campaign_id,ad_account,touch,clicked_at,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?6,?6)',ulid(),f,'101',account,kind,clicked);
}
const fact=(month:string,currency:Currency,families:number,net_cash_minor:number,revenue_minor:number|null,mature:boolean,paid_families_attributed:number)=>({month,currency,families,net_cash_minor,revenue_minor,mature,paid_families_attributed});
it('Cairo first-receipt cohorts retain refunded members, signed posted facts, root dedupe and native currencies',async()=>{
  await resetFamilies();await active('invoice','payment','refund','credit_note');await refundGate();rec=await recorder();
  const a=await family('+12025550180'),b=await family('+12025550181'),c=await family('+12025550182'),d=await family('+12025550183');
  const ai=await legacy(a,'USD',10000),bi=await legacy(b,'USD',30000),ci=await legacy(c,'USD',10000),di=await legacy(d,'USD',50000);
  const eg=await legacy(b,'EGP',2000,'2026-02-01','2026-03-01');
  await pay(a,ai,10000,'USD','2026-01-16T12:00:00.000Z');
  await pay(b,bi,30000,'USD','2026-01-17T12:00:00.000Z');
  const refundPayment=await pay(c,ci,10000,'USD','2026-01-18T12:00:00.000Z');
  await pay(d,di,50000,'USD','2026-01-31T21:59:59.999Z');
  await pay(b,eg,2000,'EGP','2026-01-31T22:00:00.000Z');
  const allocation=await stmt('SELECT id FROM payment_allocations WHERE payment_id=?1',refundPayment).first<{id:string}>();
  const body={payment_id:refundPayment,amount:10000,currency:'USD',reason_code:'service_cancelled',allocations:[{allocation_id:allocation!.id,amount:10000}],idempotency_key:crypto.randomUUID(),requester_user_id:'u_admin2'};
  await run("INSERT INTO users(id,name,username,password_hash,role,active,created_at,updated_at) VALUES('u_admin2','Fake second admin','u_admin2','x','admin',1,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')");
  const approved=await createRefundApproval(ctx(owner),body);
  await recordRefund(ctx({kind:'user',userId:'u_admin2',role:'admin'} as Parameters<typeof ctx>[0]),{approval_id:approved.approval_id,idempotency_key:body.idempotency_key});
  await touch(a,'usd','2026-01-01T12:00:00.000Z');await touch(b,'egp','2026-01-02T12:00:00.000Z');
  await touch(c,'egp','2026-01-01T12:00:00.000Z');await touch(d,'usd','2026-01-01T12:00:00.000Z','subsequent');
  await run('UPDATE families SET merged_into_id=?2,deleted_at=?3,updated_at=?3 WHERE id=?1',a,b,'2026-03-11T12:00:00.000Z');
  const extra=await invoice(b,'EGP',true,'2026-03-01','2026-04-01');
  const note=await createCreditNote(ctx(),{invoice_id:extra.id,amount:100,currency:'EGP',reason_code:'correction',idempotency_key:crypto.randomUUID()});
  await confirmCreditNote(ctx(owner),note.credit_note_id);
  const baseline=await snapshot(),ads=await rows('ads_attribution');
  expect(await firstQualifyingPayments(env.DB,may)).toHaveLength(4);
  expect(await cohortFacts(env.DB,beforeMay)).toEqual([fact('2026-01','USD',3,90000,90000,false,1),fact('2026-02','EGP',1,2000,2900,false,0)]);
  expect(await cohortFacts(env.DB,may)).toEqual([fact('2026-01','USD',3,90000,90000,true,1),fact('2026-02','EGP',1,2000,2900,false,0)]);
  expect(await cohortFacts(env.DB,may,2)).toEqual([fact('2026-01','USD',3,90000,90000,true,1),fact('2026-02','EGP',1,2000,2900,true,0)]);
  expect(await snapshot()).toEqual(baseline);expect(await rows('ads_attribution')).toEqual(ads);
  const e=await family('+12025550184'),ei=await legacy(e,'USD',500,'2026-03-01','2026-04-01',false);
  await pay(e,ei,500,'USD','2026-03-15T12:00:00.000Z');
  expect(await cohortFacts(env.DB,may)).toEqual([fact('2026-01','USD',3,90000,90000,true,1),fact('2026-02','EGP',1,2000,2900,false,0),fact('2026-03','USD',1,500,null,false,0)]);
  await expect(cohortFacts(env.DB,may,-1)).rejects.toMatchObject({code:'validation'});
  await expect(cohortFacts(env.DB,'not-an-instant')).rejects.toMatchObject({code:'validation'});
},120000);
