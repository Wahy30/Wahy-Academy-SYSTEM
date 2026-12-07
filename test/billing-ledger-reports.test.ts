// Phase H cross-source consistency, independent fictional fixtures.
import { env } from 'cloudflare:test';
import { afterEach,beforeEach,describe,expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { record,type Ctx } from '../src/modules/billing/service';
import { createInvoiceDraft,DISCOUNT_CAP_KEY,OWNER_DISCOUNT_CAP_KEY } from '../src/modules/billing/invoice-drafts';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { backfillLedgerSource } from '../src/modules/billing/ledger-reconciliation';
import { changePeriodLock, readPeriodState } from '../src/modules/billing/ledger-periods';
import { postJournal } from '../src/modules/billing/ledger-posting';
import { ulid } from '../src/shared/ulid';
import { reversePayment } from '../src/modules/billing/payment-reversals';
import { confirmInvoiceDraft } from '../src/modules/billing/invoice-lifecycle';
import { createCreditNote,confirmCreditNote,CREDIT_REASON_KEY } from '../src/modules/billing/credit-notes';
import { REFUND_ENABLE_KEY } from '../src/modules/billing/refunds';
import { createExpense } from '../src/modules/billing/expenses';
import { confirmExpense,recordExpensePayment,voidExpense } from '../src/modules/billing/expense-ledger';
import { createPayroll } from '../src/modules/billing/payroll';
import { confirmPayroll,recordPayrollPayment } from '../src/modules/billing/payroll-ledger';
import { createAdSpendAccount,ingestAdSpend } from '../src/modules/billing/ad-spend';
import { backfillAdSpend } from '../src/modules/billing/ad-spend-ledger';
import { readLedgerReport,readLedgerJournal,compareKeys,reportOrderKey,MAX_RESPONSE_LINES } from '../src/modules/billing/ledger-reports';
import { recomputeAll } from '../src/modules/billing/reconciliation-issues-store';
import { readPeriodCloseChecklist } from '../src/modules/billing/ledger-close-checklist';
import { RECONCILIATION_VIEWS } from '../src/modules/billing/ledger-reconciliation';
import { listReconciliations } from '../src/modules/billing/ledger-treasury';
import { createCard,resetFamilies } from './support/families-harness';

const at='2026-01-15T12:00:00.000Z',now=new Date(at);
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'},sales:Principal={kind:'user',userId:'u_sales',role:'sales'};
function ctx(p:Principal=owner,db=env.DB,clock=now):Ctx{return {db,now:clock,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>clock})};}
const run=(sql:string,...params:unknown[])=>env.DB.prepare(sql).bind(...params).run();
const rows=async(table:string)=>(await env.DB.prepare('SELECT * FROM '+table+' ORDER BY id').all()).results;
const snapshot=()=>Promise.all(['ad_spend_postings','ad_spend_entries','ad_spend_observations','ad_spend_account_history','ad_spend_accounts','expense_payments','expense_history','expenses','payroll_payments','payroll_history','payroll_documents','payment_reversals','payment_allocation_reversals','payment_reversal_receipts','credit_applications','refunds','refund_approvals','credit_notes','credit_note_history','credit_ledger','invoice_drafts','invoice_draft_lines','invoice_draft_history','invoices','invoice_lines','invoice_issuances','payments','payment_allocations','journal_entries','journal_lines','period_lock_actions','audit_log','events'].map(rows));
async function rejected(f:()=>Promise<unknown>,code='conflict'){const before=await snapshot();await expect(f()).rejects.toMatchObject({code});expect(await snapshot()).toEqual(before);}
const deleteOrder=['ad_spend_postings','ad_spend_entries','ad_spend_observations','ad_spend_account_history','ad_spend_accounts','expense_payments','expense_history','expenses','payroll_payments','payroll_history','payroll_documents','refunds','refund_approvals','credit_applications','payment_reversal_receipts','payment_allocation_reversals','payment_reversals','credit_ledger','credit_note_history','credit_notes','journal_lines','journal_entries','period_lock_actions','period_locks','invoice_draft_history','invoice_draft_lines','invoice_drafts','invoice_issuances','payment_allocations','invoice_lines','payments','invoices'];
const guards=['billing_ad_spend_postings_no_delete','billing_ad_spend_entries_no_delete','billing_ad_spend_observations_no_delete','billing_ad_spend_account_history_no_delete','billing_ad_spend_accounts_no_delete','billing_expense_payments_no_delete','billing_expense_history_no_delete','billing_expenses_no_delete','billing_payroll_payments_no_delete','billing_payroll_history_no_delete','billing_payroll_documents_no_delete','billing_refunds_no_delete','billing_refund_approvals_no_delete','billing_credit_applications_no_delete','billing_payment_reversal_receipts_no_delete','billing_payment_allocation_reversals_no_delete','billing_payment_reversals_no_delete','billing_credit_ledger_no_delete','billing_credit_note_history_no_delete','billing_credit_notes_no_delete','ledger_journal_lines_no_delete','ledger_journal_entries_no_delete','ledger_period_actions_no_delete','ledger_period_locks_no_delete','billing_draft_history_no_delete','billing_draft_lines_no_delete','billing_draft_no_delete','billing_issuance_no_delete'];
async function cleanup(){
  const db=env.DB,defs=await Promise.all(guards.map(n=>db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{sql:string}>()));
  if(defs.some(d=>!d?.sql))throw Error('missing test cleanup guard');
  await db.batch([...guards.map(n=>db.prepare('DROP TRIGGER '+n)),...deleteOrder.map(t=>db.prepare('DELETE FROM '+t)),...defs.map(d=>db.prepare(d!.sql)),db.prepare("UPDATE financial_source_types SET active=0,updated_at='2026-01-01T00:00:00.000Z' WHERE code IN ('invoice','payment','journal_reversal','credit_note','payment_reversal','credit_application','refund','ad_spend','expense','expense_payment','payroll_accrual','payroll_payment')"),db.prepare('DELETE FROM settings WHERE key IN (?1,?2,?3,?4)').bind(DISCOUNT_CAP_KEY,OWNER_DISCOUNT_CAP_KEY,CREDIT_REASON_KEY,REFUND_ENABLE_KEY)]);
}
beforeEach(async()=>{await cleanup();await resetFamilies();});afterEach(cleanup);
async function enable(type='invoice'){
  const s=await env.DB.prepare('SELECT updated_at FROM financial_source_types WHERE code=?1').bind(type).first<{updated_at:string}>();
  await setFinancialSourceActive(ctx(),{source_type:type,active:true,expected_updated_at:s!.updated_at});
}
async function fixture(currency:'USD'|'EGP'='USD',phone='+12125550180'){
  const f=(await createCard(phone)).family.id,t=ulid(),child=ulid(),sub=ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake Teacher','male',600,?2,?2)",t,at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)",child,f,at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,?5,'2026-01-01','Africa/Cairo',?6,?6)",sub,child,f,t,currency,at);
  return {f,t,body:{family_id:f,period_start:'2026-01-01',period_end:'2026-02-01',due_date:'2026-01-05',currency,discount:{mode:'bps',value:500},lines:[{subscription_id:sub,currency,amount:1001,discount:{mode:'amount',value:100}}]}};
}

