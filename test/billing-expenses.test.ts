// Phase E fictional data only. Unconfirmed; money logic reviewed by ChatGPT only.
import { env } from 'cloudflare:test';
import { seedUsdEgpRate } from './support/fx';
import { approveWithinLimit,requestApproval } from '../src/modules/billing/finance-approvals';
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
import { PRIVACY_REGISTRY } from '../src/worker/privacy';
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
beforeEach(async()=>{await cleanup();await resetFamilies();await seedUsdEgpRate(env.DB);});afterEach(cleanup);
const facts=(category_code='software',currency='USD',amount=1000)=>({category_code,currency,amount,expense_date:day,payee_label:'software_provider',description:'software_subscription',receipt_ref:null as string|null});
const input=(expense=facts())=>({expense,idempotency_key:crypto.randomUUID()});
const draft=async(expense=facts())=>(await createExpense(ctx(),input(expense))).expense_id;
const custom=async()=>{const code='fake_expense_'+ulid().toLowerCase(),r=await createFinancialCategory(ctx(owner),{code,category_type:'expense',label:'Fictional expense',account_id:'la_software',active:true});return {...r,code};};
describe('Phase E1 expense documents',()=>{
  it('registers immutable expense labels as non-personal by policy, not family erasure fields',()=>{
    const entry=PRIVACY_REGISTRY.expense_history!;expect(entry.owner).toBe('billing');expect(entry.appendOnly).toBe(true);
    expect(entry.other).toEqual(expect.arrayContaining(['payee_label','description']));expect(entry.personal).toEqual({});expect(entry.other).not.toContain('family_id');
  });
  it('creates and revises immutable snapshots, exact create replay and cancel replay are read-only',async()=>{
    const v=input(),r=await createExpense(ctx(),v),before=await snapshot();
    expect(await createExpense(ctx(),v)).toEqual(r);expect(await snapshot()).toEqual(before);
    await rejected(()=>createExpense(ctx(),{...v,expense:{...v.expense,amount:1001}}));await rejected(()=>createExpense(ctx(owner),v));
    const revision={expense_id:r.expense_id,expected_version:1,expense:{...v.expense,amount:1200,description:'hosting_service'}};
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
const confirm=(id:string)=>confirmExpense(ctx(owner),confirmInput(id));
// t21: maker/checker on expense confirm (sole-owner exception constant is OFF).
it('the creator cannot confirm their own expense; a different owner/admin can',async()=>{
  await enable();
  const id=await draft(),v=confirmInput(id); // draft() creates as admin
  await expect(confirmExpense(ctx(admin),v)).rejects.toMatchObject({code:'forbidden'});
  expect(await readExpense(ctx(),id)).toMatchObject({expense:{status:'draft'}});
  await expect(confirmExpense(ctx(owner),v)).resolves.toMatchObject({expense_id:id,version:2});
});
it('the last editor cannot confirm even when someone else created the draft, and the database refuses a same-actor confirm row',async()=>{
  await enable();
  const id=await draft(); // creator: admin
  await reviseExpense(ctx(owner),{expense_id:id,expected_version:1,expense:facts('software','USD',900)}); // last editor: owner
  await expect(confirmExpense(ctx(owner),confirmInput(id,2))).rejects.toMatchObject({code:'forbidden'});
  await expect(confirmExpense(ctx(admin),confirmInput(id,2))).rejects.toMatchObject({code:'forbidden'}); // admin is the creator
  // Isolate the maker/checker trigger from the earlier 0041/0042 insert guards, which fire first.
  // Real draft journal rows satisfy the journal_id foreign key; the guard on journal_entries stays active and accepts them.
  const guards=(await env.DB.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND tbl_name='expense_history' AND name<>'billing_expense_confirm_maker_checker' AND sql LIKE '%BEFORE INSERT%'").all<{name:string;sql:string}>()).results;
  await env.DB.batch(guards.map(g=>env.DB.prepare('DROP TRIGGER '+g.name)));
  const j1=ulid(),j2=ulid(),other=await draft(); // other creator: admin
  await reviseExpense(ctx(owner),{expense_id:other,expected_version:1,expense:facts('software','USD',900)}); // other last editor: owner
  await run("INSERT INTO journal_entries(id,source_type,source_id,posting_kind,posting_date,currency,reversal_of,status,posted_at,created_at,created_by,updated_at) VALUES(?1,'expense',?2,'confirm',?3,'USD',NULL,'draft',NULL,?4,'user:u_admin',?4)",j1,id,day,at);
  await run("INSERT INTO journal_entries(id,source_type,source_id,posting_kind,posting_date,currency,reversal_of,status,posted_at,created_at,created_by,updated_at) VALUES(?1,'expense',?2,'confirm',?3,'USD',NULL,'draft',NULL,?4,'user:u_admin',?4)",j2,other,day,at);
  try{
    await expect(run("INSERT INTO expense_history(id,expense_id,version,status,category_code,currency,amount,expense_date,payee_label,description,journal_id,category_version_id,posting_date,created_at,created_by) VALUES(?1,?2,3,'confirmed','software','USD',100,?3,'x','y',?5,'fv_software_1',?3,?4,'user:u_admin')",ulid(),id,day,at,j1)).rejects.toThrow(/billing_expense_confirm_maker_checker/); // creator
    await expect(run("INSERT INTO expense_history(id,expense_id,version,status,category_code,currency,amount,expense_date,payee_label,description,journal_id,category_version_id,posting_date,created_at,created_by) VALUES(?1,?2,3,'confirmed','software','USD',100,?3,'x','y',?5,'fv_software_1',?3,?4,'user:u_owner')",ulid(),other,day,at,j2)).rejects.toThrow(/billing_expense_confirm_maker_checker/); // last editor
  }finally{await env.DB.batch(guards.map(g=>env.DB.prepare(g.sql)));}
});
// tip review (6:18 relay; ruling 6:36): the confirmer cannot void the expense; the creator may (sole-owner exception constant is OFF).
it('the confirmer cannot void the expense; the creator can',async()=>{
  await enable();await enable('journal_reversal');
  const id=await draft(); // creator: admin
  await confirm(id); // confirmer: owner
  const v=voidInput(id);
  await expect(voidExpense(ctx(owner),v)).rejects.toMatchObject({code:'forbidden'}); // confirmer
  expect(await readExpense(ctx(),id)).toMatchObject({expense:{status:'confirmed'}});
  await expect(voidExpense(ctx(),v)).resolves.toMatchObject({expense_id:id,version:3}); // creator may void
});
// tip review (6:43 relay): void rule edge cases ported from external leads, verified at the tip.
it('the void trigger aborts a raw voided row by the confirmer, and actor format and NULL guards reject variants',async()=>{
  await enable();await enable('journal_reversal');
  const id=await draft(); // creator: admin
  await confirm(id); // confirmer: owner
  // NULL actor and case/whitespace variants never reach the trigger: NOT NULL and the 0041 actor guard reject them.
  const loose=(who:unknown)=>run("INSERT INTO expense_history(id,expense_id,version,status,category_code,currency,amount,expense_date,payee_label,description,journal_id,category_version_id,posting_date,reason_code,created_at,created_by) VALUES(?1,?2,3,'voided','software','USD',1000,?3,'x','y',NULL,'fv_software_1',?3,'correction',?4,?5)",ulid(),id,day,at,who);
  await expect(loose(null)).rejects.toThrow();
  await expect(loose('USER:u_owner')).rejects.toThrow();
  await expect(loose(' user:u_owner ')).rejects.toThrow();
  // Isolate the 0112 trigger from the earlier 0041/0042 insert guards, which fire first.
  const guards=(await env.DB.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND tbl_name='expense_history' AND name<>'billing_expense_void_maker_checker' AND sql LIKE '%BEFORE INSERT%'").all<{name:string;sql:string}>()).results;
  await env.DB.batch(guards.map(g=>env.DB.prepare('DROP TRIGGER '+g.name)));
  // A real draft journal row satisfies the journal_id foreign key; source-journal guards require an existing expense as source.
  const spare=await draft(),j=ulid();
  await run("INSERT INTO journal_entries(id,source_type,source_id,posting_kind,posting_date,currency,reversal_of,status,posted_at,created_at,created_by,updated_at) VALUES(?1,'expense',?2,'confirm',?3,'USD',NULL,'draft',NULL,?4,'user:u_owner',?4)",j,spare,day,at);
  const raw=(who:string)=>run("INSERT INTO expense_history(id,expense_id,version,status,category_code,currency,amount,expense_date,payee_label,description,journal_id,category_version_id,posting_date,reason_code,created_at,created_by) VALUES(?1,?2,3,'voided','software','USD',1000,?3,'x','y',?4,'fv_software_1',?3,'correction',?5,?6)",ulid(),id,day,j,at,who);
  try{
    await expect(raw('user:u_owner')).rejects.toThrow(/billing_expense_void_maker_checker/); // confirmer
    await expect(raw('user:u_admin')).resolves.toBeTruthy(); // creator may void (6:36 ruling)
  }finally{await env.DB.batch(guards.map(g=>env.DB.prepare(g.sql)));}
});
it('a raw voided row at a skipped version is refused by version continuity, so the 0112 version-1 check always sees the confirmed row',async()=>{
  await enable();await enable('journal_reversal');
  const id=await draft(); // creator: admin (v1)
  await confirm(id); // confirmer: owner (v2)
  // Gemini contradiction case 1: raw 'voided' at v4 with no v3. Version continuity (MAX+1) refuses it before 0112 is even consulted.
  await expect(run("INSERT INTO expense_history(id,expense_id,version,status,category_code,currency,amount,expense_date,payee_label,description,journal_id,category_version_id,posting_date,reason_code,created_at,created_by) VALUES(?1,?2,4,'voided','software','USD',1000,?3,'x','y',NULL,'fv_software_1',?3,'correction',?4,'user:u_owner')",ulid(),id,day,at)).rejects.toThrow(/billing_expense_conflict/);
  // And a second void after a void: transitions allow only confirmed->voided, so v4 after a voided v3 is refused as well.
  const v=voidInput(id);
  await voidExpense(ctx(),v); // creator voids at v3
  await expect(run("INSERT INTO expense_history(id,expense_id,version,status,category_code,currency,amount,expense_date,payee_label,description,journal_id,category_version_id,posting_date,reason_code,created_at,created_by) VALUES(?1,?2,4,'voided','software','USD',1000,?3,'x','y',NULL,'fv_software_1',?3,'correction',?4,'user:u_admin')",ulid(),id,day,at)).rejects.toThrow(/billing_expense_history_transition|billing_expense_conflict/);
});
// Gemini contradiction case 2: an earlier (non-latest) editor may confirm today; only creator + last editor are blocked. Decision point for the owner.
it('an earlier editor of the draft can confirm when they are neither creator nor last editor (current t21 behavior)',async()=>{
  await enable();
  await run("INSERT INTO users(id,name,username,password_hash,role,active,created_at,updated_at) VALUES('u_admin2','Fake second admin','u_admin2','x','admin',1,?1,?1),('u_admin3','Fake third admin','u_admin3','x','admin',1,?1,?1)",at);
  const admin2:Principal={kind:'user',userId:'u_admin2',role:'admin'},admin3:Principal={kind:'user',userId:'u_admin3',role:'admin'};
  const id=await draft(); // creator: admin (v1 draft)
  await reviseExpense(ctx(admin2),{expense_id:id,expected_version:1,expense:{...facts(),amount:1100}}); // earlier editor (v2 draft)
  await reviseExpense(ctx(admin3),{expense_id:id,expected_version:2,expense:{...facts(),amount:1200}}); // last editor (v3 draft)
  await expect(confirmExpense(ctx(admin3),confirmInput(id,3))).rejects.toMatchObject({code:'forbidden'}); // last editor cannot confirm
  await expect(confirmExpense(ctx(admin2),{...confirmInput(id,3),approval_reason:'مراجعة المصروف خلصت'})).resolves.toMatchObject({expense_id:id,version:4}); // earlier editor CAN confirm today (بقرار 4: بموافقة مكتوبة السبب)
});
it('void replay by the confirmer after someone else voided is the read-only replay and writes nothing',async()=>{
  await enable();await enable('journal_reversal');
  const id=await draft();await confirm(id); // creator: admin, confirmer: owner
  const v=voidInput(id),reversed=await voidExpense(ctx(),v),stable=await snapshot(); // creator voids
  expect(await voidExpense(ctx(owner),v)).toEqual(reversed); // confirmer repeats: read-only replay, same as confirm replay
  expect(await snapshot()).toEqual(stable);
});
it('concurrent voids leave exactly one voided row and one reversal journal; the loser receives the read-only replay',async()=>{
  await enable();await enable('journal_reversal');
  const id=await draft();await confirm(id); // creator: admin, confirmer: owner
  await run("INSERT INTO users(id,name,username,password_hash,role,active,created_at,updated_at) VALUES('u_admin2','Fake second admin','u_admin2','x','admin',1,?1,?1)",at);
  const admin2:Principal={kind:'user',userId:'u_admin2',role:'admin'};
  const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
  let winner:Awaited<ReturnType<typeof voidExpense>>|undefined,stable:Awaited<ReturnType<typeof snapshot>>|undefined;
  proxy.batch=async stmts=>{winner=await voidExpense(ctx(),voidInput(id));stable=await snapshot();return real.batch(stmts);};
  const loser=await voidExpense(ctx(admin2,proxy),voidInput(id));
  expect(loser).toEqual(winner);expect(winner).toBeDefined();expect(await snapshot()).toEqual(stable);
  expect((await rows('expense_history')).filter(h=>h.expense_id===id&&h.status==='voided')).toHaveLength(1);
  expect((await rows('journal_entries')).filter(x=>x.source_type==='journal_reversal')).toHaveLength(1);
});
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
    await rejected(()=>confirm(pending));await cancelExpense(ctx(),{expense_id:pending,expected_version:1,reason_code:'retired_category'});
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
    await rejected(()=>confirm(id));await rejected(()=>confirmExpense(ctx(owner),v));expect(await readExpense(ctx(),id)).toMatchObject({expense:{status:'draft'},payment_status:'not_payable'});
    const r=await confirmExpense(ctx(owner,env.DB,feb),v);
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
    expect(await confirmExpense(ctx(owner,proxy),confirmInput(id))).toEqual(winner); // owner confirms: admin createdexpect(winner).toBeDefined();expect(await snapshot()).toEqual(stable);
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
    await expect(confirmExpense(ctx(owner,proxy,mar),v)).rejects.toMatchObject({code:'conflict'});expect(stable).toBeDefined();expect(await snapshot()).toEqual(stable);
    await confirmExpense(ctx(owner,env.DB,mar),v);expect(await readExpense(ctx(),id)).toMatchObject({expense:{posting_date:'2026-02-01'}});expect(await issues()).toEqual([]);
  });
});

async function rejectedMessage(f:()=>Promise<unknown>,message:string,code='conflict'){
  const before=await snapshot();await expect(f()).rejects.toMatchObject({code,message});expect(await snapshot()).toEqual(before);
}
async function corrupt(name:string,sql:string,...args:unknown[]){
  const db=env.DB,guard=await db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(name).first<{sql:string}>();
  if(!guard?.sql)throw Error('missing fixture guard');
  await db.batch([db.prepare('DROP TRIGGER '+name),db.prepare(sql).bind(...args),db.prepare(guard.sql)]);
}
describe('Phase E guard hardening — fictional fixtures',()=>{
  it('confirm and cancel reject stale versions and confirmation rechecks the future date',async()=>{
    const id=await draft();await enable();
    await reviseExpense(ctx(),{expense_id:id,expected_version:1,expense:facts('software','USD',1100)});
    await rejectedMessage(()=>confirmExpense(ctx(),confirmInput(id)),'expense draft changed');
    await rejectedMessage(()=>cancelExpense(ctx(),{expense_id:id,expected_version:1,reason_code:'correction'}),'expense draft changed');
    const earlier=new Date('2026-01-13T12:00:00.000Z');
    await rejectedMessage(()=>confirmExpense(ctx(owner,env.DB,earlier),confirmInput(id,2)),'expense date is in the future');
    await confirmExpense(ctx(owner),confirmInput(id,2));await enable('journal_reversal');
    await rejectedMessage(()=>voidExpense(ctx(),voidInput(id,2)),'confirmed expense unavailable for void');
  });
  it('rejects missing explicit deferral, payment into a closed period, and void into a closed or earlier day',async()=>{
    const id=await draft(),pending=await draft();await enable();await enable('expense_payment');await enable('journal_reversal');await confirm(id);
    await rejectedMessage(()=>voidExpense(ctx(admin,env.DB,new Date('2026-01-13T12:00:00.000Z')),voidInput(id)),'expense void period locked or unavailable');
    await close('2026-01');
    await rejectedMessage(()=>confirm(pending),'expense period locked; explicit deferral required');
    await rejectedMessage(()=>recordExpensePayment(ctx(),payInput(id,100)),'expense payment period locked');
    await rejectedMessage(()=>voidExpense(ctx(),voidInput(id)),'expense void period locked or unavailable');
    await confirmExpense(ctx(owner,env.DB,feb),confirmInput(pending,1,'late_expense'));
    await voidExpense(ctx(admin,env.DB,feb),voidInput(id));
    expect(await issues()).toEqual([]);
  });
  it('checks currency and pre-posting payment date separately, remaining balance, and paid-void rejection',async()=>{
    const id=await draft();await enable();await enable('expense_payment');await enable('journal_reversal');await confirm(id);
    await rejectedMessage(()=>recordExpensePayment(ctx(),payInput(id,1,'EGP')),'confirmed expense unavailable for payment');
    await rejectedMessage(()=>recordExpensePayment(ctx(),payInput(id,1,'USD','2026-01-13')),'confirmed expense unavailable for payment');
    const p=payInput(id,400);await recordExpensePayment(ctx(),p);
    await rejectedMessage(()=>recordExpensePayment(ctx(),payInput(id,601)),'expense payment exceeds outstanding');
    await rejectedMessage(()=>voidExpense(ctx(),voidInput(id)),'paid expense cannot be voided');
    const another=await draft();
    for(const changed of [{amount:401},{currency:'EGP'},{payment_date:'2026-01-15'},{expense_id:another}])
      await rejectedMessage(()=>recordExpensePayment(ctx(),{...p,...changed}),'expense payment replay differs');
    await rejectedMessage(()=>recordExpensePayment(ctx(owner),p),'expense payment replay differs');
    await recordExpensePayment(ctx(),payInput(id,600));
    await rejectedMessage(()=>recordExpensePayment(ctx(),payInput(id,1)),'expense payment exceeds outstanding');
    await rejectedMessage(()=>voidExpense(ctx(),voidInput(id)),'paid expense cannot be voided');
  });
  it('an unsealed existing reversal blocks confirmation replay, payment and void; it is not silently adopted',async()=>{
    const id=await draft();await enable();await enable('expense_payment');await enable('journal_reversal');const r=await confirm(id);
    await reverseJournal(ctx(),{journal_id:r.journal_id,posting_date:day});
    expect(await issues()).toContainEqual({source_type:'expense',source_id:id,issue:'amount_mismatch'});
    await rejectedMessage(()=>confirm(id),'expense does not reconcile');
    await rejectedMessage(()=>recordExpensePayment(ctx(),payInput(id,1)),'expense does not reconcile');
    await rejectedMessage(()=>voidExpense(ctx(),voidInput(id)),'expense does not reconcile');
    await rejected(()=>close('2026-01'));
  });
  it('invalid payment receipt fails exact replay, and invalid original posting facts block settlement',async()=>{
    const id=await draft();await enable();await enable('expense_payment');await confirm(id);const p=payInput(id,100),r=await recordExpensePayment(ctx(),p);
    await corrupt('billing_expense_payments_no_update','UPDATE expense_payments SET payment_date=?2 WHERE id=?1',r.expense_payment_id,'2026-01-15');
    expect(await issues()).toContainEqual({source_type:'expense_payment',source_id:r.expense_payment_id,issue:'amount_mismatch'});
    await rejectedMessage(()=>recordExpensePayment(ctx(),{...p,payment_date:'2026-01-15'}),'expense payment does not reconcile');
    await corrupt('billing_expense_history_no_update',"UPDATE expense_history SET posting_date=?2 WHERE expense_id=?1 AND status='confirmed'",id,'2026-01-13');
    await rejectedMessage(()=>recordExpensePayment(ctx(),payInput(id,1)),'expense does not reconcile');
  });
  it('void rejects a damaged original journal shape before creating a reversal',async()=>{
    const id=await draft();await enable();await enable('journal_reversal');const r=await confirm(id);
    const l=(await rows('journal_lines')).find(x=>x.entry_id===r.journal_id)!;
    await corrupt('ledger_journal_lines_no_delete','DELETE FROM journal_lines WHERE id=?1',l.id);
    await rejectedMessage(()=>voidExpense(ctx(),voidInput(id)),'expense journal shape unavailable');
  });
  it('unavailable active account mapping fails closed; category version race aborts even when mapping stays active',async()=>{
    const id=await draft();await enable();
    const old=await env.DB.prepare("SELECT active FROM ledger_accounts WHERE code='expense_payable'").first<{active:number}>();
    await run("UPDATE ledger_accounts SET active=0 WHERE code='expense_payable'");
    try{await rejectedMessage(()=>confirm(id),'expense accounting mapping unavailable');}finally{await run("UPDATE ledger_accounts SET active=?1 WHERE code='expense_payable'",old!.active);}
    const c=await custom(),target=await draft(facts(c.code)),real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
    let stable:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async stmts=>{await reviseFinancialCategory(ctx(owner),{category_id:c.category_id,expected_version:1,label:'Fictional changed label',account_id:'la_software',active:true});stable=await snapshot();return real.batch(stmts);};
    const revision={expense_id:target,expected_version:1,expense:facts(c.code,'USD',1200)};
    await expect(reviseExpense(ctx(admin,proxy),revision)).rejects.toMatchObject({code:'conflict',message:'expense changed; retry exact request'});
    expect(stable).toBeDefined();expect(await snapshot()).toEqual(stable);expect(await readExpenseDraft(ctx(),target)).toMatchObject({version:1,amount:1000});
    await reviseExpense(ctx(),revision);await confirmExpense(ctx(owner),confirmInput(target,2));
    await rejectedMessage(()=>createExpense(ctx(),input(facts('not_a_category'))),'expense category unavailable');
  });
  it('payment snapshot assertion rejects a concurrent payment even when both would fit',async()=>{
    const id=await draft();await enable();await enable('expense_payment');await confirm(id);
    const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);let stable:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async stmts=>{await recordExpensePayment(ctx(),payInput(id,200));stable=await snapshot();return real.batch(stmts);};
    await expect(recordExpensePayment(ctx(admin,proxy),payInput(id,300))).rejects.toMatchObject({code:'conflict',message:'expense payment changed'});
    expect(stable).toBeDefined();expect(await snapshot()).toEqual(stable);expect(await readExpense(ctx(),id)).toMatchObject({paid_amount:200,outstanding:800});
    await recordExpensePayment(ctx(),payInput(id,300));expect(await readExpense(ctx(),id)).toMatchObject({paid_amount:500,outstanding:500});
  });
  it('rejects invalid balances and unsafe summed settlements even when individual stored amounts are safe',async()=>{
    const id=await draft();await enable();await enable('expense_payment');await confirm(id);
    const p=await recordExpensePayment(ctx(),payInput(id,400));await recordExpensePayment(ctx(),payInput(id,600));
    await corrupt('billing_expense_payments_no_update','UPDATE expense_payments SET amount=?2 WHERE id=?1',p.expense_payment_id,1001);
    await rejectedMessage(()=>readExpense(ctx(),id),'expense balance invalid');
    await rejectedMessage(()=>recordExpensePayment(ctx(),payInput(id,1)),'expense payment exceeds outstanding');
    await corrupt('billing_expense_payments_no_update','UPDATE expense_payments SET amount=?2 WHERE id=?1',p.expense_payment_id,Number.MAX_SAFE_INTEGER);
    await rejectedMessage(()=>readExpense(ctx(),id),'invalid expense payment total');
  });
  it('rejects unknown expenses, reversed report periods and unsafe aggregate recognition totals',async()=>{
    const missing=ulid();await rejectedMessage(()=>readExpenseDraft(ctx(),missing),'expense unavailable');await rejectedMessage(()=>readExpense(ctx(),missing),'expense unavailable');
    await rejectedMessage(()=>report('2026-01-31','2026-01-01'),'invalid expense report period','validation');
    await enable();await confirm(await draft(facts('software','USD',Number.MAX_SAFE_INTEGER)));await confirm(await draft(facts('software','USD',1)));
    await rejectedMessage(()=>report(),'expense period total exceeds safe integer');
  });
  it('enforces actual history boundary of 500 versions without silent truncation',async()=>{
    const id=await draft(),db=env.DB;
    for(let start=2;start<=501;start+=50){
      const stmts:D1PreparedStatement[]=[];
      for(let version=start;version<=Math.min(start+49,501);version++)stmts.push(db.prepare("INSERT INTO expense_history(id,expense_id,version,status,category_code,currency,amount,expense_date,payee_label,description,receipt_ref,created_at,created_by) VALUES(?1,?2,?3,'draft','software','USD',1000,?4,'software_provider','software_subscription',NULL,?5,'user:u_admin')").bind(ulid(),id,version,day,at));
      await db.batch(stmts);
    }
    expect(await readExpenseDraft(ctx(),id)).toMatchObject({version:501});await expect(readExpense(ctx(),id)).rejects.toMatchObject({code:'conflict',message:'expense drill-down requires reviewed export'});
  },15000);
  it('bounds real payment drill-down and posting-date report separately at 500 movements',async()=>{
    const id=await draft(),db=env.DB;await enable();await enable('expense_payment');await confirm(id);
    // Valid fictional historical settlement rows: exact two-line posted journal per one-minor-unit payment.
    for(let start=0;start<501;start+=10){
      const stmts:D1PreparedStatement[]=[];
      for(let i=start;i<Math.min(start+10,501);i++){
        const p=ulid(),j=ulid(),key=crypto.randomUUID().replace(/-/g,'').repeat(2);
        stmts.push(db.prepare("INSERT INTO journal_entries(id,source_type,source_id,posting_kind,posting_date,currency,status,created_at,created_by,updated_at) VALUES(?1,'expense_payment',?2,'pay',?3,'USD','draft',?4,'user:u_admin',?4)").bind(j,p,day,at));
        for(const [account,debit,credit] of [['la_expense_payable',1,0],['la_cash',0,1]] as const)stmts.push(db.prepare("INSERT INTO journal_lines(id,entry_id,currency,account_id,debit,credit,created_at,created_by) VALUES(?1,?2,'USD',?3,?4,?5,?6,'user:u_admin')").bind(ulid(),j,account,debit,credit,at));
        stmts.push(db.prepare("UPDATE journal_entries SET status='posted',posted_at=?2,updated_at=?2 WHERE id=?1").bind(j,at));
        stmts.push(db.prepare("INSERT INTO expense_payments(id,expense_id,currency,amount,payment_date,journal_id,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,'USD',1,?3,?4,?5,?6,'user:u_admin')").bind(p,id,day,j,key,at));
      }
      await db.batch(stmts);
      if(start===490){expect(await readExpense(ctx(),id)).toMatchObject({paid_amount:500,outstanding:500});await expect(report()).rejects.toMatchObject({code:'conflict',message:'expense period requires a narrower selection'});}
    }
    await expect(readExpense(ctx(),id)).rejects.toMatchObject({code:'conflict',message:'expense drill-down requires reviewed export'});
    expect(await report('2026-01-01','2026-01-13')).toMatchObject({recognized_amount:0,paid_amount:0});
  },30000);
});

describe('قرار 4: قفل مسودة المصروف بعد طلب الاعتماد',()=>{
  it('المسودة بتتقفل للتعديل بعد تسجيل طلب الاعتماد',async()=>{
    const id=await draft();
    const c=ctx(owner);
    await approveWithinLimit(c,{operation_type:'expense',operation_id:id,operation_version:2,currency:'USD',amount_minor:1000,prepared_by:'user:u_admin',on_date:day});
    await c.tx.commit();
    await expect(reviseExpense(ctx(),{expense_id:id,expected_version:1,expense:facts('software','USD',1200)})).rejects.toMatchObject({code:'conflict',message:'المسودة اتقدمت للاعتماد ومقفولة للتعديل. أي تعديل محتاج مسودة جديدة بطلب موافقة جديد.'});
  });
});

describe('قرار أحمد 6 ديسمبر (8:35 م): المحاسب يجهّز والمالك/الإدارة يعتمد — المصروفات',()=>{
  const accountant:Principal={kind:'user',userId:'u_accountant',role:'accountant'};
  const addAccountant=()=>run("INSERT INTO users (id,name,username,email,password_hash,role,role_key,active,created_at,updated_at) VALUES ('u_accountant','محاسب تجريبي','u_accountant','u_accountant@example.invalid','x','coordinator','accountant',1,?1,?1)",at);
  it('المحاسب ينشئ ويعدّل ويطلب الاعتماد ← المسودة تتقفل ← مايعتمدش بنفسه ← المالك يعتمد',async()=>{
    await addAccountant();await enable();
    const id=(await createExpense(ctx(accountant),input())).expense_id;
    expect(await reviseExpense(ctx(accountant),{expense_id:id,expected_version:1,expense:facts('software','USD',1200)})).toEqual({expense_id:id,version:2});
    expect(await requestApproval(ctx(accountant),{operation_type:'expense',operation_id:id})).toMatchObject({locked:true,required_role:'admin'});
    const req=await env.DB.prepare("SELECT * FROM finance_approval_requests WHERE operation_type='expense' AND operation_id=?1").bind(id).first() as Record<string,unknown>;
    expect(req).toMatchObject({requested_by:'user:u_accountant',prepared_by:'user:u_accountant',operation_version:3});
    expect(JSON.parse(String(req.summary_json))).toMatchObject({draft_version:2,changes:[{field:'amount',before:1000,after:1200}]});
    await expect(reviseExpense(ctx(accountant),{expense_id:id,expected_version:2,expense:facts('software','USD',1300)})).rejects.toMatchObject({code:'conflict'});
    await expect(confirmExpense(ctx(accountant),confirmInput(id,2))).rejects.toMatchObject({code:'forbidden'});
    await expect(confirmExpense(ctx(owner),confirmInput(id,2))).resolves.toMatchObject({expense_id:id,version:3});
    expect(await env.DB.prepare('SELECT decided_by,decision FROM finance_approvals WHERE request_id=?1').bind(req.id).first()).toMatchObject({decided_by:'user:u_owner',decision:'approved'});
  });
});
