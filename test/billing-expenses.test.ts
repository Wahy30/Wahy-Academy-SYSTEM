// Phase E fictional data only. Unconfirmed; money logic reviewed by ChatGPT only.
import { env } from 'cloudflare:test';
import { afterEach,beforeEach,describe,expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import type { Ctx } from '../src/modules/billing/service';
import { ulid } from '../src/shared/ulid';
import { createExpense,reviseExpense,cancelExpense,readExpenseDraft,expensePaymentInput } from '../src/modules/billing/expenses';
import { confirmExpense,recordExpensePayment,voidExpense,readExpense,readExpensesByPeriod } from '../src/modules/billing/expense-ledger';
import { postJournal,reverseJournal } from '../src/modules/billing/ledger-posting';
import { changePeriodLock } from '../src/modules/billing/ledger-periods';
import { reconcileLedger } from '../src/modules/billing/ledger-reconciliation';
import { createFinancialCategory,reviseFinancialCategory,setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { resetFamilies } from './support/families-harness';
const at='2026-01-15T12:00:00.000Z',now=new Date(at),day='2026-01-14';
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'},sales:Principal={kind:'user',userId:'u_sales',role:'sales'};
function ctx(p:Principal=admin,db=env.DB,clock=now):Ctx{return {db,now:clock,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>clock})};}
const run=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args).run();
const rows=async(t:string)=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY id').all()).results;
const tables=['expense_payments','expense_history','expenses'];
const snapshot=()=>Promise.all([...tables,'audit_log','journal_entries','journal_lines','period_lock_actions'].map(rows));
async function rejected(f:()=>Promise<unknown>,code='conflict'){const before=await snapshot();await expect(f()).rejects.toMatchObject({code});expect(await snapshot()).toEqual(before);}
async function cleanup(){
  const db=env.DB,names=[...tables.map(t=>'billing_'+t+'_no_delete'),'ledger_financial_category_history_no_delete','ledger_financial_categories_no_delete','ledger_journal_lines_no_delete','ledger_journal_entries_no_delete','ledger_period_actions_no_delete','ledger_period_locks_no_delete'],defs=await Promise.all(names.map(n=>db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{sql:string}>()));
  if(defs.some(d=>!d?.sql))throw Error('missing expense fixture guard');
  await db.batch([...names.map(n=>db.prepare('DROP TRIGGER '+n)),...tables.map(t=>db.prepare('DELETE FROM '+t)),db.prepare("DELETE FROM journal_lines WHERE entry_id IN (SELECT id FROM journal_entries WHERE source_type IN ('expense','expense_payment') OR (source_type='journal_reversal' AND reversal_of IN (SELECT id FROM journal_entries WHERE source_type='expense')))"),db.prepare("DELETE FROM journal_entries WHERE source_type IN ('expense','expense_payment') OR (source_type='journal_reversal' AND reversal_of IN (SELECT id FROM journal_entries WHERE source_type='expense'))"),db.prepare('DELETE FROM period_lock_actions'),db.prepare('DELETE FROM period_locks'),db.prepare("UPDATE financial_source_types SET active=0,updated_at='2026-01-01T00:00:00.000Z' WHERE code IN ('expense','expense_payment','journal_reversal')"),db.prepare("DELETE FROM financial_category_history WHERE category_id IN (SELECT id FROM financial_categories WHERE code GLOB 'fake_expense_*')"),db.prepare("DELETE FROM financial_categories WHERE code GLOB 'fake_expense_*'"),...defs.map(d=>db.prepare(d!.sql))]);
}
beforeEach(async()=>{await cleanup();await resetFamilies();});afterEach(cleanup);
const facts=(category_code='software',currency='USD',amount=1000)=>({category_code,currency,amount,expense_date:day,payee_label:'Fictional vendor',description:'Fictional service',receipt_ref:'fake_'+ulid()});
const input=(expense=facts())=>({expense,idempotency_key:crypto.randomUUID()});
const draft=async(expense=facts())=>(await createExpense(ctx(),input(expense))).expense_id;
const custom=async()=>{const code='fake_expense_'+ulid().toLowerCase(),r=await createFinancialCategory(ctx(owner),{code,category_type:'expense',label:'Fictional expense',account_id:'la_software',active:true});return {...r,code};};
describe('Phase E1 expense documents',()=>{
  it('creates and revises immutable snapshots, exact create replay and cancel replay are read-only',async()=>{
    const v=input(),r=await createExpense(ctx(),v),before=await snapshot();
    expect(await createExpense(ctx(),v)).toEqual(r);expect(await snapshot()).toEqual(before);
    await rejected(()=>createExpense(ctx(),{...v,expense:{...v.expense,amount:1001}}));await rejected(()=>createExpense(ctx(owner),v));
    const revision={expense_id:r.expense_id,expected_version:1,expense:{...v.expense,amount:1200,description:'Fictional revised service'}};
    expect(await reviseExpense(ctx(),revision)).toEqual({expense_id:r.expense_id,version:2});
    await rejected(()=>reviseExpense(ctx(),revision));
    const stable=await snapshot();expect(await reviseExpense(ctx(),{...revision,expected_version:2})).toEqual({expense_id:r.expense_id,version:2});expect(await snapshot()).toEqual(stable);
    const cancel={expense_id:r.expense_id,expected_version:2,reason_code:'correction'};
    expect(await cancelExpense(ctx(),cancel)).toEqual({expense_id:r.expense_id,version:3});
    const cancelled=await snapshot();expect(await cancelExpense(ctx(),cancel)).toEqual({expense_id:r.expense_id,version:3});expect(await snapshot()).toEqual(cancelled);
    expect((await rows('expense_history')).filter(h=>h.expense_id===r.expense_id).sort((a,b)=>Number(a.version)-Number(b.version))).toMatchObject([{version:1,amount:1000,status:'draft'},{version:2,amount:1200,status:'draft'},{version:3,amount:1200,status:'cancelled'}]);
    await rejected(()=>reviseExpense(ctx(),{...revision,expected_version:3}));
    expect(await readExpenseDraft(ctx(),r.expense_id)).toMatchObject({status:'cancelled',amount:1200});expect(await rows('journal_entries')).toEqual([]);
  });
  it('validates explicit currency, amount, date, text, opaque receipt and active expense category',async()=>{
    const v=input();
    for(const expense of [{...v.expense,amount:0},{...v.expense,amount:-1},{...v.expense,amount:1.5},{...v.expense,amount:Number.MAX_SAFE_INTEGER+1},{...v.expense,currency:'EUR'},{...v.expense,expense_date:'2026-01-16'},{...v.expense,payee_label:''},{...v.expense,description:'x'.repeat(501)},{...v.expense,receipt_ref:'https://example.invalid'}])
      await rejected(()=>createExpense(ctx(),{...v,expense}),'validation');
    for(const category_code of ['not_a_category','tuition','returns'])await rejected(()=>createExpense(ctx(),{...v,expense:{...v.expense,category_code}}));
    const c=await custom(),id=await draft(facts(c.code));expect(await readExpenseDraft(ctx(),id)).toMatchObject({category_code:c.code});
    await reviseFinancialCategory(ctx(owner),{category_id:c.category_id,expected_version:1,label:'Retired fictional category',account_id:'la_software',active:false});
    await rejected(()=>createExpense(ctx(),input(facts(c.code))));
    await rejected(()=>reviseExpense(ctx(),{expense_id:id,expected_version:1,expense:facts(c.code)}));
    await cancelExpense(ctx(),{expense_id:id,expected_version:1,reason_code:'retired_category'});
  });
  it('requires fresh human accounting role and blocks direct update, delete or replacement',async()=>{
    const v=input();await rejected(()=>createExpense(ctx(sales),v),'forbidden');const id=await draft(v.expense);
    await rejected(()=>reviseExpense(ctx(sales),{expense_id:id,expected_version:1,expense:v.expense}),'forbidden');
    await rejected(()=>cancelExpense(ctx(sales),{expense_id:id,expected_version:1,reason_code:'correction'}),'forbidden');
    await rejected(()=>readExpenseDraft(ctx(sales),id),'forbidden');
    await expect(run('UPDATE expense_history SET amount=1 WHERE expense_id=?1',id)).rejects.toThrow(/billing_expense_immutable/);
    await expect(run('DELETE FROM expense_history WHERE expense_id=?1',id)).rejects.toThrow(/billing_expense_immutable/);
    await expect(run('INSERT OR REPLACE INTO expenses SELECT * FROM expenses WHERE id=?1',id)).rejects.toThrow(/billing_expense_conflict/);
    const audits=(await rows('audit_log')).filter(a=>a.entity==='expenses'&&a.entity_id===id||a.entity==='expense_history'&&String(a.after_json).includes(id));
    expect(audits.length).toBeGreaterThan(0);for(const a of audits)expect(String(a.after_json)).not.toMatch(/Fictional vendor|Fictional service|receipt_ref|payee_label|description/);
  });
  it('concurrent edits preserve the winner and do not write a second version',async()=>{
    const id=await draft(),real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);let stable:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async stmts=>{await reviseExpense(ctx(),{expense_id:id,expected_version:1,expense:facts('software','USD',900)});stable=await snapshot();return real.batch(stmts);};
    await expect(reviseExpense(ctx(admin,proxy),{expense_id:id,expected_version:1,expense:facts('software','USD',800)})).rejects.toMatchObject({code:'conflict'});
    expect(stable).toBeDefined();expect(await snapshot()).toEqual(stable);expect(await readExpenseDraft(ctx(),id)).toMatchObject({version:2,amount:900});
  });
  it('normalizes payment input without implicit currency or future/zero/unsafe amount',()=>{
    const v={expense_id:ulid(),currency:'USD',amount:1,payment_date:day,idempotency_key:crypto.randomUUID()};
    expect(expensePaymentInput(ctx(),v)).toEqual(v);
    for(const change of [{currency:null},{amount:0},{amount:-1},{amount:1.5},{amount:Number.MAX_SAFE_INTEGER+1},{payment_date:'2026-01-16'}])expect(()=>expensePaymentInput(ctx(),{...v,...change})).toThrow();
  });
});

