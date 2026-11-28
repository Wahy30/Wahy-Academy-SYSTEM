// Release-only accounting contract, fictional local D1 fixtures; proposal by the engineer and ChatGPT, unconfirmed by the owner.
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Equal receipts in this older scenario are intentional; acknowledge only the specified writes.
// At contract-11 head 8a5b3451: engineer local run and relayed reviewer run, not independently verified by the engineer; 41 tests, 15 red, 26 green (modelled, not D1). Red: AC-01, 02, 04, 05, 06, 07, 08, 09, 10, 11, 20, 24, 36, 37, 38. AC-36/37/38 fail on actual assertions. Contract-12 changes typing/labels only; same counts expected, no fresh run here. Worker typecheck at base: TS2322 and TS1355 at the AC-36 actor expression; template-literal fix in contract-12, compiler result pending.
// PROPOSAL means an open owner decision; a green control may match the proposal today. Release-gate red tests stay red until the owner decides. A red proposal is not proof of a defect.
// File order is intentional and pins are order-dependent: AC-10 first (clean cohort), AC-12..16, AC-11 early, AC-17/18/20, AC-21..24, AC-25..30, AC-31..35, AC-01..06, AC-08/09 (including controls), AC-36..38, AC-07 last (preclosed December; global reconciliation gate).
// AC-19 intentionally absent (duplicate of AC-15). AC-25..35 use USD for single-currency cases; AC-27 mixes USD/EGP and AC-28/30 are currency-neutral. EGP twins remain TODO. [run] = relayed reviewer evidence; [modeled] = sequential/stale-read model, not D1; [inferred] = not measured.
// Reviewed by ChatGPT only, not an independent human review.
import { beforeAll,it } from 'vitest';
import { env,expect,resetFamilies,ctx,admin,owner,active,invoice,receipt,close,snapshot,stmt,run,rows,jan,mar,ulid,teacher,refundGate,competingBatch } from './support/accounting-review-2';
import { createCard,req } from './support/families-harness';
import { demo,listener,setupDemoTables } from './support/harness';
import { buildRuntime } from '../src/worker/registry';
import { TxImpl } from '../src/worker/tx';
import { dispatchEvent,EVENT_LEASE_MS } from '../src/worker/outbox';
import { MAX_EVENT_ATTEMPTS } from '../src/contracts/events';
import type { EventHandler,ModuleImpl } from '../src/contracts/module';
import type { Currency } from '../src/contracts/types';
import { def as coreDef } from '../src/modules/core/module';
import { updateUser } from '../src/modules/core/users';
import { JOB_LEASE_MS,runJobBatch } from '../src/worker/jobs';
import { ApiError,type Principal } from '../src/contracts/api';
import type { Ctx } from '../src/modules/billing/service';
import { record,planPayment,paymentIdentity } from '../src/modules/billing/service';
import { createCreditNote,confirmCreditNote,readFamilyCredit } from '../src/modules/billing/credit-notes';
import { applyCredit,readCreditOrigin,readInvoiceCredit } from '../src/modules/billing/credit-applications';
import { createExpense } from '../src/modules/billing/expenses';
import { confirmExpense,recordExpensePayment,voidExpense,readExpense } from '../src/modules/billing/expense-ledger';
import { createPayroll } from '../src/modules/billing/payroll';
import { confirmPayroll,recordPayrollPayment,voidPayroll,readPayroll } from '../src/modules/billing/payroll-ledger';
import { reversePayment } from '../src/modules/billing/payment-reversals';
import { createRefundApproval,recordRefund } from '../src/modules/billing/refunds';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { issueInvoice } from '../src/modules/billing/invoice-issuance';
import { createInvoiceDraft } from '../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft } from '../src/modules/billing/invoice-lifecycle';
import { planOverdueMarkers,readOverdueSettings } from '../src/modules/billing/overdue-planner';
import { readLedgerReport } from '../src/modules/billing/ledger-reports';
import { readPeriodState,changePeriodLock } from '../src/modules/billing/ledger-periods';
const timeout=120000,at=jan.toISOString(),day='2026-01-14',proposal='PROPOSAL / OPEN (owner unconfirmed)';
const c=()=>ctx(admin,env.DB,jan),family=async(phone:string)=>(await createCard(phone)).family.id;
const key=()=>crypto.randomUUID(),pay=(f:string,id:string,amount:number,currency:Currency='USD')=>record(c(),{...receipt(f,id,amount,currency),paid_at:at});
const financial=()=>Promise.all([snapshot(),...['credit_applications','payment_reversals','payment_allocation_reversals','payment_reversal_receipts','invoice_draft_lines','period_locks'].map(rows)]);
async function rejection(action:()=>Promise<unknown>,allowed=['conflict']){
 const before=await financial();let error:unknown;try{await action();}catch(e){error=e;}
 expect(await financial(),'rejection must not change accounting facts, audits or events').toEqual(before);
 expect(error,'expected domain rejection, not a runtime error').toBeInstanceOf(ApiError);
 const e=error as ApiError;expect(allowed).toContain(e.code);expect(e.message).not.toBe('');return {code:e.code,message:e.message};
}
const signature=(e:{code:string;message:string})=>JSON.stringify([e.code,e.message]);
const app=(origin_id:string,invoice_id:string,amount:number,currency:Currency='USD')=>applyCredit(c(),{origin_id,invoice_id,amount,currency,idempotency_key:key()});
const note=async(invoice_id:string,amount:number,currency:Currency='USD',creator:Principal=owner)=>{
 const n=await createCreditNote(ctx(creator,env.DB,jan),{invoice_id,amount,currency,reason_code:'correction',idempotency_key:key()});return confirmCreditNote(c(),n.credit_note_id);
};
async function creditFixture(phone:string){
 const f=await family(phone),source=(await invoice(f)).id;await pay(f,source,1000);const n=await note(source,300);
 expect(n).toMatchObject({credit_amount:300,debt_reduction:0});
 const balance=await readFamilyCredit(c(),{family_id:f,currency:'USD'});expect(balance).toMatchObject({balance:300});expect(balance.lots).toHaveLength(1);
 const lot=balance.lots[0]!.id;expect(await readCreditOrigin(c(),lot)).toMatchObject({lot:{balance:300}});return {f,lot};
}
const expenseVoid=(expense_id:string)=>voidExpense(c(),{expense_id,expected_version:2,reason_code:'correction'});
async function expense(){
 const e=await createExpense(c(),{expense:{category_code:'software',currency:'USD',amount:1000,expense_date:day,payee_label:'software_provider',description:'software_subscription',receipt_ref:null},idempotency_key:key()});
 await confirmExpense(c(),{expense_id:e.expense_id,expected_version:1,deferral_reason:null});return e.expense_id;
}
async function payrollDraft(teacher_id:string,currency:'USD'|'EGP'='USD',creator:Principal=owner){
 return (await createPayroll(ctx(creator,env.DB,jan),{payroll:{category_code:'teacher_pay',currency,amount:1000,period_start:'2026-01-01',period_end:day,teacher_id},idempotency_key:key()})).payroll_id;
}
const confirmSalary=(payroll_id:string)=>confirmPayroll(c(),{payroll_id,expected_version:1,deferral_reason:null});
async function payroll(t:string,currency:'USD'|'EGP'='USD',creator:Principal=owner){const id=await payrollDraft(t,currency,creator);await confirmSalary(id);return id;}
const salaryVoid=(payroll_id:string)=>voidPayroll(c(),{payroll_id,expected_version:2,reason_code:'correction'});
function teacherCtx(userId:string):Ctx{
 // Same authorize/TxImpl path as the original accounting harness; no grant is fabricated.
 const p:Principal={kind:'user',userId,role:'teacher'};return ctx(p,env.DB,jan);
}
// Capture domain rejections from both authorization and service execution.
// Unexpected runtime errors remain failures, not business-policy evidence.
async function attempt<T>(action:()=>Promise<T>){
 try{return {ok:true as const,value:await action()};}
 catch(e){expect(e,'expected a domain error rather than a fixture/runtime exception').toBeInstanceOf(ApiError);const err=e as ApiError;return {ok:false as const,error:{code:err.code,message:err.message}};}
}
function accepted<T>(r:Awaited<ReturnType<typeof attempt<T>>>,message:string):T{
 if(!r.ok){expect(r.error,message).toBeNull();throw new Error('unreachable after assertion');}
 return r.value;
}
async function linkedTeacher(userId:string){
 const id=await teacher();await run('UPDATE teachers SET user_id=?2 WHERE id=?1',id,userId);return id;
}
async function sourceActive(source_type:string,value:boolean){
 const s=await stmt('SELECT updated_at FROM financial_source_types WHERE code=?1',source_type).first<{updated_at:string}>();
 if(!s)throw Error('missing fictional fixture source '+source_type);
 await setFinancialSourceActive(ctx(owner),{source_type,active:value,expected_updated_at:s.updated_at});
}
const posted=async(type:string,id:string)=>(await stmt("SELECT id,currency,status FROM journal_entries WHERE source_type=?1 AND source_id=?2 AND status='posted'",type,id).all()).results;
// Once per isolated Workers test file, as in the accounting-review harness. Unique
// fixtures per probe; no disabling integrity triggers, remote DB, or production seed.
beforeAll(async()=>{await resetFamilies();await active('invoice','payment','credit_note','credit_application','expense','expense_payment','payroll_accrual','payroll_payment','journal_reversal','payment_reversal','refund');await refundGate();expect(await close('2025-12',mar)).toMatchObject({locked:true});},timeout);
// Run before the existing orphan-producing probes: closing checks global reconciliation.
// differs from proposal = open policy, not a data problem
// actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
it.sequential('AC-10 '+proposal+': Part 172 — closed February family_credit and receivable cumulative balances remain stable after January reopens',async()=>{
 const f=await family('+12025550172'),source=(await invoice(f)).id,target=(await invoice(f,'USD',true,'2026-02-01','2026-03-01')).id,p=await pay(f,source,1000);
 const n=await note(source,200);expect(n).toMatchObject({debt_reduction:0,credit_amount:200});
 const credit=await readFamilyCredit(c(),{family_id:f,currency:'USD'});expect(credit.balance).toBe(200);expect(credit.lots).toHaveLength(1);
 const lot=credit.lots[0]!,a=await stmt('SELECT id FROM payment_allocations WHERE payment_id=?1 AND invoice_id=?2',p.payment_id,source).first<{id:string}>();
 if(!a)throw Error('missing fictional allocation');
 const jan25=new Date('2026-01-25T12:00:00.000Z'),jan28=new Date('2026-01-28T12:00:00.000Z'),refundKey=key();
 const balances=async()=>{
  const r=await readLedgerReport(ctx(owner),{kind:'balances',currency:'USD',period_start:null,period_end:'2026-02-28',limit:100,after:null});
  expect(r.as_of).toBe('2026-02-28');expect(r.balanced).toBe(true);expect(r.next_cursor).toBeNull();
  const balance=(code:string)=>{const row=r.rows.find(x=>x.account_code===code);expect(row,'missing report account '+code).toBeDefined();return row!.debit_balance;};
  return {family_credit:balance('family_credit'),receivable:balance('receivable')};
 };
 const lock=(period:string)=>readPeriodState(ctx(owner),period);
 try{
  expect(await close('2026-01')).toMatchObject({locked:true});expect(await close('2026-02')).toMatchObject({locked:true});
  const baseline=await balances();expect(baseline).toEqual({family_credit:-200,receivable:1000});
  expect(await changePeriodLock(ctx(owner),{period:'2026-01',action:'reopen',expected_version:1,expected_locked:true})).toMatchObject({locked:false});
  expect(await lock('2026-02')).toMatchObject({locked:true});
  // Proposed invariant only: late postings must not change the two selected
  // February cumulative account balances. Controlled atomic refusal also preserves them;
  // no particular blocking, deferral or snapshot mechanism is prescribed.
  const beforeRefund=await financial(),refund=await attempt(async()=>{
   const approval=await createRefundApproval(ctx(owner,env.DB,jan25),{payment_id:p.payment_id,amount:20,currency:'USD',reason_code:'service_cancelled',allocations:[{allocation_id:a.id,amount:20}],idempotency_key:refundKey,requester_user_id:'u_admin',credit_lot_id:lot.id});
   const afterApproval=await financial(),result=await attempt(()=>recordRefund(ctx(admin,env.DB,jan25),{approval_id:approval.approval_id,idempotency_key:refundKey}));
   if(!result.ok){expect(result.error.code).toBe('conflict');expect(result.error.message,'closed later period or cumulative-balance protection, not unrelated conflict').toMatch(/(?:\b(?:later|subsequent|following)\b.*\b(?:closed|locked)\b.*\b(?:period|month)\b|\b(?:later|subsequent|following)\b.*\b(?:period|month)\b.*\b(?:closed|locked)\b|\b(?:closed|locked)\b.*\bcumulative\b|\bcumulative\b.*\b(?:closed|locked)\b)/i);expect(await financial()).toEqual(afterApproval);return null;}
   expect(await posted('refund',result.value.refund_id)).toHaveLength(1);return result.value;
  });
  if(!refund.ok){expect(refund.error.code).toBe('conflict');expect(refund.error.message,'closed later period or cumulative-balance protection, not unrelated conflict').toMatch(/(?:\b(?:later|subsequent|following)\b.*\b(?:closed|locked)\b.*\b(?:period|month)\b|\b(?:later|subsequent|following)\b.*\b(?:period|month)\b.*\b(?:closed|locked)\b|\b(?:closed|locked)\b.*\bcumulative\b|\bcumulative\b.*\b(?:closed|locked)\b)/i);expect(await financial()).toEqual(beforeRefund);}
  const afterRefund=await balances(),beforePayment=await financial();
  const payment=await attempt(()=>record(ctx(admin,env.DB,jan28),{...receipt(f,target,500),paid_at:jan28.toISOString()}));
  if(payment.ok)expect(await posted('payment',payment.value.payment_id)).toHaveLength(1);
  else{expect(payment.error.code).toBe('conflict');expect(payment.error.message,'closed later period or cumulative-balance protection, not unrelated conflict').toMatch(/(?:\b(?:later|subsequent|following)\b.*\b(?:closed|locked)\b.*\b(?:period|month)\b|\b(?:later|subsequent|following)\b.*\b(?:period|month)\b.*\b(?:closed|locked)\b|\b(?:closed|locked)\b.*\bcumulative\b|\bcumulative\b.*\b(?:closed|locked)\b)/i);expect(await financial()).toEqual(beforePayment);}
  expect(await lock('2026-01')).toMatchObject({locked:false});expect(await lock('2026-02')).toMatchObject({locked:true});
  const afterPayment=await balances();
  expect([afterRefund,afterPayment],'Part 172 proposed stability of closed February live cumulative balances').toEqual([baseline,baseline]);
 }finally{
  // Restore open periods for unrelated existing probes, after checking February
  // stayed closed throughout this scenario. Never disable database guards.
  for(const period of ['2026-01','2026-02']){const state=await lock(period);if(state.locked)await changePeriodLock(ctx(owner),{period,action:'reopen',expected_version:state.version,expected_locked:true});}
 }
},timeout);
// Run these observed controls after AC-10 (its report needs a clean cohort)
// and before the existing probes that can leave global reconciliation issues.
// AC-10 already used Jan/Feb lock versions: always read the current version.
async function observedPeriod(period:string,locked:boolean){
 const state=await readPeriodState(ctx(owner),period);
 expect(await changePeriodLock(ctx(owner),{period,action:locked?'close':'reopen',expected_version:state.version,expected_locked:state.locked})).toMatchObject({locked});
}
async function observedClosedJan(action:()=>Promise<void>){
 const period='2026-01';expect(await readPeriodState(ctx(owner),period)).toMatchObject({locked:false});
 try{await observedPeriod(period,true);await action();}
 finally{if((await readPeriodState(ctx(owner),period)).locked)await observedPeriod(period,false);}
}
async function observedRefundFixture(phone:string,managed:boolean,amount=100,creator:Principal=owner){
 const f=await family(phone),id=(await invoice(f,'USD',managed)).id,p=await pay(f,id,1000);
 expect(await posted('invoice',id)).toHaveLength(1);expect(await posted('payment',p.payment_id)).toHaveLength(1);
 const a=await stmt('SELECT id FROM payment_allocations WHERE payment_id=?1 AND invoice_id=?2',p.payment_id,id).first<{id:string}>();
 if(!a)throw Error('missing fictional allocation');
 const base={payment_id:p.payment_id,amount,currency:'USD',reason_code:'service_cancelled',allocations:[{allocation_id:a.id,amount}],idempotency_key:key(),requester_user_id:'u_admin'};
 let credit_lot_id:string|null=null;
 if(managed){
  const n=await note(id,200,'USD',creator);expect(n).toMatchObject({debt_reduction:0,credit_amount:200});
  const credit=await readFamilyCredit(c(),{family_id:f,currency:'USD'});expect(credit.balance).toBe(200);expect(credit.lots).toHaveLength(1);credit_lot_id=credit.lots[0]!.id;
 }
 const input=credit_lot_id?{...base,credit_lot_id}:base,approval=await createRefundApproval(ctx(owner,env.DB,jan),input);
 return {f,id,payment_id:p.payment_id,credit_lot_id,execute:{approval_id:approval.approval_id,idempotency_key:input.idempotency_key}};
}
const observedJan25=new Date('2026-01-25T12:00:00.000Z');
// OBSERVED control: green at head (engineer local run; also a relayed reviewer run).
// This pins the error message on a managed credit-note fixture; it does not isolate the any-refund-row guard from the other correction checks. See AC-17.
// actor split for D8 (creator != confirmer), decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement
it.sequential('AC-12 OBSERVED control: payment reversal after managed credit-lot refund is refused',async()=>{
 const v=await observedRefundFixture('+12025550182',true,100,owner),r=await recordRefund(ctx(admin,env.DB,observedJan25),v.execute);
 expect(await posted('refund',r.refund_id)).toHaveLength(1);expect(await readFamilyCredit(c(),{family_id:v.f,currency:'USD'})).toMatchObject({balance:100});
 expect(v.credit_lot_id).toBeTruthy();expect(await stmt('SELECT payment_id,credit_lot_id,amount FROM refunds WHERE id=?1',r.refund_id).first()).toEqual({payment_id:v.payment_id,credit_lot_id:v.credit_lot_id,amount:100});
 const err=await rejection(()=>reversePayment(ctx(admin,env.DB,observedJan25),{payment_id:v.payment_id,currency:'USD',mode:'cash_correction',reason_code:'correction',idempotency_key:key()}));
 expect(err.message).toContain('refunded payment cannot be reversed');
},timeout);
// OBSERVED control: green at head (engineer local run; also a relayed reviewer run).
// actor split for D8 (creator != confirmer), decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement
it.sequential('AC-13 OBSERVED control: closed January rejects direct legacy and credit-kind refunds',async()=>{
 const legacy=await observedRefundFixture('+12025550183',false),credit=await observedRefundFixture('+12025550184',true,100,owner);
 expect(legacy.credit_lot_id).toBeNull();expect(credit.credit_lot_id).toBeTruthy();
 expect(await stmt("SELECT active FROM financial_source_types WHERE code='refund'").first()).toEqual({active:1});
 await observedClosedJan(async()=>{
  const direct=await rejection(()=>recordRefund(ctx(admin,env.DB,observedJan25),legacy.execute));expect(direct.message).toContain('closed refund period requires authorized legacy deferral');
  const linked=await rejection(()=>recordRefund(ctx(admin,env.DB,observedJan25),credit.execute));expect(linked.message).toContain('correction accounting period locked');
 });
},timeout);
// OBSERVED control: green at head (engineer local run; also a relayed reviewer run).
it.sequential('AC-14 OBSERVED control: receipt with no open day up to the clock day is refused',async()=>{
 const f=await family('+12025550185'),id=(await invoice(f)).id;
 expect(await readInvoiceCredit(c(),id)).toMatchObject({outstanding:1000});
 await observedClosedJan(async()=>{
  // The next-open-period search is bounded by the simulated clock, not by
  // future unlocked calendar months. Both receipt and clock are in January.
  const err=await rejection(()=>record(ctx(admin,env.DB,observedJan25),{...receipt(f,id,100),paid_at:observedJan25.toISOString()}));
  expect(err.message).toContain('no eligible next open period within review limit');
 });
},timeout);
// OBSERVED control: green at head (engineer local run; also a relayed reviewer run).
// actor split for D8 (creator != confirmer), decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement
it.sequential('AC-15 OBSERVED control: expense and payroll payments reject closed dates but accept open dates',async()=>{
 const e=await expense(),p=await payroll(await teacher(),'USD',owner),expenseInput={expense_id:e,amount:100,currency:'USD'},payrollInput={payroll_id:p,amount:100,currency:'USD'};
 expect(await readExpense(c(),e)).toMatchObject({paid_amount:0,expense:{status:'confirmed'}});
 expect(await readPayroll(c(),p)).toMatchObject({paid_amount:0,payroll:{status:'confirmed'}});
 expect(await readPeriodState(ctx(owner),'2026-03')).toMatchObject({locked:false});
 await observedClosedJan(async()=>{
  const ee=await rejection(()=>recordExpensePayment(ctx(admin,env.DB,mar),{...expenseInput,payment_date:'2026-01-25',idempotency_key:key()}));expect(ee.message).toContain('expense payment period locked');
  const pe=await rejection(()=>recordPayrollPayment(ctx(admin,env.DB,mar),{...payrollInput,payment_date:'2026-01-25',idempotency_key:key()}));expect(pe.message).toContain('payroll payment period locked');
  const ep=await recordExpensePayment(ctx(admin,env.DB,mar),{...expenseInput,payment_date:'2026-03-02',idempotency_key:key()}),pp=await recordPayrollPayment(ctx(admin,env.DB,mar),{...payrollInput,payment_date:'2026-03-02',idempotency_key:key()});
  expect(await posted('expense_payment',ep.expense_payment_id)).toHaveLength(1);expect(await posted('payroll_payment',pp.payroll_payment_id)).toHaveLength(1);
  expect(await readExpense(ctx(admin,env.DB,mar),e)).toMatchObject({paid_amount:100,payment_status:'partial'});expect(await readPayroll(ctx(admin,env.DB,mar),p)).toMatchObject({paid_amount:100,payment_status:'partial'});
  expect(await readPeriodState(ctx(owner),'2026-01')).toMatchObject({locked:true});
 });
},timeout);
// OBSERVED control: green at head (engineer local run; also a relayed reviewer run).
it.sequential('AC-16 OBSERVED control: unpaid confirmed expense cannot be voided before its posting day even with no locked periods',async()=>{
 const e=await expense(),early=new Date('2026-01-01T12:00:00.000Z'),period='2025-12';
 expect(await readExpense(c(),e)).toMatchObject({paid_amount:0,expense:{status:'confirmed'}});
 const j=await stmt("SELECT posting_date FROM journal_entries WHERE source_type='expense' AND source_id=?1 AND status='posted'",e).first<{posting_date:string}>();
 expect(j?.posting_date).toBeTruthy();expect(j!.posting_date>'2026-01-01').toBe(true);
 // Temporarily reopen the unrelated December lock installed by beforeAll;
 // restore it for the unchanged AC-07 historical issuance probe.
 expect(await readPeriodState(ctx(owner),period)).toMatchObject({locked:true});
 try{
  await observedPeriod(period,false);expect((await stmt('SELECT period FROM ledger_effective_period_locks').all()).results).toEqual([]);
  // The 'period locked' wording is misleading here: this is the clock-day < posting-day guard, not an actual period lock.
  const err=await rejection(()=>voidExpense(ctx(admin,env.DB,early),{expense_id:e,expected_version:2,reason_code:'correction'}));
  expect(err.message).toContain('expense void period locked or unavailable');
 }finally{if(!(await readPeriodState(ctx(owner),period)).locked)await observedPeriod(period,true);}
},timeout);
// These observations are regression evidence only; owner decisions remain open.
// differs from proposal = open policy, not a data problem
// actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
// DECIDED under delegated owner authority (2026-11-28, voice note via Main; team analysis verified against this probe):
// re-applying reversal credit to the SAME paid invoice would settle the same 1000 twice (reversal restored the debt,
// the confirmed note zeroed it), so it must stay rejected. The credit is not stranded: it settles another due invoice
// or leaves through the approved refund path. This supersedes the Part 173 S2 proposal; the pin test below covers the decided path.
it.sequential('AC-11 DECIDED (delegated 2026-11-28, supersedes Part 173 S2 proposal): reversal credit on a paid invoice is not re-applied to the same invoice',async()=>{
 const f=await family('+12025550173'),id=(await invoice(f)).id,p=await pay(f,id,1000);
 expect(await stmt('SELECT status,total FROM invoices WHERE id=?1',id).first()).toEqual({status:'paid',total:1000});
 const draft=await createCreditNote(c(),{invoice_id:id,amount:1000,currency:'USD',reason_code:'correction',idempotency_key:key()});
 expect(await stmt('SELECT status FROM credit_note_history WHERE note_id=?1 ORDER BY version DESC LIMIT 1',draft.credit_note_id).first()).toEqual({status:'draft'});
 const reversal=await reversePayment(c(),{payment_id:p.payment_id,currency:'USD',mode:'to_credit',reason_code:'correction',idempotency_key:key()});
 expect(await posted('payment_reversal',reversal.payment_reversal_id)).toHaveLength(1);
 expect(reversal.credit_lot_id).toBeTruthy();
 const lotId=reversal.credit_lot_id!;
 expect(await readCreditOrigin(c(),lotId)).toMatchObject({lot:{balance:1000}});
 const confirmed=await confirmCreditNote(ctx(owner,env.DB,jan),draft.credit_note_id);expect(await posted('credit_note',confirmed.credit_note_id)).toHaveLength(1);
 const invoiceState=await stmt('SELECT status,total FROM invoices WHERE id=?1',id).first<{status:string;total:number}>();
 expect(invoiceState).not.toBeNull();
 const familyCredit=await readFamilyCredit(c(),{family_id:f,currency:'USD'}),remaining=familyCredit.lots.find(l=>l.id===lotId)?.balance??0;
 // This probe specifically exercises the paid-invoice/full-reversal-credit
 // scenario. If a later implementation changes that setup, fail explicitly
 // for review instead of silently passing without testing the application.
 expect(invoiceState?.status==='paid'&&familyCredit.balance>=1000&&remaining>=1000,'AC-11 scenario changed: expected paid invoice and at least 1000 family/reversal-lot credit before application; review the probe if the policy changes').toBe(true);
 {
  const before=await financial(),application=await attempt(()=>app(lotId,id,1000));
  if(!application.ok){expect(application.error.code).toBe('conflict');expect(application.error.message).toMatch(/credit or invoice balance exceeded|invoice.*paid|paid.*invoice/i);expect(await financial()).toEqual(before);}
  else{expect(await posted('credit_application',application.value.credit_application_id)).toHaveLength(1);expect(await readCreditOrigin(c(),lotId)).toMatchObject({lot:{balance:0}});}
  expect(application.ok,'DECIDED 2026-11-28: re-application to the same paid invoice must stay rejected (double settlement); the probe above pins the decided-correct outcome, not the superseded proposal').toBe(false);
 }
},timeout);
// DECIDED pin (delegated owner authority 2026-11-28): the reversal credit from the AC-11 scenario is not stranded —
// it settles ANOTHER due invoice of the same family and currency. Fake data only.
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it.sequential('AC-11-pin DECIDED (delegated 2026-11-28): reversal credit settles another due invoice, never re-settles the paid one',async()=>{
 const f=await family('+12025550174'),first=(await invoice(f)).id,p=await pay(f,first,1000);
 const draft=await createCreditNote(c(),{invoice_id:first,amount:1000,currency:'USD',reason_code:'correction',idempotency_key:key()});
 const reversal=await reversePayment(c(),{payment_id:p.payment_id,currency:'USD',mode:'to_credit',reason_code:'correction',idempotency_key:key()});
 const lotId=reversal.credit_lot_id!;
 await confirmCreditNote(ctx(owner,env.DB,jan),draft.credit_note_id);
 expect(await readCreditOrigin(c(),lotId)).toMatchObject({lot:{balance:1000}});
 const before=await financial(),blocked=await attempt(()=>app(lotId,first,1000));
 expect(blocked.ok,'re-application to the same paid invoice must be rejected (double settlement)').toBe(false);
 if(!blocked.ok){expect(blocked.error.code).toBe('conflict');expect(blocked.error.message).toMatch(/credit or invoice balance exceeded|invoice.*paid|paid.*invoice/i);}
 expect(await financial()).toEqual(before);
 const second=(await invoice(f,'USD',true,'2026-02-01','2026-03-01')).id,applied=await app(lotId,second,1000);
 expect(await posted('credit_application',applied.credit_application_id)).toHaveLength(1);
 expect(await readCreditOrigin(c(),lotId)).toMatchObject({lot:{balance:0}});
 expect(await readInvoiceCredit(c(),second)).toMatchObject({outstanding:0});
},timeout);
// OBSERVED control: green at head (engineer local run; also a relayed reviewer run).
// actor split for D8 (creator != confirmer), decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement
it.sequential('AC-17 OBSERVED control: a single minor-unit refund blocks reversal before allocation, note and period checks',async()=>{
 const legacy=await observedRefundFixture('+12025550187',false,1),managed=await observedRefundFixture('+12025550188',true,1,owner);
 const reverse=(payment_id:string,mode:'cash_correction'|'to_credit')=>reversePayment(ctx(admin,env.DB,observedJan25),{payment_id,currency:'USD',mode,reason_code:'correction',idempotency_key:key()});
 expect(await stmt('SELECT COUNT(*) AS n FROM credit_notes WHERE invoice_id=?1',legacy.id).first()).toEqual({n:0});
 expect(await stmt('SELECT COUNT(*) AS n FROM credit_notes WHERE invoice_id=?1',managed.id).first()).toEqual({n:1});
 for(const v of [legacy,managed]){
  expect(await stmt('SELECT COUNT(*) AS n FROM refunds WHERE payment_id=?1',v.payment_id).first()).toEqual({n:0});
  const beforeRefund=await rejection(()=>reverse(v.payment_id,'cash_correction'));expect(beforeRefund.message).toContain('payment allocation requires reviewed correction');
  const refund=await recordRefund(ctx(admin,env.DB,observedJan25),v.execute);
  expect(await posted('refund',refund.refund_id)).toHaveLength(1);
  expect((await stmt('SELECT amount,credit_lot_id FROM refunds WHERE payment_id=?1',v.payment_id).all()).results).toEqual([{amount:1,credit_lot_id:v.credit_lot_id}]);
  for(const mode of ['cash_correction','to_credit'] as const){const err=await rejection(()=>reverse(v.payment_id,mode));expect(err.message).toContain('refunded payment cannot be reversed');}
 }
 await observedClosedJan(async()=>{
  for(const v of [legacy,managed]){const err=await rejection(()=>reverse(v.payment_id,'cash_correction'));expect(err.message).toContain('refunded payment cannot be reversed');}
 });
},timeout);
// OBSERVED control: green at head (engineer local run; also a relayed reviewer run).
// actor split for D8 (creator != confirmer), decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement
it.sequential('AC-18 OBSERVED control: paid expense and payroll cannot be voided even with every period open',async()=>{
 const period='2025-12';expect(await readPeriodState(ctx(owner),period)).toMatchObject({locked:true});
 try{
  await observedPeriod(period,false);expect((await stmt('SELECT period FROM ledger_effective_period_locks').all()).results).toEqual([]);
  for(const amount of [1,1000]){
   const e=await expense(),p=await payroll(await teacher(),'USD',owner);
   const ep=await recordExpensePayment(c(),{expense_id:e,amount,currency:'USD',payment_date:day,idempotency_key:key()}),pp=await recordPayrollPayment(c(),{payroll_id:p,amount,currency:'USD',payment_date:day,idempotency_key:key()});
   expect(await posted('expense_payment',ep.expense_payment_id)).toHaveLength(1);expect(await posted('payroll_payment',pp.payroll_payment_id)).toHaveLength(1);
   expect(await readExpense(c(),e)).toMatchObject({paid_amount:amount,expense:{status:'confirmed'}});
   expect(await readPayroll(c(),p)).toMatchObject({paid_amount:amount,payroll:{status:'confirmed'}});
   expect((await stmt('SELECT period FROM ledger_effective_period_locks').all()).results).toEqual([]);
   const ee=await rejection(()=>expenseVoid(e));expect(ee.message).toContain('paid expense cannot be voided');
   const pe=await rejection(()=>salaryVoid(p));expect(pe.message).toContain('paid payroll cannot be voided');
  }
 }finally{if(!(await readPeriodState(ctx(owner),period)).locked)await observedPeriod(period,true);}
},timeout);
// AC-19 deliberately not added: AC-15 already pins both closed and open expense payment dates.
// differs from proposal = open policy, not a data problem
it.sequential('AC-20 '+proposal+': posting a same-family invoice in reopened January preserves closed March cumulative receivable',async()=>{
 const f=await family('+12025550190'),original=(await invoice(f,'USD',true,'2026-02-01','2026-03-01')).id;
 expect(await posted('invoice',original)).toHaveLength(1);
 // The harness posts at jan. This family has invoices only: no payments or
 // corrections. The report is currency-wide, so select only its invoice
 // source IDs from the actual returned receivable ledger lines.
 const balance=async()=>{
  const ids=new Set((await stmt('SELECT id FROM invoices WHERE family_id=?1',f).all<{id:string}>()).results.map(r=>r.id));
  const r=await readLedgerReport(ctx(owner),{kind:'balances',currency:'USD',period_start:null,period_end:'2026-03-31',limit:100,after:null});
  expect(r.as_of).toBe('2026-03-31');expect(r.balanced).toBe(true);expect(r.next_cursor).toBeNull();
  const lines=r.rows.filter(x=>x.account_code==='receivable').flatMap(x=>x.lines).filter(x=>x.source_type==='invoice'&&ids.has(x.source_id));
  expect(lines.some(x=>x.source_id===original)).toBe(true);
  return lines.reduce((total,x)=>total+x.debit-x.credit,0);
 };
 try{
  await observedPeriod('2026-01',true);await observedPeriod('2026-03',true);
  const baseline=await balance();expect(baseline).toBe(1000);
  await observedPeriod('2026-01',false);
  expect(await readPeriodState(ctx(owner),'2026-01')).toMatchObject({locked:false});
  expect(await readPeriodState(ctx(owner),'2026-03')).toMatchObject({locked:true});
  const result=await attempt(()=>invoice(f,'USD',true,'2026-01-01','2026-02-01'));
  if(result.ok){expect(await posted('invoice',result.value.id)).toHaveLength(1);}
  else{expect(result.error.code).toBe('conflict');expect(result.error.message,'refusal must identify the closed later period or cumulative-balance protection, not a duplicate or generic conflict').toMatch(/(?:\b(?:later|subsequent|following)\b.*\b(?:closed|locked)\b.*\b(?:period|month)\b|\b(?:later|subsequent|following)\b.*\b(?:period|month)\b.*\b(?:closed|locked)\b|\b(?:closed|locked)\b.*\bcumulative\b|\bcumulative\b.*\b(?:closed|locked)\b)/i);}
  expect(await readPeriodState(ctx(owner),'2026-03')).toMatchObject({locked:true});
  // No specific remedy (refusal, deferral, snapshot) is chosen by this proposal.
  expect(await balance(),'AC-20 proposed same-family cumulative stability through closed March').toBe(baseline);
 }finally{
  for(const period of ['2026-01','2026-03'])if((await readPeriodState(ctx(owner),period)).locked)await observedPeriod(period,false);
 }
},timeout);
// Historical refund-kind payment fixture only: same local D1 schema as the existing
// legacy tests, no allocation or journal, no trigger bypass. Remove only the row
// inserted here so its global reconciliation issue cannot contaminate later pins.
async function withLegacyRefundRow(family_id:string,action:(id:string)=>Promise<void>){
 const id=ulid(),hash=key().replace(/-/g,'')+key().replace(/-/g,'');
 await run("INSERT INTO payments(id,family_id,kind,amount,currency,paid_at,idempotency_key_hash,request_hash,created_at,updated_at) VALUES(?1,?2,'refund',1,'USD',?3,?4,?4,?3,?3)",id,family_id,at,hash);
 try{
  expect(await stmt('SELECT family_id,kind,amount FROM payments WHERE id=?1',id).first()).toEqual({family_id,kind:'refund',amount:1});
  expect(await posted('payment',id)).toHaveLength(0);
  await action(id);
 }finally{
  expect(await stmt('SELECT COUNT(*) AS n FROM payment_allocations WHERE payment_id=?1',id).first()).toEqual({n:0});
  expect(await posted('payment',id)).toHaveLength(0);
  await run("DELETE FROM payments WHERE id=?1 AND family_id=?2 AND kind='refund'",id,family_id);
  expect(await stmt('SELECT id FROM payments WHERE id=?1',id).first()).toBeNull();
 }
}
// OBSERVED control (Parts 207/220/242): green at head (engineer local run; also a relayed reviewer run).
// Own-family-only holds without a merge. After a real merge the refund-kind row/lineage blocks the target family too (Part 242 [run]); this existing probe does not exercise that merge.
it.sequential('AC-21 OBSERVED control: without a merge, legacy refund-kind payment blocks refunds only in its own family',async()=>{
 const same=await refundInput('+12025550191',false),other=await refundInput('+12025550192',false);
 const familyOf=async(payment_id:string)=>{const p=await stmt('SELECT family_id FROM payments WHERE id=?1',payment_id).first<{family_id:string}>();if(!p)throw Error('missing fictional payment');return p.family_id;};
 const own=await familyOf(same.payment_id),foreign=await familyOf(other.payment_id);expect(own).not.toBe(foreign);
 const execute=async(input:Awaited<ReturnType<typeof refundInput>>)=>{
  const a=await createRefundApproval(ctx(owner),input),r=await recordRefund(ctx(),{approval_id:a.approval_id,idempotency_key:input.idempotency_key});
  expect(await posted('refund',r.refund_id)).toHaveLength(1);
  expect(await stmt('SELECT payment_id,amount,credit_lot_id FROM refunds WHERE id=?1',r.refund_id).first()).toEqual({payment_id:input.payment_id,amount:input.amount,credit_lot_id:null});
 };
 await withLegacyRefundRow(own,async()=>{
  await execute(other);
  const err=await rejection(()=>createRefundApproval(ctx(owner),same));expect(err.message).toContain('refund approval conflicts with existing records');
 });
 // Same unchanged request succeeds once the unrelated historical row in its
 // own family is removed; this isolates the family-scoped refusal.
 await execute(same);
},timeout);
// OBSERVED control (Part 207): green at head (engineer local run; also a relayed reviewer run).
it.sequential('AC-22 OBSERVED control: a legacy refund-kind payment row prevents owner period close',async()=>{
 const f=await family('+12025550193'),period='2026-03';
 expect(await readPeriodState(ctx(owner),period)).toMatchObject({locked:false});
 // Positive control before inserting the historical row, to distinguish this
 // specific global reconciliation issue from unrelated earlier fixtures.
 await observedPeriod(period,true);await observedPeriod(period,false);
 await withLegacyRefundRow(f,async(id)=>{
  const issue=await stmt("SELECT source_id,issue FROM ledger_legacy_issues WHERE source_type='payment' AND source_id=?1 AND issue='invalid_source'",id).first();
  expect(issue).toEqual({source_id:id,issue:'invalid_source'});
  const state=await readPeriodState(ctx(owner),period);
  const err=await rejection(()=>changePeriodLock(ctx(owner),{period,action:'close',expected_version:state.version,expected_locked:false}));
  expect(err.message).toContain('ledger reconciliation required before close');expect(await readPeriodState(ctx(owner),period)).toEqual(state);
 });
 try{await observedPeriod(period,true);}finally{if((await readPeriodState(ctx(owner),period)).locked)await observedPeriod(period,false);}
},timeout);
// OBSERVED control (Part 204): green at head (engineer local run; also a relayed reviewer run).
it.sequential('AC-23 OBSERVED control: managed invoice confirmation with a clock in closed January is refused',async()=>{
 const f=await family('+12025550194'),prior=(await invoice(f,'USD',true,'2026-02-01','2026-03-01')).id;
 const line=await stmt('SELECT subscription_id FROM invoice_lines WHERE invoice_id=?1',prior).first<{subscription_id:string}>();if(!line)throw Error('missing fictional invoice line');
 const discount={mode:'amount',value:0},draft=await createInvoiceDraft(c(),{family_id:f,period_start:'2026-01-01',period_end:'2026-02-01',due_date:'2026-01-01',currency:'USD',discount,lines:[{subscription_id:line.subscription_id,currency:'USD',amount:1000,discount}]});
 expect(await stmt('SELECT status FROM invoice_draft_state WHERE draft_id=?1',draft.draft_id).first()).toEqual({status:'draft'});
 expect(await stmt("SELECT COUNT(*) AS n FROM invoices WHERE family_id=?1 AND period_start='2026-01-01' AND period_end='2026-02-01'",f).first()).toEqual({n:0});
 await observedClosedJan(async()=>{
  // Generic conflict also covers duplicate causes; this pins the message,
  // not proof that the closed-period cause is isolated from duplicate causes.
  const err=await rejection(()=>confirmInvoiceDraft(c(),{draft_id:draft.draft_id}));expect(err.message).toContain('invoice confirmation conflicts with existing records');
  expect(await stmt('SELECT status FROM invoice_draft_state WHERE draft_id=?1',draft.draft_id).first()).toEqual({status:'draft'});
 });
 const confirmed=await confirmInvoiceDraft(c(),{draft_id:draft.draft_id});expect(await posted('invoice',confirmed.invoice_id)).toHaveLength(1);
},timeout);
// differs from proposal = open policy, not a data problem (Part 208)
// actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
it.sequential('AC-24 '+proposal+': partly credited invoice is not proposed overdue based on status alone',async()=>{
 const f=await family('+12025550195'),id=(await invoice(f)).id,settings=await readOverdueSettings(env.DB);
 const item=async()=>{const i=await stmt('SELECT id,due_date,status,total FROM invoices WHERE id=?1',id).first<{id:string;due_date:string;status:string;total:number}>();if(!i)throw Error('missing fictional invoice');expect(i.total).toBe(1000);return {id:i.id,due_date:i.due_date,status:i.status,recorded_markers:[] as const};};
 const initial=await item();expect(initial.status).toBe('open');
 expect(planOverdueMarkers([initial],mar,settings).markers).toEqual([expect.objectContaining({item_id:id,marker:'overdue'})]);
 const n=await note(id,400);expect(n).toMatchObject({debt_reduction:400,credit_amount:0});expect(await posted('credit_note',n.credit_note_id)).toHaveLength(1);
 expect(await readInvoiceCredit(c(),id)).toMatchObject({outstanding:600});
 const credited=await item();expect(credited.status).toBe('partial');
 // The current pure planner receives status, due date and recorded markers,
 // not credit-note facts or net outstanding. Suppression of this proposal
 // pending credit-aware review is open policy, not a claim the balance is zero.
 const before=await financial(),plan=planOverdueMarkers([credited],mar,settings);
 expect(await financial()).toEqual(before);
 expect(plan.markers.filter(m=>m.item_id===id&&m.marker==='overdue'),'Part 208 proposal: do not propose overdue from status alone after partial credit').toEqual([]);
},timeout);
// Real local merge request + existing dispatcher via the families harness.
// [run] relayed reviewer Parts 247/251; not a true parallel merge or a delayed-handler window.
async function contractMerge(source:string,target:string){
 const stamp=async(id:string)=>{const r=await stmt('SELECT updated_at FROM families WHERE id=?1',id).first<{updated_at:string}>();if(!r)throw Error('missing fictional family');return r.updated_at;};
 const result=await req('POST','/families/'+target+'/merge','admin',{source_family_id:source,expected_updated_at:await stamp(target),source_expected_updated_at:await stamp(source)});
 expect(result.status).toBe(200);expect(await stmt('SELECT merged_into_id FROM families WHERE id=?1',source).first()).toEqual({merged_into_id:target});
 const event=await stmt("SELECT id,status FROM events WHERE name='family.merged' AND json_extract(payload_json,'$.sourceFamilyId')=?1 AND json_extract(payload_json,'$.targetFamilyId')=?2",source,target).first<{id:string;status:string}>();
 expect(event?.status).toBe('done');expect(await stmt("SELECT handler FROM event_handlers_done WHERE event_id=?1 AND handler='billing.onFamilyMerged'",event!.id).first()).toEqual({handler:'billing.onFamilyMerged'});
}
// invoice() and receipt() already accept a currency (default USD) in the unchanged harness.
// TODO EGP twins: AC-25/26 EGP and AC-27 reversed EGP->USD credit direction; USD baseline green at head, EGP twins not run.
async function draftForPeriod(family_id:string,subscription_id:string,period_start:string,period_end:string,currency:Currency='USD'){
 const discount={mode:'amount',value:0};
 return createInvoiceDraft(c(),{family_id,period_start,period_end,due_date:period_start,currency,discount,lines:[{subscription_id,currency,amount:1000,discount}]});
}
const subscriptionOf=async(id:string)=>{const r=await stmt('SELECT subscription_id FROM invoice_lines WHERE invoice_id=?1',id).first<{subscription_id:string}>();if(!r)throw Error('missing fictional invoice line');return r.subscription_id;};
// OBSERVED control [run] Part 251: green at head (engineer local run; also a relayed reviewer run); modelled, not D1.
it.sequential('AC-25 OBSERVED control: modelled, not D1 — same-period draft collision after merge leaves loser draft open',async()=>{
 const source=await family('+12025550125'),target=await family('+12025550126');
 const si=(await invoice(source,'USD',true,'2026-02-01','2026-03-01')).id,ti=(await invoice(target,'USD',true,'2026-03-01','2026-04-01')).id;
 const loser=await draftForPeriod(source,await subscriptionOf(si),'2026-01-01','2026-02-01'),winner=await draftForPeriod(target,await subscriptionOf(ti),'2026-01-01','2026-02-01');
 await contractMerge(source,target);
 const w=await confirmInvoiceDraft(c(),{draft_id:winner.draft_id});expect(await posted('invoice',w.invoice_id)).toHaveLength(1);
 const err=await rejection(()=>confirmInvoiceDraft(c(),{draft_id:loser.draft_id}));expect(err.message).toContain('invoice period already issued');
 expect(await stmt('SELECT d.family_id,h.status FROM invoice_drafts d JOIN invoice_draft_state h ON h.draft_id=d.id WHERE d.id=?1',loser.draft_id).first()).toEqual({family_id:target,status:'draft'});
 expect(await stmt("SELECT COUNT(*) AS n FROM invoices WHERE family_id=?1 AND period_start='2026-01-01' AND period_end='2026-02-01'",target).first()).toEqual({n:1});
},timeout);
// OBSERVED control [run] Parts 247/256: green at head (engineer local run; also a relayed reviewer run); modelled, not D1.
it.sequential('AC-26 OBSERVED control: modelled, not D1 — post-move reversal (not merge window) uses target family when January is open and refuses when closed',async()=>{
 const fixture=async(s:string,t:string)=>{
  const source=await family(s),target=await family(t),id=(await invoice(source)).id,p=await pay(source,id,400);
  await contractMerge(source,target);
  expect(await stmt('SELECT family_id FROM payments WHERE id=?1',p.payment_id).first()).toEqual({family_id:target});
  expect(await stmt('SELECT family_id FROM invoices WHERE id=?1',id).first()).toEqual({family_id:target});
  return {target,id,payment_id:p.payment_id};
 };
 const open=await fixture('+12025550127','+12025550128'),closed=await fixture('+12025550129','+12025550130');
 const reverse=(payment_id:string)=>reversePayment(c(),{payment_id,currency:'USD',mode:'to_credit',reason_code:'correction',idempotency_key:key()});
 const r=await reverse(open.payment_id);expect(await posted('payment_reversal',r.payment_reversal_id)).toHaveLength(1);
 expect(r.credit_lot_id).toBeTruthy();expect(await readFamilyCredit(c(),{family_id:open.target,currency:'USD'})).toMatchObject({balance:400,lots:[{id:r.credit_lot_id,balance:400}]});
 expect(await readInvoiceCredit(c(),open.id)).toMatchObject({outstanding:1000});
 await observedClosedJan(async()=>{const err=await rejection(()=>reverse(closed.payment_id));expect(err.message).toContain('original payment period locked or unavailable');});
},timeout);
// PROPOSAL, green control: green at head (engineer local run; also a relayed reviewer run); modelled, not D1. Current behaviour matches the proposal; owner decision remains open.
// actor split for D8 (creator != confirmer), decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement
it.sequential('AC-27 PROPOSAL, green control: current behaviour matches the proposal — modelled, not D1 — mixed currency duplicate receipts and cross-currency credit application',async()=>{
 const f=await family('+12025550131'),usd=(await invoice(f)).id,egp=(await invoice(f,'EGP',true,'2026-02-01','2026-03-01')).id;
 const u={...receipt(f,usd,1000,'USD'),paid_at:at,txn_ref:key()},e={...receipt(f,egp,100,'EGP'),paid_at:at,txn_ref:key()};
 const pu=await record(c(),u),pe=await record(c(),e);expect(pu.payment_id).not.toBe(pe.payment_id);
 const before=await financial();expect(await record(c(),u)).toEqual(pu);expect(await record(c(),e)).toEqual(pe);expect(await financial()).toEqual(before);
 const dupKey=await rejection(()=>record(c(),{...e,idempotency_key:u.idempotency_key}));expect(dupKey.message).toContain('idempotency key already used for a different payment');
 const dupRef=await rejection(()=>record(c(),{...e,idempotency_key:key(),txn_ref:u.txn_ref}));expect(dupRef.message).toContain('payment conflicts with existing records');
 const n=await note(usd,200,'USD',owner);expect(n).toMatchObject({debt_reduction:0,credit_amount:200});
 const credit=await readFamilyCredit(c(),{family_id:f,currency:'USD'});expect(credit.balance).toBe(200);expect(credit.lots).toHaveLength(1);
 const lot=credit.lots[0]!.id;
 for(const currency of ['USD','EGP']){const err=await rejection(()=>applyCredit(c(),{origin_id:lot,invoice_id:egp,amount:100,currency,idempotency_key:key()}));expect(err.message).toContain('credit or invoice unavailable');}
 expect(await readInvoiceCredit(c(),egp)).toMatchObject({outstanding:900});expect(await readCreditOrigin(c(),lot)).toMatchObject({lot:{balance:200}});
},timeout);
// Existing demo tables and real dispatcher; scoped event IDs avoid draining
// unrelated accounting events into a synthetic runtime.
const contractOutbox=(onCreated:EventHandler<'family.created'>)=>buildRuntime([demo,{...listener,def:{...listener.def,emits:['family.created']},handlers:{onCreated}}]);
async function contractEvent(){
 const tx=new TxImpl({db:env.DB,module:demo.def,actor:'user:u_admin',now:()=>mar}),id=tx.emit('family.created',{familyId:ulid()});await tx.commit();return id;
}
const contractEffect=(event_id:string)=>stmt('SELECT COUNT(*) AS n FROM demo_effects WHERE event_id=?1',event_id).first();
const contractEventState=(id:string)=>stmt('SELECT status,attempts FROM events WHERE id=?1',id).first();
const contractAlert=()=>stmt('SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key=?1','event_failed:handler_failure:2026-03-10').first();
// Part 239 previously expected one alert per event; grouped daily alert is a new proposal, not run.
it.sequential('AC-28 control: modelled, not D1 — two failing events do not block a successful chain and share one daily alert',async()=>{
 await setupDemoTables();const a=await contractEvent(),b=await contractEvent(),root=await contractEvent(),calls=new Map<string,number>();let child:string|null=null;
 const rt=contractOutbox(async(event,h)=>{
  calls.set(event.id,(calls.get(event.id)??0)+1);
  if(event.id===a||event.id===b)throw Error('fictional handler failure');
  h.tx.run('INSERT INTO demo_effects(id,event_id) VALUES(?1,?2)',[ulid(),event.id],{entity:'demo_effects',entityId:event.id,action:'create'});
  if(event.id===root)child=h.tx.emit('family.created',{familyId:ulid()});
 });
 for(let i=1;i<=MAX_EVENT_ATTEMPTS;i++){
  const clock=new Date(mar.getTime()+[5,10,20,40,80][i-1]!*60_000);
  for(const id of [a,b])expect(await dispatchEvent(env,rt,id,clock)).toBe(i===MAX_EVENT_ATTEMPTS?'failed':'retry');
  if(i===1){expect(await dispatchEvent(env,rt,root,clock)).toBe('done');expect(child).toBeTruthy();expect(await contractEventState(child!)).toMatchObject({status:'done'});}
 }
 for(const id of [a,b]){expect(await contractEventState(id)).toEqual({status:'failed',attempts:MAX_EVENT_ATTEMPTS});expect(calls.get(id)).toBe(MAX_EVENT_ATTEMPTS);expect(await contractEffect(id)).toEqual({n:0});expect(await dispatchEvent(env,rt,id,new Date(mar.getTime()+85*60_000))).toBe('skipped');}
 expect(await contractAlert()).toEqual({n:1});
 for(const id of [root,child!]){expect(await contractEffect(id)).toEqual({n:1});expect(await contractEventState(id)).toEqual({status:'done',attempts:0});expect(calls.get(id)).toBe(1);}
},timeout);
// PROPOSAL, green control [modeled]: green at head (engineer local run; also a relayed reviewer run). Part 254 describes stale close/reopen writers, not this invoice case.
// Six staged payments share the same invoice snapshot; commits are sequential, modelled, not D1.
it.sequential('AC-29 PROPOSAL, green control: current behaviour matches the proposal — modelled, not D1 — six stale writers on one invoice commit once and losers receive retriable conflicts',async()=>{
 const f=await family('+12025550132'),id=(await invoice(f)).id;
 const writers=await Promise.all(Array.from({length:6},async()=>{
  const context=c(),input={...receipt(f,id,100),currency:'USD' as const,paid_at:at,txn_ref:null};
  const planned=await planPayment(context,input,await paymentIdentity(input));return {context,input,planned};
 }));
 expect(await readInvoiceCredit(c(),id)).toMatchObject({outstanding:1000});expect(await stmt('SELECT COUNT(*) AS n FROM payments WHERE family_id=?1',f).first()).toEqual({n:0});
 await writers[0]!.context.tx.commit();
 for(const w of writers.slice(1)){const err=await rejection(()=>w.context.tx.commit());expect(err.message).toContain('record changed since you loaded it; reload');}
 expect(await stmt('SELECT COUNT(*) AS n FROM payments WHERE family_id=?1',f).first()).toEqual({n:1});expect(await readInvoiceCredit(c(),id)).toMatchObject({outstanding:900});
 expect(await posted('payment',writers[0]!.planned.payment_id)).toHaveLength(1);
 // A fresh read and retry (outside the six-stale-writer phase) is possible.
 const retried=await record(c(),{...writers[1]!.input,duplicate_ack:true});expect(await posted('payment',retried.payment_id)).toHaveLength(1);expect(await readInvoiceCredit(c(),id)).toMatchObject({outstanding:800});
},timeout);
// OBSERVED control [modeled] Parts 253/257: green at head (engineer local run; also a relayed reviewer run); modelled, not D1.
it.sequential('AC-30 OBSERVED control: modelled, not D1 — handler body runs twice after two-minute lease, DB effect once',async()=>{
 await setupDemoTables();const id=await contractEvent();expect(EVENT_LEASE_MS).toBe(120000);
 let entered!:()=>void,release!:()=>void,calls=0;
 const started=new Promise<void>(resolve=>{entered=resolve;}),gate=new Promise<void>(resolve=>{release=resolve;});
 const rt=contractOutbox(async(event,h)=>{
  calls++;h.tx.run('INSERT INTO demo_effects(id,event_id) VALUES(?1,?2)',[ulid(),event.id],{entity:'demo_effects',entityId:event.id,action:'create'});
  if(calls===1){entered();await gate;}
 });
 const first=dispatchEvent(env,rt,id,mar);
 try{
  await Promise.race([started,first.then(()=>{throw Error('first handler did not reach gate');})]);
  expect(await dispatchEvent(env,rt,id,new Date(mar.getTime()+EVENT_LEASE_MS-1))).toBe('skipped');
  expect(await dispatchEvent(env,rt,id,new Date(mar.getTime()+EVENT_LEASE_MS+1))).toBe('done');
  expect(calls).toBe(2);expect(await contractEffect(id)).toEqual({n:1});
 }finally{release();await first;}
 expect(await contractEffect(id)).toEqual({n:1});expect(await stmt('SELECT COUNT(*) AS n FROM event_handlers_done WHERE event_id=?1',id).first()).toEqual({n:1});
 expect(await contractEventState(id)).toMatchObject({status:'done'});
 // No real kill or clock wait. Part 257 [run] stale failure revival and
 // stranded billing rows are separate observations; not exercised here.
 // Approximate non-DB effect multiplication is [inferred], not measured.
},timeout);
// AC-31..35 green at head (engineer local run; also a relayed reviewer run): non-vacuous loops of 0, -1, 10.5 and 2**53+2 across the covered entry points assert validation message text and unchanged snapshot/audits/events; valid controls post one journal in AC-32..35, while AC-31 checks creation of a valid draft.
const invalidMinorAmounts=[0,-1,10.5,2**53+2] as const;
async function invalidMinor(action:()=>Promise<unknown>,message:string){
 const err=await rejection(action,['validation']);expect(err.message).toContain(message);
}
// Covers both legacy issuance and managed draft creation.
it.sequential('AC-31 PROPOSAL, green control: current behaviour matches the proposal — invoice creation refuses invalid minor-unit amounts atomically',async()=>{
 const f=await family('+12025550133'),original=(await invoice(f)).id,subscription_id=await subscriptionOf(original),discount={mode:'amount',value:0};
 const header={family_id:f,period_start:'2026-02-01',period_end:'2026-03-01',due_date:'2026-02-01',currency:'USD'};
 for(const amount of invalidMinorAmounts){
  await invalidMinor(()=>issueInvoice(c(),{...header,subtotal:amount,discount_total:0,total:amount,idempotency_key:key(),lines:[{subscription_id,currency:'USD',amount,discount_amount:0}]}),'invalid invoice amount in minor units');
  await invalidMinor(()=>createInvoiceDraft(c(),{...header,discount,lines:[{subscription_id,currency:'USD',amount,discount}]}),'invalid invoice minor amount');
 }
 const valid=await createInvoiceDraft(c(),{...header,discount,lines:[{subscription_id,currency:'USD',amount:1000,discount}]});
 expect(await stmt('SELECT status FROM invoice_draft_state WHERE draft_id=?1',valid.draft_id).first()).toEqual({status:'draft'});
},timeout);
// Payment total and allocation fields are checked separately.
it.sequential('AC-32 PROPOSAL, green control: current behaviour matches the proposal — payment recording refuses invalid minor-unit amounts atomically',async()=>{
 const f=await family('+12025550134'),id=(await invoice(f)).id;
 for(const amount of invalidMinorAmounts){
  await invalidMinor(()=>record(c(),{...receipt(f,id,amount),paid_at:at}),'amount must be a positive integer in minor units');
  await invalidMinor(()=>record(c(),{...receipt(f,id,100),paid_at:at,allocations:[{invoice_id:id,amount}]}),'amount must be a positive integer in minor units');
 }
 expect(await readInvoiceCredit(c(),id)).toMatchObject({outstanding:1000});
 const valid=await pay(f,id,100);expect(await posted('payment',valid.payment_id)).toHaveLength(1);
},timeout);
// Creation and settlement have independent entry points.
it.sequential('AC-33 PROPOSAL, green control: current behaviour matches the proposal — expense creation and payment refuse invalid minor-unit amounts atomically',async()=>{
 const id=await expense();
 for(const amount of invalidMinorAmounts){
  await invalidMinor(()=>createExpense(c(),{expense:{category_code:'software',currency:'USD',amount,expense_date:day,payee_label:'software_provider',description:'software_subscription',receipt_ref:null},idempotency_key:key()}),'positive integer minor units required');
  await invalidMinor(()=>recordExpensePayment(c(),{expense_id:id,amount,currency:'USD',payment_date:day,idempotency_key:key()}),'positive integer minor units required');
 }
 expect(await readExpense(c(),id)).toMatchObject({paid_amount:0});
 const valid=await recordExpensePayment(c(),{expense_id:id,amount:100,currency:'USD',payment_date:day,idempotency_key:key()});expect(await posted('expense_payment',valid.expense_payment_id)).toHaveLength(1);
},timeout);
// Creation and settlement have independent entry points.
// actor split for D8 (creator != confirmer), decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement
it.sequential('AC-34 PROPOSAL, green control: current behaviour matches the proposal — payroll creation and payment refuse invalid minor-unit amounts atomically',async()=>{
 const t=await teacher(),id=await payroll(t,'USD',owner),draftTeacher=await teacher();
 for(const amount of invalidMinorAmounts){
  await invalidMinor(()=>createPayroll(c(),{payroll:{category_code:'teacher_pay',currency:'USD',amount,period_start:'2026-01-01',period_end:day,teacher_id:draftTeacher},idempotency_key:key()}),'positive integer minor units required');
  await invalidMinor(()=>recordPayrollPayment(c(),{payroll_id:id,amount,currency:'USD',payment_date:day,idempotency_key:key()}),'positive integer minor units required');
 }
 expect(await readPayroll(c(),id)).toMatchObject({paid_amount:0});
 const valid=await recordPayrollPayment(c(),{payroll_id:id,amount:100,currency:'USD',payment_date:day,idempotency_key:key()});expect(await posted('payroll_payment',valid.payroll_payment_id)).toHaveLength(1);
},timeout);
// recordRefund takes only approval ID and key;
// amount validation belongs to createRefundApproval, not a fabricated record input.
it.sequential('AC-35 PROPOSAL, green control: current behaviour matches the proposal — refund request refuses invalid minor-unit amounts atomically',async()=>{
 const input=await refundInput('+12025550135',false);
 for(const amount of invalidMinorAmounts){
  await invalidMinor(()=>createRefundApproval(ctx(owner),{...input,amount,allocations:input.allocations.map(a=>({...a,amount})),idempotency_key:key()}),'positive integer minor units required');
  await invalidMinor(()=>createRefundApproval(ctx(owner),{...input,allocations:input.allocations.map(a=>({...a,amount})),idempotency_key:key()}),'positive integer minor units required');
 }
 const a=await createRefundApproval(ctx(owner),input),valid=await recordRefund(ctx(),{approval_id:a.approval_id,idempotency_key:input.idempotency_key});expect(await posted('refund',valid.refund_id)).toHaveLength(1);
},timeout);
// differs from proposal = open policy, not a data problem
// actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
it.sequential('AC-01 '+proposal+': distinguish excess invoice balance from excess credit lot balance',async()=>{
 const {f,lot}=await creditFixture('+12025550101'),id=(await invoice(f,'USD',true,'2026-02-01','2026-03-01')).id;
 expect(await readInvoiceCredit(c(),id)).toMatchObject({outstanding:1000});
 const lotError=await rejection(()=>app(lot,id,301));expect(lotError.message).toMatch(/(?:credit|lot).*(?:balance|exceed)|(?:balance|exceed).*(?:credit|lot)/i); // 301 > lot 300, <= invoice 1000
 await pay(f,id,800);expect(await readInvoiceCredit(c(),id)).toMatchObject({outstanding:200});
 expect(await readCreditOrigin(c(),lot)).toMatchObject({lot:{balance:300}});
 const invoiceError=await rejection(()=>app(lot,id,201));expect(invoiceError.message).toMatch(/invoice.*(?:balance|exceed)|(?:balance|exceed).*invoice/i); // 201 > invoice 200, <= lot 300
 // Only distinct error signatures are proposed here; correctness of the message text is not asserted.
 expect(signature(invoiceError),'different proposed error for each independently exceeded balance').not.toBe(signature(lotError));
},timeout);
// differs from proposal = open policy, not a data problem
// actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
it.sequential('AC-02 '+proposal+': a paid invoice has a distinct credit-application rejection',async()=>{
 const {f,lot}=await creditFixture('+12025550102'),id=(await invoice(f,'USD',true,'2026-02-01','2026-03-01')).id;
 const generic=await rejection(()=>app(lot,id,301));expect(generic.message).toMatch(/(?:credit|lot).*(?:balance|exceed)|(?:balance|exceed).*(?:credit|lot)/i);await pay(f,id,1000);
 expect(await stmt('SELECT status FROM invoices WHERE id=?1',id).first()).toEqual({status:'paid'});
 expect(await readInvoiceCredit(c(),id)).toMatchObject({outstanding:0});expect(await readCreditOrigin(c(),lot)).toMatchObject({lot:{balance:300}});
 // Only distinct error signatures are proposed here; correctness of the message text is not asserted.
 const paid=await rejection(()=>app(lot,id,1));expect(paid.message).toMatch(/paid|invoice.*balance|balance.*invoice/i);expect(signature(paid)).not.toBe(signature(generic));
},timeout);
// OBSERVED control: prior scratch run; overlaps AC-18 intentionally, and additionally checks unpaid expense void.
// actor split for D8 (creator != confirmer), decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement
it.sequential('AC-03 OBSERVED control: partially or fully paid expense/payroll cannot be voided; unpaid expense control',async()=>{
 for(const amount of [400,1000]){
  const e=await expense();await recordExpensePayment(c(),{expense_id:e,amount,currency:'USD',payment_date:day,idempotency_key:key()});
  expect(await readExpense(c(),e)).toMatchObject({paid_amount:amount,payment_status:amount===1000?'paid':'partial'});
  const err=await rejection(()=>expenseVoid(e));expect(err.message).toMatch(/paid expense cannot be voided/i);
  const p=await payroll(await teacher(),'USD',owner);await recordPayrollPayment(c(),{payroll_id:p,amount,currency:'USD',payment_date:day,idempotency_key:key()});
  expect(await readPayroll(c(),p)).toMatchObject({paid_amount:amount,payment_status:amount===1000?'paid':'partial'});
  const pe=await rejection(()=>salaryVoid(p));expect(pe.message).toMatch(/paid payroll cannot be voided/i);
 }
 const unpaid=await expense();expect(await readExpense(c(),unpaid)).toMatchObject({paid_amount:0,expense:{status:'confirmed'}});
 const v=await expenseVoid(unpaid);expect(v.journal_id).toBeTruthy();expect(await readExpense(c(),unpaid)).toMatchObject({expense:{status:'voided'}});
},timeout);
// differs from proposal = open policy, not a data problem
// actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
it.sequential('AC-04 '+proposal+': teacher can read only own payroll via current service boundary',async()=>{
 const t=await linkedTeacher('u_teacher'),other=await linkedTeacher('u_teacher2'),id=await payroll(t),otherId=await payroll(other);
 expect(await readPayroll(c(),id)).toMatchObject({payroll:{teacher_id:t,amount:1000}});
 expect(await readPayroll(c(),otherId)).toMatchObject({payroll:{teacher_id:other,amount:1000}});
 // Run both negative controls before the expected-red own-read assertions.
 // Only authorization/not-found denials count; no generic conflict or runtime exception qualifies.
 await rejection(async()=>readPayroll(teacherCtx('u_teacher2'),id),['forbidden','not_found']);
 await rejection(async()=>readPayroll(teacherCtx('u_teacher'),otherId),['forbidden','not_found']);
 // Currently the original billing.recordPayment authorization may reject the
 // teacher before readPayroll/ledgerAuth. This is a boundary probe, not proof
 // of a working teacher endpoint or service-level row filtering.
 const own=await attempt(async()=>readPayroll(teacherCtx('u_teacher'),id)),otherOwn=await attempt(async()=>readPayroll(teacherCtx('u_teacher2'),otherId));
 const result=accepted(own,'proposed own-payroll read is unavailable at the current accounting boundary');
 expect(result).toMatchObject({payroll:{teacher_id:t,amount:1000}});
 expect(accepted(otherOwn,'proposed second teacher own-payroll read')).toMatchObject({payroll:{teacher_id:other,amount:1000}});
},timeout);
// differs from proposal = open policy, not a data problem
// actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
it.sequential('AC-05 '+proposal+': reviewed payment correction with a confirmed credit note',async()=>{
 const f=await family('+12025550105'),id=(await invoice(f)).id,p=await pay(f,id,400),n=await note(id,100);
 expect(n).toMatchObject({debt_reduction:100,credit_amount:0});
 expect(await readInvoiceCredit(c(),id)).toMatchObject({notes:[{id:n.credit_note_id}],outstanding:500});
 const payments=await rows('payments'),allocations=await rows('payment_allocations'),notes=await rows('credit_note_history');
 // Proposed successful reviewed correction contract, not approval of a particular
 // accounting algorithm. Existing service refuses with "requires reviewed correction".
 // No alternate service, correction order or review protocol is invented.
 const before=await financial(),result=await attempt(()=>reversePayment(c(),{payment_id:p.payment_id,currency:'USD',mode:'cash_correction',reason_code:'correction',idempotency_key:key()}));
 if(!result.ok){expect(result.error.code).toBe('conflict');expect(result.error.message).toContain('payment allocation requires reviewed correction');expect(await financial()).toEqual(before);}
 const r=accepted(result,'proposed reviewed correction not available for payment with confirmed credit note');
 expect(await rows('payments')).toEqual(payments);expect(await rows('payment_allocations')).toEqual(allocations);expect(await rows('credit_note_history')).toEqual(notes);
 expect(await stmt('SELECT id FROM payment_reversal_receipts WHERE id=?1',r.payment_reversal_id).first()).toEqual({id:r.payment_reversal_id});
 expect(await posted('payment_reversal',r.payment_reversal_id)).toHaveLength(1);
 expect(await stmt("SELECT id FROM audit_log WHERE entity='payment_reversals' AND entity_id=?1",r.payment_reversal_id).first()).not.toBeNull();
},timeout);
it.sequential('AC-05-control '+proposal+': ordinary payment reversal without credit note remains supported',async()=>{
 const f=await family('+12025550115'),id=(await invoice(f)).id,p=await pay(f,id,400);
 const r=await reversePayment(c(),{payment_id:p.payment_id,currency:'USD',mode:'cash_correction',reason_code:'correction',idempotency_key:key()});
 expect(await stmt('SELECT id FROM payment_reversal_receipts WHERE id=?1',r.payment_reversal_id).first()).toEqual({id:r.payment_reversal_id});
 expect(await posted('payment_reversal',r.payment_reversal_id)).toHaveLength(1);
 expect(await readInvoiceCredit(c(),id)).toMatchObject({outstanding:1000,notes:[]});
},timeout);
async function refundInput(phone:string,managed:boolean){
 const f=await family(phone),id=(await invoice(f,'USD',managed)).id,p=await record(ctx(),receipt(f,id,400));
 expect(await posted('payment',p.payment_id)).toHaveLength(1);
 const a=await stmt('SELECT id FROM payment_allocations WHERE payment_id=?1',p.payment_id).first<{id:string}>();if(!a)throw Error('missing fictional allocation');
 return {payment_id:p.payment_id,amount:100,currency:'USD',reason_code:'service_cancelled',allocations:[{allocation_id:a.id,amount:100}],idempotency_key:key(),requester_user_id:'u_admin'};
}
it.sequential('AC-06-control '+proposal+': managed unlinked refund is rejected; enabled legacy refund posts',async()=>{
 const managed=await refundInput('+12025550116',true);
 const denied=await rejection(()=>createRefundApproval(ctx(owner),managed));expect(denied.message).toMatch(/refund approval conflicts/);
 const legacy=await refundInput('+12025550117',false),approval=await createRefundApproval(ctx(owner),legacy);
 const r=await recordRefund(ctx(),{approval_id:approval.approval_id,idempotency_key:legacy.idempotency_key});
 expect(await posted('refund',r.refund_id)).toHaveLength(1);
},timeout);
// real data gap observed in scratch run: accepted with 0 posted journals
it.sequential('AC-06 '+proposal+': disabled refund source must reject atomically or synchronously post',async()=>{
 // Legacy invoices allow unlinked refunds; managed invoices require a credit lot.
 // Match the original accounting-review-2 legacy-refund fixture and clock.
 const input=await refundInput('+12025550106',false);
 const approval=accepted(await attempt(()=>createRefundApproval(ctx(owner),input)),'legacy refund approval fixture must succeed before testing disabled source');
 expect(await stmt('SELECT id FROM refund_approvals WHERE id=?1',approval.approval_id).first()).toEqual({id:approval.approval_id});
 await sourceActive('refund',false);
 try{
  expect(await stmt("SELECT active FROM financial_source_types WHERE code='refund'").first()).toEqual({active:0});
  const before=await financial(),result=await attempt(()=>recordRefund(ctx(),{approval_id:approval.approval_id,idempotency_key:input.idempotency_key}));
  if(!result.ok){expect(result.error.code).toBe('conflict');expect(result.error.message,'refusal must identify the disabled refund ledger source, not an unrelated conflict').toMatch(/^(?:correction ledger source disabled|refund ledger source disabled|refund source disabled)$/i);expect(await financial(),'controlled refusal must be atomic').toEqual(before);return;}
  const r=result.value;expect(await stmt('SELECT amount,currency FROM refunds WHERE id=?1',r.refund_id).first()).toEqual({amount:100,currency:'USD'});
  expect(await posted('refund',r.refund_id),'proposal unmet: accepted refund has no synchronous posted journal').toHaveLength(1);
 }finally{await sourceActive('refund',true);}
},timeout);
// differs from proposal = open policy, not a data problem
it.sequential('AC-08 '+proposal+': one invoice per currency for the same family and period',async()=>{
 const f=await family('+12025550108'),usd=(await invoice(f,'USD')).id;
 expect(await posted('invoice',usd)).toHaveLength(1);
 const result=await attempt(()=>invoice(f,'EGP'));if(!result.ok){expect(result.error.code).toBe('conflict');expect(result.error.message).toContain('invoice period already issued');expect((await stmt('SELECT id FROM invoices WHERE family_id=?1',f).all()).results).toEqual([{id:usd}]);}
 const egp=accepted(result,'proposed separate currency invoice not available for the same family and period').id;
 expect(egp).not.toBe(usd);expect(await posted('invoice',egp)).toHaveLength(1);
 expect((await stmt("SELECT currency,total FROM invoices WHERE family_id=?1 AND period_start='2026-01-01' AND period_end='2026-02-01' ORDER BY currency",f).all()).results).toEqual([{currency:'EGP',total:1000},{currency:'USD',total:1000}]);
},timeout);
it.sequential('AC-08-control '+proposal+': duplicate same-currency invoice period remains rejected',async()=>{
 const f=await family('+12025550118'),usd=(await invoice(f,'USD')).id,result=await attempt(()=>invoice(f,'USD'));
 expect(result.ok,'same-currency overlap remains forbidden').toBe(false);
 expect(result).toMatchObject({ok:false,error:{code:'conflict',message:expect.stringContaining('invoice period already issued')}});
 expect((await stmt('SELECT id FROM invoices WHERE family_id=?1',f).all()).results).toEqual([{id:usd}]);
 expect(await posted('invoice',usd)).toHaveLength(1);
},timeout);
// differs from proposal = open policy, not a data problem
// actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
it.sequential('AC-09 '+proposal+': overlapping teacher payroll periods in different currencies',async()=>{
 const t=await teacher(),usd=await payrollDraft(t,'USD'),egp=await payrollDraft(t,'EGP');await confirmSalary(usd);
 expect(await readPayroll(c(),usd)).toMatchObject({payroll:{teacher_id:t,currency:'USD',status:'confirmed'}});
 const before=await financial(),result=await attempt(()=>confirmSalary(egp));
 if(!result.ok){expect(result.error.code).toBe('conflict');expect(result.error.message).toContain('payroll period overlaps');expect(await financial()).toEqual(before);}
 accepted(result,'proposed different-currency overlapping payroll confirmation not available');
 expect(await readPayroll(c(),egp)).toMatchObject({payroll:{teacher_id:t,currency:'EGP',status:'confirmed'}});
 expect(await posted('payroll_accrual',usd)).toHaveLength(1);expect(await posted('payroll_accrual',egp)).toHaveLength(1);
},timeout);
// actor split for D8 (creator != confirmer), decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement
it.sequential('AC-09-control '+proposal+': overlapping same-currency payroll remains rejected',async()=>{
 const t=await teacher(),first=await payrollDraft(t,'USD',owner),second=await payrollDraft(t,'USD',owner);await confirmSalary(first);
 const denied=await rejection(()=>confirmSalary(second));expect(denied.message).toMatch(/payroll period overlaps/);
 expect(await readPayroll(c(),first)).toMatchObject({payroll:{teacher_id:t,currency:'USD',status:'confirmed'}});
 expect(await posted('payroll_accrual',first)).toHaveLength(1);expect(await posted('payroll_accrual',second)).toHaveLength(0);
},timeout);
// AC-36..38: PROPOSAL / OPEN, modelled, not D1; red at head on actual assertions (engineer local run; also a relayed reviewer run, Parts 292/293/298).
// Only fictional local users/jobs are touched; no production credentials or data.
const activeOwnerCount=()=>stmt("SELECT COUNT(*) AS n FROM users WHERE role='owner' AND active=1 AND deleted_at IS NULL").first<{n:number}>();
async function contractUser(role:'owner'|'sales'){
 const id=ulid();await run("INSERT INTO users(id,name,username,password_hash,role,active,created_at,updated_at) VALUES(?1,'Fake contract user',?2,'x',?3,1,?4,?4)",id,'ac11.'+id,role,at);return id;
}
const contractUserState=(id:string)=>stmt('SELECT role,active,updated_at FROM users WHERE id=?1',id).first<{role:string;active:number;updated_at:string}>();
it.sequential('AC-36 '+proposal+': modelled, not D1 — stale owner demotions preserve at least one active owner (Part 292)',async()=>{
 const original=await contractUserState('u_owner');expect(original).toMatchObject({role:'owner',active:1});expect(await activeOwnerCount()).toEqual({n:1});
 const other=await contractUser('owner'),otherBefore=await contractUserState(other);expect(otherBefore).toMatchObject({role:'owner',active:1});
 try{
  expect(await activeOwnerCount()).toEqual({n:2});
  let winner:Awaited<ReturnType<typeof updateUser>>|undefined,afterWinner:number|undefined;
  // Existing competingBatch harness stages one local transaction before another
  // commits. This is a deterministic stale-read model, not a parallel D1 run.
  const db=competingBatch(async()=>{
   expect(await activeOwnerCount()).toEqual({n:2});
   const tx=new TxImpl({db:env.DB,module:coreDef,actor:`user:${other}`,now:()=>mar});
   winner=await updateUser(env.DB,tx,other,'u_owner',{role:'admin',expected_updated_at:original!.updated_at},mar);
   afterWinner=(await activeOwnerCount())!.n;
  });
  const later=new Date(mar.getTime()+1000),tx=new TxImpl({db,module:coreDef,actor:'user:u_owner',now:()=>later});
  const stale=await attempt(()=>updateUser(db,tx,'u_owner',other,{role:'admin',expected_updated_at:otherBefore!.updated_at},later));
  expect(winner,'competing writer must actually commit').toMatchObject({id:'u_owner',role:'admin',active:true});expect(afterWinner).toBe(1);
  if(!stale.ok){expect(stale.error.code).toBe('conflict');expect(stale.error.message).toMatch(/at least one active owner|user changed|record changed since you loaded it; reload/i);}
  expect((await activeOwnerCount())!.n,'Part 292 proposal: at least one active owner survives both attempts').toBeGreaterThanOrEqual(1);
 }finally{
  // Restore the seeded local owner for subsequent tests; delete only the new fixture.
  await run('UPDATE users SET role=?2,active=?3,updated_at=?4 WHERE id=?1','u_owner',original!.role,original!.active,original!.updated_at);
  await run('DELETE FROM users WHERE id=?1',other);
 }
},timeout);
it.sequential('AC-37 '+proposal+': modelled, not D1 — non-boolean PATCH users active fails validation without deactivation (Part 293)',async()=>{
 const ids:string[]=[],results:{value:unknown;status:number;error:unknown;before:unknown;after:unknown}[]=[];
 try{
  const control=await contractUser('sales');ids.push(control);
  expect((await req('PATCH','/users/'+control,'owner',{active:false})).status).toBe(200);
  expect(await contractUserState(control)).toMatchObject({active:0});
  for(const value of ['false',1,null]){
   const id=await contractUser('sales');ids.push(id);const before=await contractUserState(id);expect(before).toMatchObject({role:'sales',active:1});
   const r=await req('PATCH','/users/'+id,'owner',{active:value,expected_updated_at:before!.updated_at});
   results.push({value,status:r.status,error:r.json?.error,before,after:await contractUserState(id)});
  }
  // Collect all malformed cases before asserting, so the first red case does
  // not silently skip the other two.
  expect(results).toHaveLength(3);
  expect(results.map(r=>({value:r.value,status:r.status,error:r.error,unchanged:JSON.stringify(r.before)===JSON.stringify(r.after)}))).toEqual(['false',1,null].map(value=>({value,status:400,error:expect.objectContaining({code:'validation',message:expect.stringMatching(/active|boolean/i)}),unchanged:true})));
 }finally{for(const id of ids)await run('DELETE FROM users WHERE id=?1',id);}
},timeout);
it.sequential('AC-38 '+proposal+': modelled, not D1 — expired job runner cannot reopen a completed job (Part 298)',async()=>{
 await setupDemoTables();const later=new Date(mar.getTime()+JOB_LEASE_MS+1000);let id:string,calls=0,winnerResult:unknown,winnerState:unknown,winnerEffects:unknown;
 const state=()=>stmt('SELECT status,cursor,progress,attempts,locked_until FROM jobs WHERE id=?1',id).first(),effects=()=>contractEffect(id);
 const mod:ModuleImpl={def:{name:'acJobProbe',tables:['demo_effects'],routes:[],emits:[],handles:{}},api:{},jobs:{'acJobProbe.page':async(job,h)=>{
  calls++;h.tx.run('INSERT INTO demo_effects(id,event_id) VALUES(?1,?2)',[ulid(),job.id],{entity:'demo_effects',entityId:job.id,action:'create'});
  if(h.now.getTime()===mar.getTime()){
   winnerResult=await runJobBatch(env,rt,id,later);winnerState=await state();winnerEffects=await effects();
   return {cursor:'1',done:false,processed:1};
  }
  return {cursor:'2',done:true,processed:1};
 }}};
 const rt=buildRuntime([mod]),tx=new TxImpl({db:env.DB,module:mod.def,actor:'cron:test',now:()=>mar});
 id=tx.enqueueJob('acJobProbe.page',{});await tx.commit();
 expect(await state()).toMatchObject({status:'queued',progress:0});expect(await effects()).toEqual({n:0});
 await runJobBatch(env,rt,id,mar);
 // Assert both sides outside the runner (which catches handler errors).
 expect(calls).toBe(2);expect(winnerResult).toBe('done');expect(winnerState).toEqual({status:'done',cursor:'2',progress:1,attempts:0,locked_until:null});expect(winnerEffects).toEqual({n:1});
 expect({state:await state(),effects:await effects()},'Part 298 proposal: stale completion cannot reopen or duplicate the completed job').toEqual({state:winnerState,effects:winnerEffects});
},timeout);
// The period was closed before any probe wrote accounting facts, because closing
// is a global reconciliation gate. Run orphan-producing historical issuance last.
// real data gap observed in scratch run: accepted with 0 posted journals
it.sequential('AC-07 '+proposal+': issueInvoice with simulated clock in a closed period leaves no unposted invoice',async()=>{
 const f=await family('+12025550107'),t=await teacher(),child=ulid(),sub=ulid(),clock=new Date('2025-12-15T12:00:00.000Z'),stamp=clock.toISOString();
 expect(await stmt("SELECT id FROM packages WHERE id='pkg_m30_w2'").first(),'required seeded invoice fixture package pkg_m30_w2').toEqual({id:'pkg_m30_w2'});
 await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fictional contract child',?3,?3)",child,f,stamp);
 await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2025-12-01','Africa/Cairo',?5,?5)",sub,child,f,t,stamp);
 expect(await stmt("SELECT period FROM ledger_effective_period_locks WHERE period='2025-12'").first()).toEqual({period:'2025-12'});
 const before=await financial(),input={family_id:f,period_start:'2025-12-01',period_end:'2026-01-01',due_date:'2025-12-15',currency:'USD',subtotal:1000,discount_total:0,total:1000,idempotency_key:key(),lines:[{subscription_id:sub,currency:'USD',amount:1000,discount_amount:0}]};
 let result:Awaited<ReturnType<typeof issueInvoice>>;try{result=await issueInvoice(ctx(admin,env.DB,clock),input);}catch(e){expect(e).toBeInstanceOf(ApiError);expect((e as ApiError).code).toBe('conflict');expect((e as ApiError).message,'refusal must identify the closed accounting period, not a generic issuance conflict').toMatch(/\b(?:accounting |invoice |posting )?period (?:is )?(?:locked|closed)\b|\b(?:closed|locked) (?:accounting |invoice |posting )?period\b/i);expect(await financial()).toEqual(before);return;}
 expect(await stmt('SELECT id FROM invoices WHERE family_id=?1',f).first()).toEqual({id:result.invoice_id});
 expect(await posted('invoice',result.invoice_id),'accepted historical invoice must have a synchronous posted journal').toHaveLength(1);
},timeout);
