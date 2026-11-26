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
import { createFinancialCategory,reviseFinancialCategory } from '../src/modules/billing/ledger-catalog';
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
  const db=env.DB,names=[...tables.map(t=>'billing_'+t+'_no_delete'),'ledger_financial_category_history_no_delete','ledger_financial_categories_no_delete'],defs=await Promise.all(names.map(n=>db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{sql:string}>()));
  if(defs.some(d=>!d?.sql))throw Error('missing expense fixture guard');
  await db.batch([...names.map(n=>db.prepare('DROP TRIGGER '+n)),...tables.map(t=>db.prepare('DELETE FROM '+t)),db.prepare("DELETE FROM financial_category_history WHERE category_id IN (SELECT id FROM financial_categories WHERE code GLOB 'fake_expense_*')"),db.prepare("DELETE FROM financial_categories WHERE code GLOB 'fake_expense_*'"),...defs.map(d=>db.prepare(d!.sql))]);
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
