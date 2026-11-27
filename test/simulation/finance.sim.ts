import { env } from 'cloudflare:test';
import { beforeAll,afterAll,describe,expect,it,vi } from 'vitest';
import { ulid } from '../../src/shared/ulid';
import { buildRuntime } from '../../src/worker/registry';
import { MODULES } from '../../src/worker/modules';
import { dispatchEvent } from '../../src/worker/outbox';
import { createInvoiceDraft,readInvoiceDraft } from '../../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft } from '../../src/modules/billing/invoice-lifecycle';
import { record } from '../../src/modules/billing/service';
import { createCreditNote,confirmCreditNote } from '../../src/modules/billing/credit-notes';
import { reversePayment } from '../../src/modules/billing/payment-reversals';
import { createAdSpendAccount,ingestAdSpend } from '../../src/modules/billing/ad-spend';
import { backfillAdSpend,readAdSpendDay } from '../../src/modules/billing/ad-spend-ledger';
import { createExpense } from '../../src/modules/billing/expenses';
import { confirmExpense,recordExpensePayment,voidExpense,readExpense } from '../../src/modules/billing/expense-ledger';
import { createPayroll } from '../../src/modules/billing/payroll';
import { confirmPayroll,recordPayrollPayment } from '../../src/modules/billing/payroll-ledger';
import { changePeriodLock,readPeriodState } from '../../src/modules/billing/ledger-periods';
import { backfillLedgerSource,reconcileLedger } from '../../src/modules/billing/ledger-reconciliation';
import { readInvoiceCredit } from '../../src/modules/billing/credit-applications';
import { postJournal } from '../../src/modules/billing/ledger-posting';
import { trialReports,financialReports,journalDrillDown,cleanChecklist,blockedChecklist } from './finance-reports';
import { ctx,seed,setDay,today,instant,key,rows,one,replay,rejected,snapshot,Oracle,type Fixture,type Money } from './finance-harness';

