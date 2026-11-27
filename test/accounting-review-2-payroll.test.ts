import { it } from 'vitest';
import { expect,resetFamilies,ctx,admin,active,teacher,close,reopen,snapshot,competingBatch,journal,issues,rejected } from './support/accounting-review-2';
import { createPayroll } from '../src/modules/billing/payroll';
import { confirmPayroll,recordPayrollPayment,readPayroll,readPayrollByPeriod,voidPayroll } from '../src/modules/billing/payroll-ledger';
it('R2-03 payroll deferral close race, overlapping EGP salary and partial settlement remain isolated',async()=>{
 await resetFamilies();await active('payroll_accrual','payroll_payment','journal_reversal');const teacher_id=await teacher();
 const facts={teacher_id,category_code:'teacher_pay',currency:'USD',amount:1200,period_start:'2026-01-01',period_end:'2026-01-31'},a=await createPayroll(ctx(),{payroll:facts,idempotency_key:crypto.randomUUID()}),b=await createPayroll(ctx(),{payroll:{...facts,currency:'EGP',amount:4800},idempotency_key:crypto.randomUUID()});
 await close('2026-01');const input=(payroll_id:string)=>({payroll_id,expected_version:1,deferral_reason:'late_salary'});
 let settled:Awaited<ReturnType<typeof snapshot>>|undefined;const proxy=competingBatch(async()=>{await close('2026-02');settled=await snapshot();});
 await expect(confirmPayroll(ctx(admin,proxy),input(a.payroll_id))).rejects.toMatchObject({code:'conflict'});expect(await snapshot()).toEqual(settled);
 const r=await confirmPayroll(ctx(),input(a.payroll_id));expect(await journal('payroll_accrual',a.payroll_id)).toMatchObject({posting_date:'2026-03-01',currency:'USD'});await rejected(()=>confirmPayroll(ctx(),input(b.payroll_id)));
 const pay={payroll_id:a.payroll_id,amount:500,currency:'USD',payment_date:'2026-03-10',idempotency_key:crypto.randomUUID()};
 await rejected(()=>recordPayrollPayment(ctx(),{...pay,payment_date:'2026-02-01'}));await rejected(()=>recordPayrollPayment(ctx(),{...pay,currency:'EGP'}));
 const p=await recordPayrollPayment(ctx(),pay);await rejected(()=>voidPayroll(ctx(),{payroll_id:a.payroll_id,expected_version:2,reason_code:'correction'}));await close('2026-03');await reopen('2026-01');
 const stable=await snapshot();expect(await confirmPayroll(ctx(),input(a.payroll_id))).toEqual(r);expect(await recordPayrollPayment(ctx(),pay)).toEqual(p);expect(await snapshot()).toEqual(stable);
 expect(await readPayroll(ctx(),a.payroll_id)).toMatchObject({paid_amount:500,outstanding:700});const report=(currency:string)=>readPayrollByPeriod(ctx(),{period_start:'2026-01-01',period_end:'2026-03-31',currency,category_code:null});
 expect(await report('USD')).toMatchObject({recognized_amount:1200,paid_amount:500});expect(await report('EGP')).toMatchObject({recognized_amount:0,paid_amount:0});expect(await issues()).toEqual([]);
},120000);