const feb=new Date('2026-02-15T12:00:00.000Z'),febDay='2026-02-15';
async function enable(source_type='expense'){
  const s=await env.DB.prepare('SELECT updated_at FROM financial_source_types WHERE code=?1').bind(source_type).first<{updated_at:string}>();
  await setFinancialSourceActive(ctx(owner),{source_type,active:true,expected_updated_at:s!.updated_at});
}
const confirmInput=(expense_id:string,expected_version=1,deferral_reason:string|null=null)=>({expense_id,expected_version,deferral_reason});
const confirm=(id:string)=>confirmExpense(ctx(),confirmInput(id));
const payInput=(expense_id:string,amount:number,currency='USD',payment_date=day)=>({expense_id,amount,currency,payment_date,idempotency_key:crypto.randomUUID()});
const voidInput=(expense_id:string,expected_version=2)=>({expense_id,expected_version,reason_code:'correction'});
const issues=async()=>(await reconcileLedger(ctx(owner),{limit:100,after:null})).issues;
const close=(period:string,clock=now)=>changePeriodLock(ctx(owner,env.DB,clock),{period,action:'close',expected_version:0,expected_locked:false});
const reopen=(period:string,clock=now)=>changePeriodLock(ctx(owner,env.DB,clock),{period,action:'reopen',expected_version:1,expected_locked:true});
const report=(period_start='2026-01-01',period_end='2026-01-31',currency='USD',category_code:string|null=null)=>readExpensesByPeriod(ctx(),{period_start,period_end,currency,category_code});
describe('Phase E2 expense accounting',()=>{
  it('recognition requires enabled source and fresh role; partial settlement never duplicates expense, overpayment and replay conflicts reject',async()=>{
    const id=await draft(),v=confirmInput(id),p=payInput(id,400);
    await rejected(()=>recordExpensePayment(ctx(),p));await rejected(()=>confirmExpense(ctx(sales),v),'forbidden');await rejected(()=>confirm(id));
    await enable();const r=await confirm(id);
    expect((await rows('journal_lines')).filter(l=>l.entry_id===r.journal_id)).toEqual(expect.arrayContaining([expect.objectContaining({account_id:'la_software',category_version_id:'fv_software_1',debit:1000,credit:0,currency:'USD'}),expect.objectContaining({account_id:'la_expense_payable',category_version_id:null,debit:0,credit:1000,currency:'USD'})]));
    const stable=await snapshot();expect(await confirmExpense(ctx(owner),v)).toEqual(r);expect(await snapshot()).toEqual(stable);
    await rejected(()=>reviseExpense(ctx(),{expense_id:id,expected_version:2,expense:facts()}));await rejected(()=>cancelExpense(ctx(),voidInput(id)));
    await rejected(()=>recordExpensePayment(ctx(),p));await enable('expense_payment');await enable('journal_reversal');
    await rejected(()=>recordExpensePayment(ctx(sales),p),'forbidden');await rejected(()=>recordExpensePayment(ctx(),{...p,currency:'EGP'}));
    await rejected(()=>recordExpensePayment(ctx(),{...p,payment_date:'2026-01-13'}));await rejected(()=>recordExpensePayment(ctx(),{...p,amount:1001}));
    const paid=await recordExpensePayment(ctx(),p);
    expect((await rows('journal_lines')).filter(l=>l.entry_id===paid.journal_id)).toEqual(expect.arrayContaining([expect.objectContaining({account_id:'la_expense_payable',debit:400,credit:0}),expect.objectContaining({account_id:'la_cash',debit:0,credit:400})]));
    expect(await readExpense(ctx(),id)).toMatchObject({paid_amount:400,outstanding:600,payment_status:'partial',payments:[{id:paid.expense_payment_id,amount:400,journal_id:paid.journal_id}]});
    const before=await snapshot();expect(await recordExpensePayment(ctx(),p)).toEqual(paid);expect(await snapshot()).toEqual(before);
    await rejected(()=>recordExpensePayment(ctx(),{...p,amount:401}));await rejected(()=>recordExpensePayment(ctx(owner),p));
    await rejected(()=>voidExpense(ctx(),voidInput(id)));await rejected(()=>recordExpensePayment(ctx(),payInput(id,601)));
    await recordExpensePayment(ctx(),payInput(id,600));
    expect(await readExpense(ctx(),id)).toMatchObject({paid_amount:1000,outstanding:0,payment_status:'paid'});
    expect(await report()).toMatchObject({recognized_amount:1000,paid_amount:1000,categories:[{category_code:'software',recognized_amount:1000,paid_amount:1000,movements:expect.arrayContaining([expect.objectContaining({journal_id:r.journal_id,source_type:'expense',recognized_amount:1000,paid_amount:0}),expect.objectContaining({journal_id:paid.journal_id,source_type:'expense_payment',recognized_amount:0,paid_amount:400})])}]});
    await rejected(()=>recordExpensePayment(ctx(),payInput(id,1)));await rejected(()=>voidExpense(ctx(),voidInput(id)));
    await rejected(()=>reverseJournal(ctx(),{journal_id:r.journal_id,posting_date:day}));await rejected(()=>reverseJournal(ctx(),{journal_id:paid.journal_id,posting_date:day}));
    expect(await issues()).toEqual([]);expect(await close('2026-01')).toMatchObject({locked:true});
  });
  it('new configurable categories are accepted, retirement does not rewrite prior posting; void in current open month keeps exact historical lines',async()=>{
    const c=await custom(),id=await draft(facts(c.code,'EGP',750)),pending=await draft(facts(c.code,'EGP',100));await enable();await enable('journal_reversal');
    const r=await confirm(id);
    await reviseFinancialCategory(ctx(owner),{category_id:c.category_id,expected_version:1,label:'Retired fictional category',account_id:'la_software',active:false});
    await rejected(()=>confirm(pending));await cancelExpense(ctx(),{expense_id:pending,expected_version:1,reason_code:'retired'});
    expect(await readExpense(ctx(),id)).toMatchObject({expense:{category_code:c.code,category_version_id:c.version_id},outstanding:750});
    await close('2026-01');
    const old=await rows('journal_lines'),v=voidInput(id);
    await rejected(()=>voidExpense(ctx(),v));
    const reversed=await voidExpense(ctx(admin,env.DB,feb),v);
    const after=await rows('journal_lines'),original=old.filter(l=>l.entry_id===r.journal_id),inverse=after.filter(l=>l.entry_id===reversed.journal_id);
    expect(original).toHaveLength(2);expect(inverse).toHaveLength(2);
    for(const l of original)expect(inverse).toContainEqual(expect.objectContaining({account_id:l.account_id,category_version_id:l.category_version_id,currency:l.currency,debit:l.credit,credit:l.debit,reverses_line_id:l.id}));
    expect(await readExpense(ctx(),id)).toMatchObject({expense:{status:'voided',expense_date:day,posting_date:febDay,category_version_id:c.version_id},paid_amount:0,outstanding:0,payment_status:'not_payable',journals:expect.arrayContaining([expect.objectContaining({id:r.journal_id,posting_date:day}),expect.objectContaining({id:reversed.journal_id,posting_date:febDay,reversal_of:r.journal_id})])});
    expect(await report('2026-01-01','2026-01-31','EGP',c.code)).toMatchObject({recognized_amount:750,paid_amount:0});
    expect(await report('2026-02-01','2026-02-28','EGP',c.code)).toMatchObject({recognized_amount:-750,paid_amount:0});
    expect(await report('2026-01-01','2026-02-28','USD')).toMatchObject({recognized_amount:0,paid_amount:0,categories:[]});
    const stable=await snapshot();expect(await voidExpense(ctx(owner,env.DB,feb),v)).toEqual(reversed);expect(await snapshot()).toEqual(stable);
    await rejected(()=>voidExpense(ctx(admin,env.DB,feb),{...v,reason_code:'other'}));await rejected(()=>recordExpensePayment(ctx(admin,env.DB,feb),payInput(id,1,'EGP',febDay)));
    expect(await issues()).toEqual([]);expect(await close('2026-02',feb)).toMatchObject({locked:true});
  });
  it('closed original month requires explicit deferral, waits for open month and reuses the first open month rule',async()=>{
    await enable();await enable('expense_payment');await close('2026-01');
    const id=await draft(),v=confirmInput(id,1,'late_expense');
    await rejected(()=>confirm(id));await rejected(()=>confirmExpense(ctx(),v));expect(await readExpense(ctx(),id)).toMatchObject({expense:{status:'draft'},payment_status:'not_payable'});
    const r=await confirmExpense(ctx(admin,env.DB,feb),v);
    expect(await readExpense(ctx(),id)).toMatchObject({expense:{status:'confirmed',expense_date:day,posting_date:'2026-02-01',reason_code:'late_expense',journal_id:r.journal_id}});
    await rejected(()=>confirmExpense(ctx(admin,env.DB,feb),{...v,deferral_reason:'other'}));
    await rejected(()=>recordExpensePayment(ctx(admin,env.DB,feb),payInput(id,100,'USD',day)));
    await recordExpensePayment(ctx(admin,env.DB,feb),payInput(id,100,'USD',febDay));
    expect(await report()).toMatchObject({recognized_amount:0,paid_amount:0});
    expect(await report('2026-02-01','2026-02-28')).toMatchObject({recognized_amount:1000,paid_amount:100});
    expect(await issues()).toEqual([]);expect((await rows('period_lock_actions')).filter(x=>x.period==='2026-01')).toMatchObject([{version:1,action:'close'}]);
    await close('2026-02',feb);await rejected(()=>recordExpensePayment(ctx(admin,env.DB,feb),payInput(id,100,'USD',febDay)));
  });
  it('confirm rollback on late history failure and concurrent exact confirmation replay leave one accrual',async()=>{
    const id=await draft();await enable();const before=await snapshot();
    await run("CREATE TRIGGER test_expense_confirm_fail BEFORE INSERT ON expense_history WHEN NEW.status='confirmed' BEGIN SELECT RAISE(ABORT,'test expense confirm rollback'); END");
    try{await expect(confirm(id)).rejects.toThrow(/test expense confirm rollback/);expect(await snapshot()).toEqual(before);}finally{await run('DROP TRIGGER test_expense_confirm_fail');}
    const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);let winner:Awaited<ReturnType<typeof confirmExpense>>|undefined,stable:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async stmts=>{winner=await confirm(id);stable=await snapshot();return real.batch(stmts);};
    expect(await confirmExpense(ctx(admin,proxy),confirmInput(id))).toEqual(winner);expect(winner).toBeDefined();expect(await snapshot()).toEqual(stable);
    expect((await rows('journal_entries')).filter(j=>j.source_type==='expense'&&j.source_id===id)).toHaveLength(1);expect(await issues()).toEqual([]);
  });
  it('payment races cannot exceed the posted amount, and a payment racing with void prevents reversal',async()=>{
    const id=await draft(),other=await draft();await enable();await enable('expense_payment');await enable('journal_reversal');await confirm(id);await confirm(other);
    const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);let stable:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async stmts=>{await recordExpensePayment(ctx(),payInput(id,600));stable=await snapshot();return real.batch(stmts);};
    await expect(recordExpensePayment(ctx(admin,proxy),payInput(id,600))).rejects.toMatchObject({code:'conflict'});
    expect(stable).toBeDefined();expect(await snapshot()).toEqual(stable);expect(await readExpense(ctx(),id)).toMatchObject({paid_amount:600,outstanding:400});
    proxy.batch=async stmts=>{await recordExpensePayment(ctx(),payInput(other,100));stable=await snapshot();return real.batch(stmts);};
    await expect(voidExpense(ctx(admin,proxy),voidInput(other))).rejects.toMatchObject({code:'conflict'});
    expect(await snapshot()).toEqual(stable);expect(await readExpense(ctx(),other)).toMatchObject({expense:{status:'confirmed'},paid_amount:100,outstanding:900});
    expect(await issues()).toEqual([]);
  });
  it('payment rollback and exact concurrent retry are atomic; direct receipt changes cannot alter payable balance',async()=>{
    const id=await draft();await enable();await enable('expense_payment');await confirm(id);const v=payInput(id,300),before=await snapshot();
    await run("CREATE TRIGGER test_expense_payment_fail BEFORE INSERT ON expense_payments BEGIN SELECT RAISE(ABORT,'test expense payment rollback'); END");
    try{await expect(recordExpensePayment(ctx(),v)).rejects.toThrow(/test expense payment rollback/);expect(await snapshot()).toEqual(before);}finally{await run('DROP TRIGGER test_expense_payment_fail');}
    const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);let winner:Awaited<ReturnType<typeof recordExpensePayment>>|undefined,stable:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async stmts=>{winner=await recordExpensePayment(ctx(),v);stable=await snapshot();return real.batch(stmts);};
    const r=await recordExpensePayment(ctx(admin,proxy),v);expect(winner).toBeDefined();expect(r).toEqual(winner);expect(await snapshot()).toEqual(stable);
    await expect(run('UPDATE expense_payments SET amount=1 WHERE id=?1',r.expense_payment_id)).rejects.toThrow(/billing_expense_immutable/);
    await expect(run('DELETE FROM expense_payments WHERE id=?1',r.expense_payment_id)).rejects.toThrow(/billing_expense_immutable/);
    expect(await readExpense(ctx(),id)).toMatchObject({paid_amount:300,outstanding:700});
    expect(await issues()).toEqual([]);
  });
  it('reconciliation reports a journal without confirmation, then exact confirmation binds the existing journal',async()=>{
    const id=await draft();await enable();
    const posted=await postJournal(ctx(),{source_type:'expense',source_id:id,posting_kind:'confirm',posting_date:day,currency:'USD',reversal_of:null,lines:[{account_id:'la_software',category_version_id:'fv_software_1',currency:'USD',debit:1000,credit:0,reverses_line_id:null},{account_id:'la_expense_payable',category_version_id:null,currency:'USD',debit:0,credit:1000,reverses_line_id:null}]});
    expect(await issues()).toContainEqual({source_type:'expense',source_id:id,issue:'orphan'});await rejected(()=>close('2026-01'));
    expect((await confirm(id)).journal_id).toBe(posted.journal_id);expect(await issues()).toEqual([]);expect(await close('2026-01')).toMatchObject({locked:true});
  });
  it('deferral count assertion rejects earlier reopen during confirmation; retry chooses the earlier open month',async()=>{
    const mar=new Date('2026-03-15T12:00:00.000Z');await enable();await close('2026-01');await close('2026-02',feb);
    const id=await draft(),v=confirmInput(id,1,'late_expense'),real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);let stable:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async stmts=>{await reopen('2026-02',mar);stable=await snapshot();return real.batch(stmts);};
    await expect(confirmExpense(ctx(admin,proxy,mar),v)).rejects.toMatchObject({code:'conflict'});expect(stable).toBeDefined();expect(await snapshot()).toEqual(stable);
    await confirmExpense(ctx(admin,env.DB,mar),v);expect(await readExpense(ctx(),id)).toMatchObject({expense:{posting_date:'2026-02-01'}});expect(await issues()).toEqual([]);
  });
});