interface Invoice {id:string;currency:Money;outstanding:number;fixture:Fixture;total:number}
interface Expense {id:string;currency:Money;outstanding:number;category:string;amount:number}
interface Payroll {id:string;currency:Money;outstanding:number}
const periods=[{start:'2026-01-01',end:'2026-02-01',due:'2026-01-05'},{start:'2026-02-01',end:'2026-03-01',due:'2026-02-05'},{start:'2026-03-01',end:'2026-04-01',due:'2026-03-05'}] as const;
describe.sequential('Phase I: three-month fictional finance simulation',()=>{
  const oracle=new Oracle();let usd:Fixture,egp:Fixture,janUSD:Invoice,janEGP:Invoice,febUSD:Invoice,febEGP:Invoice,marUSD:Invoice,marEGP:Invoice,firstPayroll:Payroll,adAccount:string,firstPaymentId:string,completed=0;
  const rt=buildRuntime(MODULES);
  beforeAll(async()=>{
    vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(instant()));
    const fs:Fixture[]=await seed();usd=fs[0]!;egp=fs[1]!;await oracle.check('setup');
  },600_000);
  afterAll(()=>{vi.useRealTimers();});
  function at(day:string):void{setDay(day);vi.setSystemTime(new Date(instant()));}
  function phase(id:string,label:string,index:number,fn:()=>Promise<void>):void{
    it(id+' '+label,async()=>{
      expect(completed,'prior chronological phase must pass; do not treat downstream results as independent').toBe(index-1);
      try{await fn();completed=index;console.log(JSON.stringify({phase:'I',id,outcome:'pass'}));}
      catch(e){console.log(JSON.stringify({phase:'I',id,findings:[{id,check:label,evidence:e instanceof Error?e.message:String(e)}]}));throw e;}
    },600_000);
  }
  async function dispatch(name:'invoice.issued'|'payment.recorded',sourceId:string):Promise<void>{
    const e=await one<{id:string}>("SELECT id FROM events WHERE name=? AND json_extract(payload_json,?)=?",name,name==='invoice.issued'?'$.invoiceId':'$.paymentId',sourceId);
    expect(await dispatchEvent(env,rt,e.id,new Date(instant()))).toBe('done');
    const before=await snapshot();expect(await dispatchEvent(env,rt,e.id,new Date(instant()))).toBe('skipped');expect(await snapshot()).toEqual(before);
  }
  async function invoice(f:Fixture,month:number):Promise<Invoice>{
    const p=periods[month]!,gross=f.currency==='USD'?10000:20000,discount=gross/10,total=gross-discount;
    const input={family_id:f.family_id,period_start:p.start,period_end:p.end,due_date:p.due,currency:f.currency,discount:{mode:'bps',value:1000},lines:[{subscription_id:f.subscription_id,currency:f.currency,amount:gross,discount:{mode:'amount',value:0}}]};
    const d=await createInvoiceDraft(ctx(),input);expect(await readInvoiceDraft(ctx('owner'),d.draft_id)).toMatchObject({subtotal:gross,discount_total:discount,total,currency:f.currency,status:'draft'});await oracle.check('invoice draft '+f.currency+' '+p.start);
    const r=await confirmInvoiceDraft(ctx(),{draft_id:d.draft_id});
    const doc:Invoice={id:r.invoice_id,currency:f.currency,outstanding:total,fixture:f,total};oracle.invoices.push(doc);
    oracle.post(f.currency,[['receivable',total,0],['discount',discount,0],['tuition',0,gross]]);
    await oracle.check('invoice confirmed '+f.currency+' '+p.start);await replay(()=>confirmInvoiceDraft(ctx(),{draft_id:d.draft_id}),r);
    await dispatch('invoice.issued',doc.id);await oracle.check('invoice event '+f.currency+' '+p.start);return doc;
  }
  async function pay(i:Invoice,amount:number):Promise<string>{
    const body={family_id:i.fixture.family_id,currency:i.currency,amount,paid_at:instant(),idempotency_key:key(),allocations:[{invoice_id:i.id,amount}]};
    const p=await record(ctx(),body);expect(p).toMatchObject({amount,currency:i.currency});
    // Payment commits before asynchronous ledger handler. Assert the documented transient missing posting and drain immediately.
    expect(await rows("SELECT issue FROM ledger_legacy_payment_issues WHERE source_id=? ORDER BY issue",p.payment_id)).toEqual([{issue:'missing'}]);
    await dispatch('payment.recorded',p.payment_id);i.outstanding-=amount;oracle.post(i.currency,[['cash',amount,0],['receivable',0,amount]]);
    await oracle.check('payment '+i.currency+' '+amount);await replay(()=>record(ctx(),body),p);return p.payment_id;
  }
  async function expense(category:string,currency:Money,amount:number,date=today(),deferred=false):Promise<Expense>{
    const body={expense:{category_code:category,currency,amount,expense_date:date,payee_label:'Fictional vendor',description:'Fictional service',receipt_ref:'fake_'+key()},idempotency_key:key()};
    const r=await createExpense(ctx(),body);await replay(()=>createExpense(ctx(),body),r);await oracle.check('expense draft '+category);
    if(deferred)await rejected(()=>confirmExpense(ctx(),{expense_id:r.expense_id,expected_version:1,deferral_reason:null}));
    const input={expense_id:r.expense_id,expected_version:1,deferral_reason:deferred?'late_expense':null};
    const c=await confirmExpense(ctx(),input),doc:Expense={id:r.expense_id,currency,outstanding:amount,category,amount};oracle.expenses.push(doc);
    const posting=deferred?'2026-02-01':date;expect(await readExpense(ctx(),doc.id)).toMatchObject({expense:{expense_date:date,posting_date:posting,currency,status:'confirmed',journal_id:c.journal_id}});
    oracle.post(currency,[[category,amount,0],['expense_payable',0,amount]],posting);await oracle.check('expense confirmed '+category);await replay(()=>confirmExpense(ctx(),input),c);return doc;
  }
  async function expensePay(e:Expense,amount:number):Promise<void>{
    const input={expense_id:e.id,amount,currency:e.currency,payment_date:today(),idempotency_key:key()},r=await recordExpensePayment(ctx(),input);
    e.outstanding-=amount;oracle.post(e.currency,[['expense_payable',amount,0],['cash',0,amount]]);await oracle.check('expense partial payment '+e.category);await replay(()=>recordExpensePayment(ctx(),input),r);
  }
  async function payroll(f:Fixture,amount:number,period_start:string,period_end:string):Promise<Payroll>{
    const body={payroll:{category_code:'teacher_pay',currency:f.currency,amount,period_start,period_end,teacher_id:f.teacher_id},idempotency_key:key()};
    const d=await createPayroll(ctx(),body);await replay(()=>createPayroll(ctx(),body),d);await oracle.check('payroll draft '+f.currency);
    const input={payroll_id:d.payroll_id,expected_version:1,deferral_reason:null},r=await confirmPayroll(ctx(),input),doc:Payroll={id:d.payroll_id,currency:f.currency,outstanding:amount};oracle.payroll.push(doc);
    oracle.post(f.currency,[['teacher_pay',amount,0],['salary_payable',0,amount]],period_end);await oracle.check('payroll confirmed '+f.currency);await replay(()=>confirmPayroll(ctx(),input),r);return doc;
  }
  async function payrollPay(p:Payroll,amount:number):Promise<void>{
    const input={payroll_id:p.id,amount,currency:p.currency,payment_date:today(),idempotency_key:key()},r=await recordPayrollPayment(ctx(),input);
    p.outstanding-=amount;oracle.post(p.currency,[['salary_payable',amount,0],['cash',0,amount]]);await oracle.check('payroll partial payment '+p.currency);await replay(()=>recordPayrollPayment(ctx(),input),r);
  }
  async function spend(amount:number,delta:number,observed_at:string):Promise<void>{
    const input={account_id:adAccount,day:'2026-01-14',campaign_key:'fake_campaign',currency:'USD',amount,observed_at,idempotency_key:key()};
    const result=await ingestAdSpend(ctx(),[input]);expect(result[0]).toMatchObject({status:'recorded'});const id=result[0]!.entry_id;expect(id).toBeTruthy();
    expect(await rows('SELECT issue FROM ledger_ad_spend_issues WHERE source_id=? ORDER BY issue',id)).toEqual([{issue:'missing'}]);
    const r=await backfillAdSpend(ctx(),id);expect(r.inserted).toBe(true);oracle.adSpend('USD',delta,'2026-01-14');
    expect(await readAdSpendDay(ctx(),{account_id:adAccount,day:'2026-01-14',campaign_key:null})).toMatchObject({currency:'USD',platform_total:amount,ledger_total:amount,unposted_difference:0,pending_entries:0});
    await oracle.check('ad API observation '+amount);
    await replay(()=>ingestAdSpend(ctx(),[input]),[{...result[0]!,status:'replayed'}]);await replay(()=>backfillAdSpend(ctx(),id),{journal_id:r.journal_id,inserted:false});
  }
  async function close(period:string):Promise<void>{
    const input={period,action:'close',expected_version:0,expected_locked:false};expect(await changePeriodLock(ctx('owner'),input)).toEqual({period,version:1,locked:true});
    const state=await readPeriodState(ctx('owner'),period);expect(state).toEqual({period,version:1,locked:true});
    await replay(()=>changePeriodLock(ctx('owner'),{...input,expected_version:1,expected_locked:true}),state);
    await rejected(()=>changePeriodLock(ctx('owner'),input));await oracle.check('closed '+period);
    for(const currency of ['USD','EGP'] as const){
      const v={source_type:'invoice',source_id:ulid(),posting_kind:'issue',posting_date:period+'-15',currency,reversal_of:null,lines:[{account_id:'la_receivable',category_version_id:null,currency,debit:1,credit:0,reverses_line_id:null},{account_id:'la_tuition',category_version_id:'fv_tuition_1',currency,debit:0,credit:1,reverses_line_id:null}]};
      await rejected(()=>postJournal(ctx(),v));await oracle.check('closed direct posting '+period+' '+currency);
    }
  }
  phase('SIM-FIN-001','January invoices, cap discount, receipt and partial receipt',1,async()=>{
    at('2026-01-15');janUSD=await invoice(usd,0);janEGP=await invoice(egp,0);await pay(janUSD,3000);await pay(janEGP,18000);
    const bad={family_id:usd.family_id,currency:'EGP',amount:1,paid_at:instant(),idempotency_key:key(),allocations:[{invoice_id:janUSD.id,amount:1}]};await rejected(()=>record(ctx(),bad));await oracle.check('cross-currency allocation rejected');
  });
  phase('SIM-FIN-002','January credit note and ad spend restatement',2,async()=>{
    const body={invoice_id:janUSD.id,currency:'USD',amount:1000,reason_code:'correction',idempotency_key:key()},d=await createCreditNote(ctx(),body);await replay(()=>createCreditNote(ctx(),body),d);await oracle.check('credit note draft');
    const r=await confirmCreditNote(ctx(),d.credit_note_id);expect(r).toMatchObject({debt_reduction:1000,credit_amount:0});janUSD.outstanding-=1000;oracle.post('USD',[['returns',1000,0],['receivable',0,1000]]);await oracle.check('credit note confirmed');await replay(()=>confirmCreditNote(ctx(),d.credit_note_id),r);
    const a=await createAdSpendAccount(ctx(),{platform:'meta',platform_account_id:'fake_finance_account',currency:'USD',sync_start_date:'2026-01-01',active:true});adAccount=a.account_id;await oracle.check('ad account');
    await spend(1000,1000,'2026-01-15T09:00:00.000Z');await spend(800,-200,'2026-01-15T10:00:00.000Z');
  });
  phase('SIM-FIN-003','January expenses and first payroll partial settlements',3,async()=>{
    at('2026-01-31');const software=await expense('software','USD',1000,'2026-01-16');await expensePay(software,400);
    const training=await expense('training','EGP',2000,'2026-01-20');await expensePay(training,1000);
    firstPayroll=await payroll(usd,2400,'2026-01-01','2026-01-31');await payrollPay(firstPayroll,1000);
  });
  phase('SIM-FIN-004','close month one, then defer a late January expense',4,async()=>{
    at('2026-02-01');await close('2026-01');at('2026-02-15');await expense('gateway_fees','USD',500,'2026-01-30',true);
  });
  phase('SIM-FIN-005','February invoices, payments and cash correction reversal',5,async()=>{
    febUSD=await invoice(usd,1);febEGP=await invoice(egp,1);firstPaymentId=await pay(febUSD,4000);await pay(febEGP,6000);
    const input={payment_id:firstPaymentId,currency:'USD',mode:'cash_correction',reason_code:'recording_error',idempotency_key:key()},r=await reversePayment(ctx(),input);
    expect(r.credit_lot_id).toBeNull();febUSD.outstanding+=4000;oracle.post('USD',[['receivable',4000,0],['cash',0,4000]]);await oracle.check('payment reversed');await replay(()=>reversePayment(ctx(),input),r);
  });
  phase('SIM-FIN-006','February expenses, unpaid void and second payroll',6,async()=>{
    at('2026-02-28');const marketing=await expense('marketing','EGP',3000,'2026-02-17');await expensePay(marketing,1500);
    const misc=await expense('other_expense','USD',700,'2026-02-18'),v={expense_id:misc.id,expected_version:2,reason_code:'correction'},r=await voidExpense(ctx(),v);
    misc.outstanding=0;oracle.post('USD',[['expense_payable',700,0],['other_expense',0,700]]);await oracle.check('unpaid expense void');await replay(()=>voidExpense(ctx(),v),r);
    const p=await payroll(egp,6000,'2026-02-01','2026-02-28');await payrollPay(p,2000);
  });
  phase('SIM-FIN-007','close month two, March revenue and sixth expense',7,async()=>{
    at('2026-03-01');await close('2026-02');at('2026-03-15');marUSD=await invoice(usd,2);marEGP=await invoice(egp,2);await pay(marUSD,9000);await pay(marEGP,7000);await expense('charity','EGP',800);
  });
  phase('SIM-FIN-008','final documents, independent currency balances and locks',8,async()=>{
    expect(oracle.invoices).toHaveLength(6);expect(oracle.expenses).toHaveLength(6);expect(oracle.payroll).toHaveLength(2);
    expect(oracle.invoices.map(x=>x.outstanding)).toEqual([5000,0,9000,12000,0,11000]);
    expect(oracle.expenses.map(x=>x.outstanding)).toEqual([600,1000,500,1500,0,800]);expect(oracle.payroll.map(x=>x.outstanding)).toEqual([1400,4000]);
    expect(await readPeriodState(ctx('owner'),'2026-01')).toMatchObject({locked:true,version:1});expect(await readPeriodState(ctx('owner'),'2026-02')).toMatchObject({locked:true,version:1});expect(await readPeriodState(ctx('owner'),'2026-03')).toMatchObject({locked:false,version:0});
    await oracle.check('final before adversarial closed-period probe');
  });
  // Keep Phase H settled read checks before the intentionally dirty legacy receipt, regardless of ID order.
  phase('SIM-FIN-010','Phase H trial balances and bounded pagination against scenario oracle',9,()=>trialReports(oracle));
  phase('SIM-FIN-011','Phase H income, cash, source and cumulative control balances per currency',10,financialReports);
  phase('SIM-FIN-012','Phase H every journal drill-down, trace references and redaction',11,journalDrillDown);
  phase('SIM-FIN-013','Phase H clean close checklist, owner versus admin actions',12,cleanChecklist);
  phase('SIM-FIN-009','legacy closed-period receipt retains source, refuses ledger posting and blocks close',13,async()=>{
    // Phase B intentionally keeps legacy writers unchanged. This terminal probe must not reopen or shift a locked period.
    const v={family_id:usd.family_id,currency:'USD',amount:1,paid_at:'2026-01-31T12:00:00.000Z',idempotency_key:key(),allocations:[{invoice_id:janUSD.id,amount:1}]};
    const ledger=async():Promise<unknown[]>=>Promise.all(['journal_entries','journal_lines','period_lock_actions','period_locks'].map(t=>rows('SELECT * FROM '+t+' ORDER BY id')));
    const before=await ledger(),p=await record(ctx(),v);
    expect(await rows('SELECT id,family_id,currency,amount,paid_at FROM payments WHERE id=?',p.payment_id)).toEqual([{id:p.payment_id,family_id:v.family_id,currency:'USD',amount:1,paid_at:v.paid_at}]);
    expect(await rows('SELECT invoice_id,currency,amount FROM payment_allocations WHERE payment_id=?',p.payment_id)).toEqual([{invoice_id:janUSD.id,currency:'USD',amount:1}]);
    expect(await readInvoiceCredit(ctx('owner'),janUSD.id)).toMatchObject({currency:'USD',outstanding:4999});expect(await ledger()).toEqual(before);
    await replay(()=>record(ctx(),v),p);
    const e=await one<{id:string}>("SELECT id FROM events WHERE name='payment.recorded' AND json_extract(payload_json,'$.paymentId')=?",p.payment_id);
    expect(await dispatchEvent(env,rt,e.id,new Date(instant()))).toBe('retry');
    expect(await one<{status:string;attempts:number}>('SELECT status,attempts FROM events WHERE id=?',e.id)).toEqual({status:'failed',attempts:1});
    expect(await rows("SELECT event_id FROM event_handlers_done WHERE event_id=? AND handler='billing.onLedgerPaymentRecorded'",e.id)).toEqual([]);
    expect(await ledger()).toEqual(before);expect(await rows("SELECT id FROM journal_entries WHERE source_type='payment' AND source_id=?",p.payment_id)).toEqual([]);
    const issue={source_type:'payment',source_id:p.payment_id,issue:'missing'};
    expect(await reconcileLedger(ctx('owner'),{limit:100,after:null})).toEqual({issues:[issue],next_cursor:null});
    await rejected(()=>backfillLedgerSource(ctx('owner'),{source_type:'payment',source_id:p.payment_id}));
    await rejected(()=>changePeriodLock(ctx('owner'),{period:'2026-03',action:'close',expected_version:0,expected_locked:false}));
    expect(await ledger()).toEqual(before);expect(await readPeriodState(ctx('owner'),'2026-01')).toEqual({period:'2026-01',version:1,locked:true});
    expect(await readPeriodState(ctx('owner'),'2026-02')).toEqual({period:'2026-02',version:1,locked:true});expect(await readPeriodState(ctx('owner'),'2026-03')).toEqual({period:'2026-03',version:0,locked:false});
    console.log(JSON.stringify({phase:'I',id:'SIM-FIN-009',outcome:'documented_legacy_gap',issue,closed_periods_unchanged:true,posting_deferred:false}));
  });
  phase('SIM-FIN-014','Phase H global close blocked while posted-only balances remain unchanged',14,()=>blockedChecklist(oracle));
});
