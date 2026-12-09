// R2-07: DB/service parity for the established next-open-period algorithm. Fictional data only.
import { it } from 'vitest';
import { env,expect,ctx,owner,active,teacher,close,snapshot,ulid } from './support/accounting-review-2';
import { isolateFamilies } from './support/families-harness';
import { createExpense,expenseCategory,expenseState,stageExpenseHistory } from '../src/modules/billing/expenses';
import { createPayroll,payrollState,stagePayrollHistory } from '../src/modules/billing/payroll';
import { createAdSpendAccount,enterManualAdSpend } from '../src/modules/billing/ad-spend';
import { stageExpenseAccrual } from '../src/modules/billing/expense-ledger';
import { deferralDay } from '../src/modules/billing/ledger-deferral';
let expenseId:string,payrollId:string,adId:string;
// ٩ ديسمبر ٢٠٢٦: كل تست بيبدأ من حالة معروفة — التنضيف والتجهيز بيتكرروا قبل كل تست، فمفيش صف
// مصروف/راتب/إعلان من تست قبله بيفضل ويبوّظ الـsnapshot.
isolateFamilies(async()=>{
 await active('expense','payroll_accrual','ad_spend');await close('2026-01');
 expenseId=(await createExpense(ctx(),{expense:{category_code:'software',currency:'USD',amount:100,expense_date:'2026-01-15',payee_label:'software_provider',description:'software_subscription',receipt_ref:null},idempotency_key:crypto.randomUUID()})).expense_id;
 payrollId=(await createPayroll(ctx(),{payroll:{category_code:'teacher_pay',currency:'EGP',amount:200,period_start:'2026-01-01',period_end:'2026-01-31',teacher_id:await teacher()},idempotency_key:crypto.randomUUID()})).payroll_id;
 const a=await createAdSpendAccount(ctx(),{platform:'meta',platform_account_id:'fake_'+ulid(),currency:'USD',sync_start_date:null,active:true});
 adId=(await enterManualAdSpend(ctx(),{account_id:a.account_id,day:'2026-01-15',campaign_key:'fake_campaign',currency:'USD',amount:300,kind:'base',reason_code:null,idempotency_key:crypto.randomUUID()})).entry_id;
 expect(await deferralDay(ctx(),'2026-01-15')).toBe('2026-02-01');
});
for(const type of ['expense','payroll_accrual','ad_spend'] as const)for(const day of ['2026-03-02','2040-01-01'])it('R2-07 A08: DB rejects invalid deferral '+day+' for '+type,async()=>{
  const c=ctx(owner),before=await snapshot(); // owner confirms: admin created the expense (maker/checker)
  if(type==='expense'){
   const e=await expenseState(env.DB,expenseId);if(!e)throw Error('missing expense fixture');const category=await expenseCategory(c,e.category_code);
   const j=await stageExpenseAccrual(c,type,e.expense_id,'confirm',day,e.currency,e.amount,category);
   stageExpenseHistory(c,e.expense_id,2,'confirmed',e,j.journal_id,category.version_id,day,'late_expense');
  }else if(type==='payroll_accrual'){
   const e=await payrollState(env.DB,payrollId);if(!e)throw Error('missing payroll fixture');const category=await expenseCategory(c,e.category_code);
   const j=await stageExpenseAccrual(c,type,e.payroll_id,'confirm',day,e.currency,e.amount,category,'salary_payable');
   stagePayrollHistory(c,e.payroll_id,2,'confirmed',e,j.journal_id,category.version_id,day,'late_salary');
  }else{
   const category=await expenseCategory(c,'ads'),j=await stageExpenseAccrual(c,type,adId,'spend',day,'USD',300,category);
   c.tx.run('INSERT INTO ad_spend_postings(id,journal_id,posting_date,category_version_id,reason_code,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7)',[adId,j.journal_id,day,category.version_id,'late_ad_spend',c.now.toISOString(),c.tx.actor],{entity:'ad_spend_postings',entityId:adId,action:'defer'});
  }
  let accepted=false;try{await c.tx.commit();accepted=true;}catch(e){if(day==='2040-01-01'){expect(String(e)).toContain('billing_'+(type==='payroll_accrual'?'payroll':type)+'_conflict');}else if(!/billing_(expense|payroll|ad_spend)_conflict|ledger_(post|finalize)_conflict/.test(String(e)))throw e;expect(await snapshot()).toEqual(before);}
 expect(accepted,'wrong deferral admitted despite earlier open February: '+type+' '+day).toBe(false);
},120000);
