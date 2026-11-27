// Release-only accounting contract, fictional local D1 fixtures. No owner approval.
// Expected on cb78df75: 8 failed / 1 passed (probe 3), 9 total, 0 skipped; NOT executed.
// Probes 5-9 represent OPEN owner decisions, not permission or production policy changes.
// Reviewed by ChatGPT only, not an independent human review.
import { beforeAll,it } from 'vitest';
import { env,expect,resetFamilies,ctx,admin,owner,active,invoice,receipt,close,snapshot,stmt,run,rows,jan,mar,ulid,teacher,refundGate } from './support/accounting-review-2';
import { createCard } from './support/families-harness';
import { ApiError,type Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import type { Ctx } from '../src/modules/billing/service';
import { record } from '../src/modules/billing/service';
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
const timeout=120000,at=jan.toISOString(),day='2026-01-14',proposal='PROPOSAL / OPEN (owner unconfirmed)';
const c=()=>ctx(admin,env.DB,jan),family=async(phone:string)=>(await createCard(phone)).family.id;
const key=()=>crypto.randomUUID(),pay=(f:string,id:string,amount:number)=>record(c(),{...receipt(f,id,amount),paid_at:at});
const financial=()=>Promise.all([snapshot(),...['credit_applications','payment_reversals','payment_allocation_reversals','payment_reversal_receipts','invoice_draft_lines','period_locks'].map(rows)]);
async function rejection(action:()=>Promise<unknown>,allowed=['conflict']){
 const before=await financial();let error:unknown;try{await action();}catch(e){error=e;}
 expect(await financial(),'rejection must not change accounting facts, audits or events').toEqual(before);
 expect(error,'expected domain rejection, not a runtime error').toBeInstanceOf(ApiError);
 const e=error as ApiError;expect(allowed).toContain(e.code);expect(e.message).not.toBe('');return {code:e.code,message:e.message};
}
const signature=(e:{code:string;message:string})=>JSON.stringify([e.code,e.message]);
const app=(origin_id:string,invoice_id:string,amount:number)=>applyCredit(c(),{origin_id,invoice_id,amount,currency:'USD',idempotency_key:key()});
const note=async(invoice_id:string,amount:number)=>{
 const n=await createCreditNote(c(),{invoice_id,amount,currency:'USD',reason_code:'correction',idempotency_key:key()});return confirmCreditNote(c(),n.credit_note_id);
};
async function creditFixture(phone:string){
 const f=await family(phone),source=(await invoice(f)).id;await pay(f,source,1000);const n=await note(source,300);
 expect(n).toMatchObject({credit_amount:300,debt_reduction:0});
 const balance=await readFamilyCredit(c(),{family_id:f,currency:'USD'});expect(balance).toMatchObject({balance:300});expect(balance.lots).toHaveLength(1);
 const lot=balance.lots[0]!.id;expect(await readCreditOrigin(c(),lot)).toMatchObject({lot:{balance:300}});return {f,lot};
}
const expenseVoid=(expense_id:string)=>voidExpense(c(),{expense_id,expected_version:2,reason_code:'correction'});
async function expense(){
 const e=await createExpense(c(),{expense:{category_code:'software',currency:'USD',amount:1000,expense_date:day,payee_label:'fictional_provider',description:'fictional_software',receipt_ref:null},idempotency_key:key()});
 await confirmExpense(c(),{expense_id:e.expense_id,expected_version:1,deferral_reason:null});return e.expense_id;
}
async function payrollDraft(teacher_id:string,currency:'USD'|'EGP'='USD'){
 return (await createPayroll(c(),{payroll:{category_code:'teacher_pay',currency,amount:1000,period_start:'2026-01-01',period_end:day,teacher_id},idempotency_key:key()})).payroll_id;
}
const confirmSalary=(payroll_id:string)=>confirmPayroll(c(),{payroll_id,expected_version:1,deferral_reason:null});
async function payroll(t:string,currency:'USD'|'EGP'='USD'){const id=await payrollDraft(t,currency);await confirmSalary(id);return id;}
const salaryVoid=(payroll_id:string)=>voidPayroll(c(),{payroll_id,expected_version:2,reason_code:'correction'});
function teacherCtx(userId:string):Ctx{
 const p:Principal={kind:'user',userId,role:'teacher'};
 // Actual current payroll.read:own grant, not a forged billing.recordPayment grant.
 return {db:env.DB,now:jan,auth:authorize(p,'payroll.read')!,tx:new TxImpl({db:env.DB,module:def,actor:'user:'+userId,now:()=>jan})};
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
beforeAll(async()=>{await resetFamilies();await active('invoice','payment','credit_note','credit_application','expense','expense_payment','payroll_accrual','payroll_payment','journal_reversal','payment_reversal','refund');},timeout);
it.sequential('AC-01 '+proposal+': distinguish excess invoice balance from excess credit lot balance',async()=>{
 const {f,lot}=await creditFixture('+12025550101'),id=(await invoice(f,'USD',true,'2026-02-01','2026-03-01')).id;
 expect(await readInvoiceCredit(c(),id)).toMatchObject({outstanding:1000});
 const lotError=await rejection(()=>app(lot,id,301)); // 301 > lot 300, <= invoice 1000
 await pay(f,id,800);expect(await readInvoiceCredit(c(),id)).toMatchObject({outstanding:200});
 expect(await readCreditOrigin(c(),lot)).toMatchObject({lot:{balance:300}});
 const invoiceError=await rejection(()=>app(lot,id,201)); // 201 > invoice 200, <= lot 300
 expect(signature(invoiceError),'different proposed error for each independently exceeded balance').not.toBe(signature(lotError));
},timeout);
it.sequential('AC-02 '+proposal+': a paid invoice has a distinct credit-application rejection',async()=>{
 const {f,lot}=await creditFixture('+12025550102'),id=(await invoice(f,'USD',true,'2026-02-01','2026-03-01')).id;
 const generic=await rejection(()=>app(lot,id,301));await pay(f,id,1000);
 expect(await stmt('SELECT status FROM invoices WHERE id=?1',id).first()).toEqual({status:'paid'});
 expect(await readInvoiceCredit(c(),id)).toMatchObject({outstanding:0});expect(await readCreditOrigin(c(),lot)).toMatchObject({lot:{balance:300}});
 const paid=await rejection(()=>app(lot,id,1));expect(signature(paid)).not.toBe(signature(generic));
},timeout);
it.sequential('AC-03 '+proposal+': partially or fully paid expense/payroll cannot be voided; unpaid expense control',async()=>{
 for(const amount of [400,1000]){
  const e=await expense();await recordExpensePayment(c(),{expense_id:e,amount,currency:'USD',payment_date:day,idempotency_key:key()});
  expect(await readExpense(c(),e)).toMatchObject({paid_amount:amount,payment_status:amount===1000?'paid':'partial'});
  const err=await rejection(()=>expenseVoid(e));expect(err.message).toMatch(/paid expense cannot be voided/i);
  const p=await payroll(await teacher());await recordPayrollPayment(c(),{payroll_id:p,amount,currency:'USD',payment_date:day,idempotency_key:key()});
  expect(await readPayroll(c(),p)).toMatchObject({paid_amount:amount,payment_status:amount===1000?'paid':'partial'});
  const pe=await rejection(()=>salaryVoid(p));expect(pe.message).toMatch(/paid payroll cannot be voided/i);
 }
 const unpaid=await expense();expect(await readExpense(c(),unpaid)).toMatchObject({paid_amount:0,expense:{status:'confirmed'}});
 const v=await expenseVoid(unpaid);expect(v.journal_id).toBeTruthy();expect(await readExpense(c(),unpaid)).toMatchObject({expense:{status:'voided'}});
},timeout);
it.sequential('AC-04 '+proposal+': teacher can read only own payroll via current service boundary',async()=>{
 const t=await linkedTeacher('u_teacher'),other=await linkedTeacher('u_teacher2'),id=await payroll(t),otherId=await payroll(other);
 expect(await readPayroll(c(),id)).toMatchObject({payroll:{teacher_id:t,amount:1000}});
 expect(await readPayroll(c(),otherId)).toMatchObject({payroll:{teacher_id:other,amount:1000}});
 // Run both negative controls before the expected-red own-read assertions.
 await rejection(()=>readPayroll(teacherCtx('u_teacher2'),id),['forbidden','not_found','conflict']);
 await rejection(()=>readPayroll(teacherCtx('u_teacher'),otherId),['forbidden','not_found','conflict']);
 expect(await readPayroll(teacherCtx('u_teacher'),id)).toMatchObject({payroll:{teacher_id:t,amount:1000}});
 expect(await readPayroll(teacherCtx('u_teacher2'),otherId)).toMatchObject({payroll:{teacher_id:other,amount:1000}});
},timeout);
it.sequential('AC-05 '+proposal+': reviewed payment correction with a confirmed credit note',async()=>{
 const f=await family('+12025550105'),id=(await invoice(f)).id,p=await pay(f,id,400),n=await note(id,100);
 expect(n).toMatchObject({debt_reduction:100,credit_amount:0});
 expect(await readInvoiceCredit(c(),id)).toMatchObject({notes:[{id:n.credit_note_id}],outstanding:500});
 const payments=await rows('payments'),allocations=await rows('payment_allocations'),notes=await rows('credit_note_history');
 // Proposed successful reviewed correction contract, not approval of a particular
 // accounting algorithm. Existing service refuses with "requires reviewed correction".
 // No alternate service, correction order or review protocol is invented.
 const r=await reversePayment(c(),{payment_id:p.payment_id,currency:'USD',mode:'cash_correction',reason_code:'correction',idempotency_key:key()});
 expect(await rows('payments')).toEqual(payments);expect(await rows('payment_allocations')).toEqual(allocations);expect(await rows('credit_note_history')).toEqual(notes);
 expect(await stmt('SELECT id FROM payment_reversal_receipts WHERE id=?1',r.payment_reversal_id).first()).toEqual({id:r.payment_reversal_id});
 expect(await posted('payment_reversal',r.payment_reversal_id)).toHaveLength(1);
 expect(await stmt("SELECT id FROM audit_log WHERE entity='payment_reversals' AND entity_id=?1",r.payment_reversal_id).first()).not.toBeNull();
},timeout);
// Execute the closed-period probe before the disabled-source probe; an intentionally
// red orphan refund must not contaminate the period-lock setup.
it.sequential('AC-07 '+proposal+': issueInvoice with simulated clock in a closed period leaves no unposted invoice',async()=>{
 const f=await family('+12025550107'),t=await teacher(),child=ulid(),sub=ulid(),clock=new Date('2025-12-15T12:00:00.000Z'),stamp=clock.toISOString();
 await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fictional contract child',?3,?3)",child,f,stamp);
 await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2025-12-01','Africa/Cairo',?5,?5)",sub,child,f,t,stamp);
 expect(await close('2025-12',mar)).toMatchObject({locked:true});
 const before=await financial(),input={family_id:f,period_start:'2025-12-01',period_end:'2026-01-01',due_date:'2025-12-15',currency:'USD',subtotal:1000,discount_total:0,total:1000,idempotency_key:key(),lines:[{subscription_id:sub,currency:'USD',amount:1000,discount_amount:0}]};
 let result:Awaited<ReturnType<typeof issueInvoice>>;try{result=await issueInvoice(ctx(admin,env.DB,clock),input);}catch(e){expect(e).toBeInstanceOf(ApiError);expect((e as ApiError).code).toBe('conflict');expect(await financial()).toEqual(before);return;}
 expect(await stmt('SELECT id FROM invoices WHERE family_id=?1',f).first()).toEqual({id:result.invoice_id});
 expect(await posted('invoice',result.invoice_id),'accepted historical invoice must have a synchronous posted journal').toHaveLength(1);
},timeout);
it.sequential('AC-06 '+proposal+': disabled refund source must reject atomically or synchronously post',async()=>{
 await refundGate();const f=await family('+12025550106'),id=(await invoice(f)).id,p=await pay(f,id,400);
 const a=await stmt('SELECT id FROM payment_allocations WHERE payment_id=?1',p.payment_id).first<{id:string}>();if(!a)throw Error('missing fictional allocation');
 const input={payment_id:p.payment_id,amount:100,currency:'USD',reason_code:'service_cancelled',allocations:[{allocation_id:a.id,amount:100}],idempotency_key:key(),requester_user_id:'u_admin'};
 const approval=await createRefundApproval(ctx(owner),input);await sourceActive('refund',false);
 try{
  expect(await stmt("SELECT active FROM financial_source_types WHERE code='refund'").first()).toEqual({active:0});
  const before=await financial();let result:Awaited<ReturnType<typeof recordRefund>>;
  try{result=await recordRefund(ctx(),{approval_id:approval.approval_id,idempotency_key:input.idempotency_key});}
  catch(e){expect(e).toBeInstanceOf(ApiError);expect((e as ApiError).code).toBe('conflict');expect(await financial()).toEqual(before);return;}
  expect(await stmt('SELECT amount,currency FROM refunds WHERE id=?1',result.refund_id).first()).toEqual({amount:100,currency:'USD'});
  expect(await posted('refund',result.refund_id),'accepted refund must have a synchronous posted journal').toHaveLength(1);
 }finally{await sourceActive('refund',true);}
},timeout);
it.sequential('AC-08 '+proposal+': one invoice per currency for the same family and period',async()=>{
 const f=await family('+12025550108'),usd=(await invoice(f,'USD')).id;
 expect(await posted('invoice',usd)).toHaveLength(1);const egp=(await invoice(f,'EGP')).id;
 expect(egp).not.toBe(usd);expect(await posted('invoice',egp)).toHaveLength(1);
 expect((await stmt("SELECT currency,total FROM invoices WHERE family_id=?1 AND period_start='2026-01-01' AND period_end='2026-02-01' ORDER BY currency",f).all()).results).toEqual([{currency:'EGP',total:1000},{currency:'USD',total:1000}]);
},timeout);
it.sequential('AC-09 '+proposal+': overlapping teacher payroll periods in different currencies',async()=>{
 const t=await teacher(),usd=await payrollDraft(t,'USD'),egp=await payrollDraft(t,'EGP');await confirmSalary(usd);
 expect(await readPayroll(c(),usd)).toMatchObject({payroll:{teacher_id:t,currency:'USD',status:'confirmed'}});
 await confirmSalary(egp);expect(await readPayroll(c(),egp)).toMatchObject({payroll:{teacher_id:t,currency:'EGP',status:'confirmed'}});
 expect(await posted('payroll_accrual',usd)).toHaveLength(1);expect(await posted('payroll_accrual',egp)).toHaveLength(1);
},timeout);