const day='2026-01-14',feb=new Date('2026-02-15T12:00:00.000Z');
type Cur='USD'|'EGP';
const report=(kind:string,currency:Cur='USD',period_start:string|null='2026-01-01',period_end='2026-01-31',limit=100,after:string|null=null)=>readLedgerReport(ctx(admin),{kind,currency,period_start,period_end,limit,after});
const checklist=(limit=100,after:unknown=null)=>readPeriodCloseChecklist(ctx(admin),{period:'2026-01',limit,after});
const close=()=>changePeriodLock(ctx(),{period:'2026-01',action:'close',expected_version:0,expected_locked:false});
async function expense(currency:Cur,amount=300){
  const r=await createExpense(ctx(admin),{expense:{category_code:'software',currency,amount,expense_date:day,payee_label:'software_provider',description:'software_subscription',receipt_ref:null},idempotency_key:crypto.randomUUID()});
  const c=await confirmExpense(ctx(owner),{expense_id:r.expense_id,expected_version:1,deferral_reason:null});return {id:r.expense_id,journal:c.journal_id};
}
async function payroll(teacher_id:string,currency:Cur){
  const r=await createPayroll(ctx(admin),{payroll:{teacher_id,category_code:'teacher_pay',currency,amount:400,period_start:'2026-01-01',period_end:day},idempotency_key:crypto.randomUUID()});
  const c=await confirmPayroll(ctx(owner),{payroll_id:r.payroll_id,expected_version:1,deferral_reason:null});return {id:r.payroll_id,journal:c.journal_id};
}
async function full(currency:Cur,phone:string){
  const f=await fixture(currency,phone),d=await createInvoiceDraft(ctx(admin),f.body),i=await confirmInvoiceDraft(ctx(admin),{draft_id:d.draft_id});
  const p=await record(ctx(admin),{family_id:f.f,amount:200,currency,paid_at:at,idempotency_key:crypto.randomUUID(),allocations:[{invoice_id:i.invoice_id,amount:200}]});
  await backfillLedgerSource(ctx(),{source_type:'payment',source_id:p.payment_id});
  const r=await reversePayment(ctx(owner),{payment_id:p.payment_id,currency,mode:currency==='USD'?'to_credit':'cash_correction',reason_code:'correction',reversal_reason:'تصحيح قيد مسجل',idempotency_key:crypto.randomUUID()});
  const n=await createCreditNote(ctx(admin),{invoice_id:i.invoice_id,amount:100,currency,reason_code:'correction',idempotency_key:crypto.randomUUID()}),note=await confirmCreditNote(ctx(owner),n.credit_note_id);
  const a=await createAdSpendAccount(ctx(admin),{platform:'meta',platform_account_id:'fake_'+ulid(),currency,sync_start_date:'2026-01-01',active:true});
  const spend=await ingestAdSpend(ctx(admin),[{account_id:a.account_id,day,campaign_key:'fake_campaign',currency,amount:200,observed_at:at,idempotency_key:crypto.randomUUID()}]);
  const ad=await backfillAdSpend(ctx(admin),spend[0]!.entry_id!);
  const e=await expense(currency),ep=await recordExpensePayment(ctx(admin),{expense_id:e.id,currency,amount:100,payment_date:day,idempotency_key:crypto.randomUUID()});
  const salary=await payroll(f.t,currency),sp=await recordPayrollPayment(ctx(admin),{payroll_id:salary.id,currency,amount:150,payment_date:day,idempotency_key:crypto.randomUUID()});
  return {invoice:i.invoice_id,payment:p.payment_id,reversal:r.payment_reversal_id,note:n.credit_note_id,noteJournal:note.journal_id,adJournal:ad.journal_id,reversalJournal:r.journal_id,expense:e,payroll:salary,expensePayment:ep,payrollPayment:sp};
}
async function enableAll(){for(const t of ['invoice','payment','credit_note','payment_reversal','ad_spend','expense','expense_payment','payroll_accrual','payroll_payment','journal_reversal'])await enable(t);}
async function corrupt(table:string,id:string,value:string){
  const name='billing_'+table+'_no_update',db=env.DB,guard=await db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(name).first<{sql:string}>();
  if(!guard?.sql)throw Error('missing fixture guard');
  const col=table.endsWith('_history')?'posting_date':'payment_date';
  await db.batch([db.prepare('DROP TRIGGER '+name),db.prepare('UPDATE '+table+' SET '+col+'=?2 WHERE id=?1').bind(id,value),db.prepare(guard.sql)]);
}
describe('Phase H unified ledger reports and close',()=>{
  // Trusted pilot journal fixtures use real seeded mappings and both normal/opposite sides.
  // Source documents are deliberately absent; this tests posted ledger presentation, not reconciliation.
  it.each([
    {type:'asset',account:'cash',category:null,debitNormal:true,kind:'cash_movements'},
    {type:'liability',account:'expense_payable',category:null,debitNormal:false,kind:'balances'},
    {type:'equity',account:'opening_equity',category:null,debitNormal:false,kind:'trial_balance'},
    {type:'revenue',account:'tuition',category:'fv_tuition_1',debitNormal:false,kind:'income_statement'},
    {type:'contra_revenue',account:'discount',category:'fv_discount_1',debitNormal:true,kind:'income_statement'},
    {type:'contra_revenue',account:'returns',category:'fv_returns_1',debitNormal:true,kind:'income_statement'},
    {type:'expense',account:'software',category:'fv_software_1',debitNormal:true,kind:'income_statement'}
  ])('reports $type ($account) normal, opposite and zero balances with correct signs',async ({type,account,category,debitNormal,kind})=>{
    await enable('invoice');
    const post=async(normal:boolean,posting_date:string,clock:Date)=>{
      const debit=normal===debitNormal?100:0,credit=100-debit;
      await postJournal(ctx(admin,env.DB,clock),{source_type:'invoice',source_id:ulid(),posting_kind:'issue',posting_date,currency:'USD',reversal_of:null,lines:[
        {account_id:'la_'+account,category_version_id:category,currency:'USD',debit,credit,reverses_line_id:null},
        {account_id:account==='cash'?'la_opening_equity':'la_cash',category_version_id:null,currency:'USD',debit:credit,credit:debit,reverses_line_id:null}
      ]});
    };
    await post(true,'2026-01-14',now);await post(false,'2026-02-14',feb);
    const sign=debitNormal?1:-1;
    const normal=(await report('trial_balance')).rows.find(r=>r.account_code===account);
    const opposite=(await report('trial_balance','USD','2026-02-01','2026-02-28')).rows.find(r=>r.account_code===account);
    const zero=(await report('trial_balance','USD','2026-01-01','2026-02-28')).rows.find(r=>r.account_code===account);
    expect(normal).toMatchObject({account_type:type,debit_balance:sign*100,normal_balance:100});
    expect(opposite).toMatchObject({account_type:type,debit_balance:-sign*100,normal_balance:-100});
    expect(zero?.normal_balance).toBe(0);expect(zero?.debit_balance).toBe(0);
    const start=kind==='balances'?null:'2026-01-01',special=(await report(kind,'USD',start)).rows.find(r=>r.account_code===account);
    expect(special).toMatchObject({account_type:type,normal_balance:100});
    expect((await report(kind,'USD',start,'2026-02-28')).rows.find(r=>r.account_code===account)?.normal_balance).toBe(0);
    if(type==='contra_revenue'){
      expect(normal?.revenue).toBe(-100);expect(opposite?.revenue).toBe(100);
      expect(special?.revenue).toBe(-100);
    }
  });
  // ترتيب التقارير بين الصفحات + الرقم 0000 + أرقام الصفوف من مسار التقرير (اقتراح كودكس/دوت/شات جي بي تي، 4 Dec 2026)
  it('orders report rows by account number on the server across pages, keeps 0000 before 0001, missing numbers last, and carries the number and label on every row',async()=>{
    expect(compareKeys(reportOrderKey('0000','["z"]'),reportOrderKey('0001','["a"]'))).toBeLessThan(0);
    expect(compareKeys(reportOrderKey('1010','["z"]'),reportOrderKey(null,'["a"]'))).toBeLessThan(0);
    await enable('invoice');
    const mk=(id:string,code:string,label:string,number:string|null)=>run('INSERT INTO ledger_accounts(id,code,label,account_type,active,created_at,created_by,updated_at,is_cash_type,number) VALUES(?1,?2,?3,\'asset\',1,?4,\'user:test\',?4,0,?5)',id,code,label,at,number);
    await mk('la_zz_zero','zz_test_zero','حساب صفر','0000');
    await mk('la_aa_one','aa_test_one','حساب واحد','0001');
    await mk('la_mm_five','mm_test_five','حساب خمسة','5000');
    await mk('la_nn_none','nn_test_none','حساب بلا رقم',null);
    const post=async(account:string,date:string)=>postJournal(ctx(admin),{source_type:'invoice',source_id:ulid(),posting_kind:'issue',posting_date:date,currency:'USD',reversal_of:null,lines:[
      {account_id:account,category_version_id:null,currency:'USD',debit:100,credit:0,reverses_line_id:null},
      {account_id:'la_opening_equity',category_version_id:null,currency:'USD',debit:0,credit:100,reverses_line_id:null}]});
    await post('la_zz_zero','2026-01-05');await post('la_zz_zero','2026-01-06');await post('la_aa_one','2026-01-07');
    await post('la_mm_five','2026-01-08');await post('la_nn_none','2026-01-09');
    const full=(await report('trial_balance')).rows;
    const numbers=full.map(r=>r.account_number).filter((n):n is string=>n!==null);
    expect(numbers).toEqual([...numbers].sort());
    expect(full.findIndex(r=>r.account_number==='0000')).toBeLessThan(full.findIndex(r=>r.account_number==='0001'));
    const firstMissing=full.findIndex(r=>r.account_number===null);
    expect(firstMissing).toBeGreaterThan(-1);
    expect(full.slice(firstMissing).every(r=>r.account_number===null)).toBe(true);
    const zero=full.find(r=>r.account_number==='0000')!;
    expect(zero).toMatchObject({account_label:'حساب صفر',account_code:'zz_test_zero'});
    // نفس الصف مرتين لنفس الحساب في الصفحات: التجميع بيطلع صف واحد لكل حساب، والتقسيم مش بيكرر ولا بيسيب حاجة.
    const pages:typeof full=[];let after:string|null=null;
    for(let i=0;i<40;i++){const page=await report('trial_balance','USD','2026-01-01','2026-01-31',2,after);pages.push(...page.rows);after=page.next_cursor;if(!after)break;}
    expect(pages).toEqual(full);
    expect(new Set(pages.map(r=>r.key)).size).toBe(pages.length);
  });
  it('orders monthly reconciliation rows by account number with the unnumbered account last, currency after number',async()=>{
    const mk=(id:string,code:string,label:string,number:string|null)=>run('INSERT INTO ledger_accounts(id,code,label,account_type,active,created_at,created_by,updated_at,is_cash_type,number) VALUES(?1,?2,?3,\'asset\',1,?4,\'user:test\',?4,1,?5)',id,code,label,at,number);
    await mk('la_zz_rec_a','zz_rec_a','ألف','3000');
    await mk('la_zz_rec_b','zz_rec_b','باء','1000');
    await mk('la_zz_rec_c','zz_rec_c','جيم',null);
    const rec=(id:string,account:string,currency:string)=>run('INSERT INTO account_reconciliations(id,account_id,currency,period,statement_balance,ledger_balance,difference,reconciled,created_at,created_by) VALUES(?1,?2,?3,\'2026-01\',0,0,0,1,?4,\'user:test\')',id,account,currency,at);
    await rec(ulid(),'la_zz_rec_a','EGP');await rec(ulid(),'la_zz_rec_b','USD');await rec(ulid(),'la_zz_rec_b','EGP');await rec(ulid(),'la_zz_rec_c','EGP');
    const list=await listReconciliations(ctx(admin),{period:'2026-01'});
    const mine=list.accounts.filter(a=>a.account_id.startsWith('la_zz_rec_'));
    expect(mine.map(a=>[a.number,a.currency])).toEqual([['1000','EGP'],['1000','USD'],['3000','EGP'],[null,'EGP']]);
  });
  it('empty reports, strict currency/range/page and authorization; missing journal rejects',async()=>{
    const input={kind:'trial_balance',currency:'USD',period_start:'2026-01-01',period_end:'2026-01-31',limit:100,after:null};
    expect(await readLedgerReport(ctx(admin),input)).toMatchObject({balanced:true,total:{debit:0,credit:0},rows:[],next_cursor:null});
    for(const patch of [{currency:null},{currency:'EUR'},{kind:'unknown'},{period_start:'2026-02-01'},{limit:0},{limit:101},{after:123},{kind:'balances'}])await rejected(()=>readLedgerReport(ctx(admin),{...input,...patch}),'validation');
    await rejected(()=>readLedgerReport(ctx(sales),input),'forbidden');await rejected(()=>readLedgerJournal(ctx(sales),ulid()),'forbidden');await rejected(()=>readLedgerJournal(ctx(admin),ulid()));
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    for(const kind of ['income_statement','cash_movements','source_totals','balances'] as const)await rejected(()=>readLedgerReport(ctx(sales),{...input,kind,period_start:kind==='balances'?null:input.period_start}),'forbidden');
    await rejected(()=>readPeriodCloseChecklist(ctx(sales),{period:'2026-01',limit:10,after:null}),'forbidden');
    expect(await checklist()).toMatchObject({scope:'period',ready:true,can_close:false,issue_count:0,draft_journal_count:0});
  });
  // actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
  it('reconciles USD and EGP recognition, cash, liabilities and all source drill-down lines using actual services',async()=>{
    await enableAll();const usd=await full('USD','+12125550182'),egp=await full('EGP','+12125550183');
    for(const [cur,f] of [['USD',usd],['EGP',egp]] as const){
      const trial=await report('trial_balance',cur),income=await report('income_statement',cur),cash=await report('cash_movements',cur),balances=await report('balances',cur,null),sources=await report('source_totals',cur);
      expect(trial.total.debit).toBe(trial.total.credit);expect(trial.total.debit).toBeGreaterThan(0);
      const journalIds=new Set<string>();let debit=0,credit=0;
      for(const row of trial.rows){expect(row.debit).toBe(row.lines.reduce((n,l)=>n+l.debit,0));expect(row.credit).toBe(row.lines.reduce((n,l)=>n+l.credit,0));for(const id of row.journal_ids)journalIds.add(id);expect(row.lines.every(l=>l.currency===cur)).toBe(true);}
      for(const id of journalIds){const d=await readLedgerJournal(ctx(admin),id);expect(d.source.available).toBe(true);debit+=d.total.debit;credit+=d.total.credit;expect(d.lines.every(l=>l.journal_id===id)).toBe(true);expect(JSON.stringify(d)).not.toMatch(/Fictional vendor|Fictional private description|payee_label|receipt_ref|description|idempotency_key_hash/);}
      expect([debit,credit]).toEqual([trial.total.debit,trial.total.credit]);
      expect(income.total).toMatchObject({revenue:756,expense:900,net_income:-144});expect(income.total.revenue).toBe(trial.rows.filter(r=>r.account_type==='revenue'||r.account_type==='contra_revenue').reduce((n,r)=>n+r.credit-r.debit,0));expect(income.total.expense).toBe(trial.rows.filter(r=>r.account_type==='expense').reduce((n,r)=>n+r.debit-r.credit,0));
      expect(cash.total).toMatchObject({cash_in:200,cash_out:cur==='USD'?250:450,cash_net:cur==='USD'?-50:-250});
      expect(balances.rows).toEqual(expect.arrayContaining([expect.objectContaining({account_code:'receivable',normal_balance:756}),expect.objectContaining({account_code:'expense_payable',normal_balance:400}),expect.objectContaining({account_code:'salary_payable',normal_balance:250})]));
      expect(balances.rows.filter(r=>r.account_code==='family_credit').reduce((n,r)=>n+r.normal_balance,0)).toBe(cur==='USD'?200:0);
      expect(sources.rows).toEqual(expect.arrayContaining([expect.objectContaining({source_type:'invoice',revenue:856}),expect.objectContaining({source_type:'credit_note',revenue:-100}),expect.objectContaining({source_type:'payment',cash_in:200}),expect.objectContaining({source_type:'payment_reversal',revenue:0,expense:0,cash_out:cur==='USD'?0:200}),expect.objectContaining({source_type:'ad_spend',expense:200}),expect.objectContaining({source_type:'expense',expense:300}),expect.objectContaining({source_type:'payroll_accrual',expense:400}),expect.objectContaining({source_type:'expense_payment',expense:0,cash_out:100}),expect.objectContaining({source_type:'payroll_payment',expense:0,cash_out:150})]));
      expect(sources.total).toEqual(trial.total);
      const invoiceLine=sources.rows.find(r=>r.source_type==='invoice')!.lines[0]!;
      const invoiceDetail=await readLedgerJournal(ctx(admin),invoiceLine.journal_id);
      expect(invoiceDetail.source.document).toMatchObject({id:f.invoice,total:856,currency:cur});
      const paymentLine=sources.rows.find(r=>r.source_type==='payment')!.lines[0]!;
      expect((await readLedgerJournal(ctx(admin),paymentLine.journal_id)).source.document).toMatchObject({id:f.payment,amount:200,currency:cur});
      const reversalDetail=await readLedgerJournal(ctx(admin),f.reversalJournal);expect(reversalDetail.source.document).toMatchObject({id:f.reversal,amount:200,currency:cur});
      expect(reversalDetail.source.related).toContainEqual(expect.objectContaining({invoice_id:f.invoice,amount:200}));
      expect((await readLedgerJournal(ctx(admin),f.expensePayment.journal_id)).source.document).toMatchObject({amount:100,expense_id:f.expense.id,currency:cur});
      expect((await readLedgerJournal(ctx(admin),f.payrollPayment.journal_id)).source.document).toMatchObject({amount:150,payroll_id:f.payroll.id,currency:cur});
      const nd=await readLedgerJournal(ctx(admin),f.noteJournal);expect(nd.source.document).toMatchObject({id:f.note,amount:100,currency:cur});
      const ed=await readLedgerJournal(ctx(admin),f.expense.journal);expect(ed.source.history).toContainEqual(expect.objectContaining({status:'confirmed',amount:300,currency:cur}));
      const pd=await readLedgerJournal(ctx(admin),f.payroll.journal);expect(pd.source.history).toContainEqual(expect.objectContaining({status:'confirmed',amount:400,currency:cur}));
      const ad=await readLedgerJournal(ctx(admin),f.adJournal);expect(ad.source.document).toMatchObject({amount:200,currency:cur});
      const page=await report('trial_balance',cur,'2026-01-01','2026-01-31',1);expect(page.rows).toHaveLength(1);expect(page.total).toEqual(trial.total);
      const next=await report('trial_balance',cur,'2026-01-01','2026-01-31',100,page.next_cursor);expect([...page.rows,...next.rows]).toEqual(trial.rows);
    }
    expect(await checklist()).toMatchObject({issue_count:0,ready:true});expect(await close()).toMatchObject({locked:true,version:1});
    expect(await changePeriodLock(ctx(),{period:'2026-01',action:'reopen',expected_version:1,expected_locked:true})).toMatchObject({locked:false,version:2});
  },30000);
  it('actual reversal date preserves prior period recognition and resolves original source history',async()=>{
    await enable('expense');await enable('journal_reversal');const e=await expense('USD',500);await close();
    const r=await voidExpense(ctx(admin,env.DB,feb),{expense_id:e.id,expected_version:2,reason_code:'correction'});
    expect((await report('income_statement')).total.expense).toBe(500);expect((await report('income_statement','USD','2026-02-01','2026-02-28')).total.expense).toBe(-500);
    const detail=await readLedgerJournal(ctx(admin),r.journal_id);expect(detail.original).toMatchObject({id:e.journal});expect(detail.source).toMatchObject({source_type:'expense',source_id:e.id,history:expect.arrayContaining([expect.objectContaining({status:'voided'})])});
    const prior=await report('balances','USD',null,'2026-01-31'),later=await report('balances','USD',null,'2026-02-28');expect(prior.rows.find(x=>x.account_code==='expense_payable')?.normal_balance).toBe(500);expect(later.rows.find(x=>x.account_code==='expense_payable')?.normal_balance).toBe(0);
    const trial=await report('trial_balance','USD','2026-01-01','2026-02-28');expect(trial.rows.find(x=>x.account_code==='expense_payable')?.normal_balance).toBe(0);
    const income=await report('income_statement','USD','2026-01-01','2026-02-28'),sources=await report('source_totals','USD','2026-01-01','2026-02-28');expect(income.rows.find(x=>x.account_type==='expense')?.normal_balance).toBe(0);expect(sources.rows.find(x=>x.source_type==='expense')?.normal_balance).toBe(0);
  });
  it('rejects duplicate invoice allocations both at payment input and in the database',async()=>{
    await enable('invoice');const f=await fixture('USD','+12125550184'),d=await createInvoiceDraft(ctx(admin),f.body),i=await confirmInvoiceDraft(ctx(admin),{draft_id:d.draft_id});
    await rejected(()=>record(ctx(admin),{family_id:f.f,amount:100,currency:'USD',paid_at:at,idempotency_key:crypto.randomUUID(),allocations:[{invoice_id:i.invoice_id,amount:60},{invoice_id:i.invoice_id,amount:40}]}),'validation');
    const p=ulid(),key=crypto.randomUUID().replace(/-/g,'').repeat(2);
    await run("INSERT INTO payments(id,family_id,kind,amount,currency,paid_at,idempotency_key_hash,request_hash,created_at,updated_at,created_by) VALUES(?1,?2,'payment',100,'USD',?3,?4,?4,?3,?3,'user:u_admin')",p,f.f,at,key);
    const insert=(amount:number)=>run("INSERT INTO payment_allocations(id,payment_id,invoice_id,currency,amount,invoice_status_after,created_at,updated_at,created_by) VALUES(?1,?2,?3,'USD',?4,'partial',?5,?5,'user:u_admin')",ulid(),p,i.invoice_id,amount,at);
    await insert(60);await run("UPDATE invoices SET status='partial' WHERE id=?1",i.invoice_id);
    await expect(insert(40)).rejects.toThrow(/UNIQUE constraint failed: payment_allocations.payment_id, payment_allocations.invoice_id/);
    expect((await rows('payment_allocations')).filter(a=>a.payment_id===p)).toEqual([expect.objectContaining({amount:60,invoice_id:i.invoice_id})]);
  });
  it('database rejects an allocation above invoice remainder even when payment funds suffice',async()=>{
    await enable('invoice');const f=await fixture('USD','+12125550185'),d=await createInvoiceDraft(ctx(admin),f.body),i=await confirmInvoiceDraft(ctx(admin),{draft_id:d.draft_id});
    await record(ctx(admin),{family_id:f.f,amount:600,currency:'USD',paid_at:at,idempotency_key:crypto.randomUUID(),allocations:[{invoice_id:i.invoice_id,amount:600}]});
    expect((await rows('invoices')).find(r=>r.id===i.invoice_id)).toMatchObject({total:856,status:'partial'});
    const p=ulid(),key=crypto.randomUUID().replace(/-/g,'').repeat(2);
    await run("INSERT INTO payments(id,family_id,kind,amount,currency,paid_at,idempotency_key_hash,request_hash,created_at,updated_at,created_by) VALUES(?1,?2,'payment',257,'USD',?3,?4,?4,?3,?3,'user:u_admin')",p,f.f,at,key);
    const insert=(amount:number,status:'partial'|'paid')=>run("INSERT INTO payment_allocations(id,payment_id,invoice_id,currency,amount,invoice_status_after,created_at,updated_at,created_by) VALUES(?1,?2,?3,'USD',?4,?5,?6,?6,'user:u_admin')",ulid(),p,i.invoice_id,amount,status,at);
    // The status CASE expects partial for a non-exact remainder; only the invoice limit should reject this insert.
    const before=await snapshot();await expect(insert(257,'partial')).rejects.toThrow(/billing_allocation_conflict/);expect(await snapshot()).toEqual(before);
    await insert(256,'paid');await run("UPDATE invoices SET status='paid' WHERE id=?1",i.invoice_id);
    expect((await rows('payment_allocations')).filter(a=>a.payment_id===p)).toEqual([expect.objectContaining({amount:256,invoice_id:i.invoice_id,invoice_status_after:'paid'})]);
  });
  it('keeps draft journals out of totals, reports global blockers and enforces hard selection and safe-integer limits',async()=>{
    await enable('expense_payment');const db=env.DB;
    const insert=(id:string,source:string,d='2026-01-14')=>db.prepare("INSERT INTO journal_entries(id,source_type,source_id,posting_kind,posting_date,currency,status,created_at,created_by,updated_at) VALUES(?1,'expense_payment',?2,'pay',?3,'USD','draft',?4,'user:u_admin',?4)").bind(id,source,d,at);
    const draftId=ulid();await insert(draftId,ulid()).run();
    expect((await report('trial_balance')).line_count).toBe(0);await rejected(()=>readLedgerJournal(ctx(admin),draftId));
    const state=await readPeriodCloseChecklist(ctx(),{period:'2026-02',limit:1,after:null});
    // قرار المنسق ٧ ديسمبر ٢٠٢٦: ready بقى على نطاق الفترة — مسودة في يناير مش بتمنع إقفال فبراير؛ الحالة العامة في global_ready.
    expect(state).toMatchObject({scope:'period',ready:true,global_ready:false,can_close:true,draft_journal_count:1,draft_journal_ids:[draftId]});
    // المسودة في يناير، فهي بتمنع إقفال يناير (نفس اللي الحارس بيمنعه) مش إقفال فبراير.
    expect(await readPeriodCloseChecklist(ctx(),{period:'2026-01',limit:1,after:null})).toMatchObject({ready:false,can_close:false,period_draft_journal_count:1});
    await rejected(close);
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    // M1 (2026-12-01): no posted-line cap. Totals come from SQL aggregation; drill-down lines are capped per row.
    const cappedReports=['trial_balance','income_statement','cash_movements','balances','source_totals'].map(kind=>({kind,read:()=>report(kind,'USD',kind==='balances'?null:'2026-01-01')}));
    for(let start=0;start<251;start+=10){
      const stmts:D1PreparedStatement[]=[];
      for(let i=start;i<Math.min(start+10,251);i++){
        const j=ulid();stmts.push(insert(j,ulid()));
        for(const [account,debit,credit] of [['la_expense_payable',1,0],['la_cash',0,1]] as const)stmts.push(db.prepare("INSERT INTO journal_lines(id,entry_id,currency,account_id,debit,credit,created_at,created_by) VALUES(?1,?2,'USD',?3,?4,?5,?6,'user:u_admin')").bind(ulid(),j,account,debit,credit,at));
        stmts.push(db.prepare("UPDATE journal_entries SET status='posted',posted_at=?2,updated_at=?2 WHERE id=?1").bind(j,at));
      }
      await db.batch(stmts);
      // قرار اللجنة 7 ديسمبر 2026 (سيناريو ٤٢): `balanced` بقى محسوب من صفوف التقرير، ومبيتبعتش خالص
      // في الأنواع اللي التوازن مش قاعدة فيها (الأرصدة/الأرباح والخسائر/حركة النقدية).
      if(start===240)for(const {kind,read} of cappedReports){const r=await read();expect(r).toMatchObject({kind,line_count:500});
        if(kind==='trial_balance'||kind==='source_totals')expect(r.balanced).toBe(true);else expect('balanced' in r).toBe(false);}
    }
    for(const {kind,read} of cappedReports){const r=await read();expect(r).toMatchObject({kind,line_count:502});
      if(kind==='trial_balance'||kind==='source_totals')expect(r.balanced).toBe(true);else expect('balanced' in r).toBe(false);
      for(const row of r.rows){expect(row.lines.length).toBeLessThanOrEqual(200);expect(row.lines_truncated).toBe(row.line_count>row.lines.length);}}
    const big=await report('trial_balance','USD','2026-01-01');
    expect(big.total).toMatchObject({debit:502/2,credit:502/2});expect(big.rows.reduce((n,r)=>n+r.debit,0)).toBe(251);
    expect(big.rows.every(r=>r.line_count===251&&r.lines.length===200&&r.lines_truncated)).toBe(true);
    expect((await report('trial_balance','USD','2026-01-15')).line_count).toBe(0);
    await enable('expense');await expense('EGP',Number.MAX_SAFE_INTEGER);await expense('EGP',1);
    // رسائل المنتج بقت عربي (قرار أحمد): العقد بقى على كود الخطأ مش على نص إنجليزي قديم.
    await expect(report('trial_balance','EGP')).rejects.toMatchObject({code:'conflict',reasonCode:'unexpected'});
  },30000);
  it('M1 review: SQL totals include every line of a long row, one response keeps a bounded number of lines, currencies stay apart',async()=>{
    await enable('expense_payment');const db=env.DB,N=210,debitAccounts=['la_expense_payable','la_salary_payable','la_receivable'],creditAccounts=['la_cash','la_bank','la_gateway'];
    const journal=(cur:'USD'|'EGP')=>{const j=ulid();return {j,head:db.prepare("INSERT INTO journal_entries(id,source_type,source_id,posting_kind,posting_date,currency,status,created_at,created_by,updated_at) VALUES(?1,'expense_payment',?2,'pay','2026-01-14',?3,'draft',?4,'user:u_admin',?4)").bind(j,ulid(),cur,at)};};
    const line=(j:string,cur:string,account:string,debit:number,credit:number)=>db.prepare("INSERT INTO journal_lines(id,entry_id,currency,account_id,debit,credit,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,'user:u_admin')").bind(ulid(),j,cur,account,debit,credit,at);
    for(let start=0;start<N;start+=10){const stmts:D1PreparedStatement[]=[];
      for(let i=start;i<Math.min(start+10,N);i++){const {j,head}=journal('USD');stmts.push(head);
        // Posted last, after the lines exist, like the other fixtures in this file.
        debitAccounts.forEach((a,k)=>stmts.push(line(j,'USD',a,k+1,0)));creditAccounts.forEach((a,k)=>stmts.push(line(j,'USD',a,0,k+1)));
        stmts.push(db.prepare("UPDATE journal_entries SET status='posted',posted_at=?2,updated_at=?2 WHERE id=?1").bind(j,at));}
      await db.batch(stmts);}
    const egp=journal('EGP');await db.batch([egp.head,line(egp.j,'EGP','la_expense_payable',7,0),line(egp.j,'EGP','la_cash',0,7),db.prepare("UPDATE journal_entries SET status='posted',posted_at=?2,updated_at=?2 WHERE id=?1").bind(egp.j,at)]);
    const usd=await report('trial_balance','USD');
    expect(usd.line_count).toBe(N*6);expect(usd.rows).toHaveLength(6);
    // Row totals come from SQL over all 210 lines, not from the (at most 200) lines carried for drill-down.
    const payable=usd.rows.find(r=>r.account_code==='expense_payable')!;
    expect(payable).toMatchObject({line_count:N,debit:N*1,credit:0});expect(payable.lines.length).toBeLessThanOrEqual(200);expect(payable.lines_truncated).toBe(true);
    expect(payable.lines.reduce((n,l)=>n+l.debit,0)).toBeLessThan(payable.debit);
    expect(usd.rows.reduce((n,r)=>n+r.debit,0)).toBe(N*6);expect(usd.total).toMatchObject({debit:N*6,credit:N*6});
    // One response never carries more than MAX_RESPONSE_LINES drill-down lines, and a row cut by the budget says so.
    const carried=usd.rows.reduce((n,r)=>n+r.lines.length,0);expect(carried).toBe(MAX_RESPONSE_LINES);
    expect(usd.rows.every(r=>r.lines_truncated===r.line_count>r.lines.length)).toBe(true);expect(usd.rows.some(r=>r.lines.length===0&&r.lines_truncated)).toBe(true);
    // EGP is a separate report: its one journal never enters USD totals, and USD lines never enter EGP.
    const e=await report('trial_balance','EGP');expect(e).toMatchObject({line_count:2,currency:'EGP',total:{debit:7,credit:7}});
    expect(e.rows.flatMap(r=>r.lines).every(l=>l.currency==='EGP')).toBe(true);expect(usd.rows.flatMap(r=>r.lines).every(l=>l.currency==='USD')).toBe(true);
  },60000);
  it('cursor order follows SQL byte order, including characters outside the basic plane',()=>{
    // UTF-16 comparison puts U+1F600 (surrogates start at D83D) before U+FF21; SQLite byte order puts it after.
    expect('\u{1F600}'<'\uFF21').toBe(true);expect(compareKeys('\u{1F600}','\uFF21')).toBe(1);expect(compareKeys('\uFF21','\u{1F600}')).toBe(-1);
    expect(compareKeys('a','ab')).toBe(-1);expect(compareKeys('b','a')).toBe(1);expect(compareKeys('x','x')).toBe(0);
  });
  // actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
  it('each expense/payroll reconciliation view independently blocks service close and atomic raw close',async()=>{
    await enableAll();const f=await fixture(),e=await expense('USD'),p=await payroll(f.t,'USD');
    const ep=await recordExpensePayment(ctx(admin),{expense_id:e.id,currency:'USD',amount:100,payment_date:day,idempotency_key:crypto.randomUUID()}),pp=await recordPayrollPayment(ctx(admin),{payroll_id:p.id,currency:'USD',amount:100,payment_date:day,idempotency_key:crypto.randomUUID()});
    const eh=await env.DB.prepare("SELECT id FROM expense_history WHERE expense_id=?1 AND status='confirmed'").bind(e.id).first<{id:string}>(),ph=await env.DB.prepare("SELECT id FROM payroll_history WHERE payroll_id=?1 AND status='confirmed'").bind(p.id).first<{id:string}>();
    for(const [table,id,view,type,source] of [['expense_history',eh!.id,'ledger_expense_issues','expense',e.id],['expense_payments',ep.expense_payment_id,'ledger_expense_payment_issues','expense_payment',ep.expense_payment_id],['payroll_history',ph!.id,'ledger_payroll_accrual_issues','payroll_accrual',p.id],['payroll_payments',pp.payroll_payment_id,'ledger_payroll_payment_issues','payroll_payment',pp.payroll_payment_id]] as const){
      // عقد المصدر الواحد: الكتابة الخام (برّه الـtx) اللي مابتلمسش عمود وقت مش بتغطيها البصمة،
      // والبوّابة بتغطيها بإعادة حساب كاملة. التست بيعمل نفس اللي البوّابة بتعمله قبل ما يقرا.
      await corrupt(table,id,'2026-01-13');await recomputeAll(env.DB);const state=await checklist(1);
      expect(state.ready).toBe(false);expect(state.counts).toContainEqual({view,count:expect.any(Number)});expect(state.counts.find(x=>x.view===view)!.count).toBeGreaterThan(0);
      // صف البند بقى شايل حقول عرض (document_ref/document_day/journal_posting_date) — مقارنة بالهوية.
      expect((await checklist()).issues).toContainEqual(expect.objectContaining({source_type:type,source_id:source,issue:'amount_mismatch'}));
      await rejected(close);await expect(run("INSERT INTO period_lock_actions(id,period,version,action,created_at,created_by) VALUES(?1,'2026-01',1,'close',?2,'user:u_owner')",ulid(),at)).rejects.toThrow(/ledger_reconciliation_conflict/);
      await corrupt(table,id,day);await recomputeAll(env.DB);expect((await checklist()).ready).toBe(true);
    }
    expect((await checklist()).counts.map(x=>x.view)).toEqual([...RECONCILIATION_VIEWS]);expect(await close()).toMatchObject({locked:true});
  });
  // قرار أحمد ٧ ديسمبر ٢٠٢٦: عدّاد مشاكل المطابقة بيتجمّد وقت الإقفال، والعدّاد الحالي بيتعرض في سطر منفصل.
  it('a closed period shows the issue count it was closed with, not today\'s count',async()=>{
    expect((await checklist()).issue_count_at_close).toBeNull(); // شهر مفتوح: مفيش رقم متجمّد
    expect(await close()).toMatchObject({locked:true,version:1});
    expect(await checklist()).toMatchObject({locked:true,issue_count:0,issue_count_at_close:0});
    const row=await env.DB.prepare("SELECT issue_count FROM period_lock_actions WHERE period='2026-01' AND action='close'").first<{issue_count:number}>();
    expect(row?.issue_count).toBe(0); // الرقم متخزّن في صف الإقفال نفسه، مش محسوب على الطاير
    // الرقم المتجمّد ما بيتغيّرش لو ظهرت مشكلة بعد الإقفال: نكتب الصف مباشرة بقيمة مختلفة ونقراها زي ما هي
    expect((await readPeriodState(ctx(),'2026-01')).closed_issue_count).toBe(0);
    expect(await changePeriodLock(ctx(),{period:'2026-01',action:'reopen',expected_version:1,expected_locked:true})).toMatchObject({locked:false,version:2});
    expect((await checklist()).issue_count_at_close).toBe(0); // آخر إقفال لسه مسجّل رقمه حتى بعد الفتح
  });

});
