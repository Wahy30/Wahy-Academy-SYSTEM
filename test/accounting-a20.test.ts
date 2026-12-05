// A20: force a wrong reason into otherwise valid staged DML; DB must abort the whole batch.
import { seedUsdEgpRate } from './support/fx';
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import type { Ctx } from '../src/modules/billing/service';
import { createExpense,cancelExpense,readExpenseDraft } from '../src/modules/billing/expenses';
import { confirmExpense,voidExpense } from '../src/modules/billing/expense-ledger';
import { createPayroll,cancelPayroll } from '../src/modules/billing/payroll';
import { confirmPayroll,voidPayroll } from '../src/modules/billing/payroll-ledger';
import { createAdSpendAccount,enterManualAdSpend } from '../src/modules/billing/ad-spend';
import { postDeferredAdSpend } from '../src/modules/billing/ad-spend-ledger';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { ulid } from '../src/shared/ulid';
import { resetFamilies } from './support/families-harness';
const at='2026-02-15T12:00:00.000Z',now=new Date(at),day='2026-01-14';
const admin:Principal={kind:'user',userId:'u_admin',role:'admin'},owner:Principal={kind:'user',userId:'u_owner',role:'owner'};
function ctx(p:Principal=admin):Ctx{return {db:env.DB,now,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db:env.DB,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>now})};}
const stmt=(s:string,...a:unknown[])=>env.DB.prepare(s).bind(...a);
const run=(s:string,...a:unknown[])=>stmt(s,...a).run();
const snap=()=>Promise.all(['expense_history','payroll_history','ad_spend_entries','ad_spend_postings','journal_entries','journal_lines','audit_log','events'].map(async t=>(await stmt('SELECT * FROM '+t+' ORDER BY id').all()).results));
async function reject(table:string,index:number,value:unknown,operation:(c:Ctx)=>Promise<unknown>,p:Principal=admin){
 const c=ctx(p),write=c.tx.run.bind(c.tx);let changed=0;
 c.tx.run=(sql,params,audit)=>{if(sql.startsWith('INSERT INTO '+table+'(')){changed++;const a=[...params];a[index]=value;return write(sql,a,audit);}return write(sql,params,audit);};
 const before=await snap();await expect(operation(c)).rejects.toMatchObject({code:'conflict'});expect(changed).toBe(1);expect(await snap()).toEqual(before);
}
async function enable(source_type:string){const s=await stmt('SELECT updated_at FROM financial_source_types WHERE code=?1',source_type).first<{updated_at:string}>();await setFinancialSourceActive(ctx(owner),{source_type,active:true,expected_updated_at:s!.updated_at});}
// actor split for D8 (creator != confirmer), proposed by engineer and ChatGPT; owners have NOT seen it
it('A20 DB guards reject cross-operation, numeric and null reasons without partial writes',async()=>{
 await resetFamilies();await seedUsdEgpRate(env.DB);for(const s of ['expense','payroll_accrual','journal_reversal','ad_spend'])await enable(s);
 const t=ulid();await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake teacher','male',600,?2,?2)",t,at);
 const expense=async()=>(await createExpense(ctx(),{expense:{category_code:'software',currency:'USD',amount:100,expense_date:day,payee_label:'software_provider',description:'software_subscription',receipt_ref:null},idempotency_key:crypto.randomUUID()})).expense_id;
 const payroll=async()=>(await createPayroll(ctx(owner),{payroll:{category_code:'teacher_pay',currency:'USD',amount:100,period_start:'2026-01-01',period_end:day,teacher_id:t},idempotency_key:crypto.randomUUID()})).payroll_id;
 const e=await expense(),p=await payroll(),ec={expense_id:e,expected_version:1,reason_code:'retired_category'},pc={payroll_id:p,expected_version:1,reason_code:'incorrect_calculation'};
 const stable=await snap();
 await expect(cancelExpense(ctx(),{...ec,reason_code:'other'})).rejects.toMatchObject({code:'validation'});
 await expect(cancelPayroll(ctx(),{...pc,reason_code:'late_expense'})).rejects.toMatchObject({code:'validation'});
 expect(await snap()).toEqual(stable);
 for(const bad of [null,'2025550199','late_expense','other'])await reject('expense_history',14,bad,c=>cancelExpense(c,ec));
 for(const bad of [null,'2025550199','expense_cancelled','other'])await reject('payroll_history',13,bad,c=>cancelPayroll(c,pc));
 await cancelExpense(ctx(),ec);await cancelPayroll(ctx(),pc);
 // Simulate a pre-0054 row using one isolated batch with the new guard restored.
 const legacy=await expense(),guard='billing_expense_reason_allowed',saved=await stmt("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1",guard).first<{sql:string}>();
 if(!saved?.sql)throw Error('missing A20 guard');
 const oldInput={expense_id:legacy,expected_version:1,reason_code:'2025550199'};
 const db=env.DB,proxy=Object.create(db) as D1Database;proxy.prepare=db.prepare.bind(db);
 proxy.batch=async <R=unknown>(stmts:D1PreparedStatement[]):Promise<D1Result<R>[]>=>{const rows=await db.batch<R>([db.prepare('DROP TRIGGER '+guard),...stmts,db.prepare(saved.sql)]);return rows.slice(1,-1);};
 const h:Ctx={...ctx(),db:proxy,tx:new TxImpl({db:proxy,module:def,actor:'user:u_admin',now:()=>now})},hw=h.tx.run.bind(h.tx);
 h.tx.run=(sql,params,audit)=>{if(sql.startsWith('INSERT INTO expense_history(')){const a=[...params];a[14]=oldInput.reason_code;return hw(sql,a,audit);}return hw(sql,params,audit);};
 try{await cancelExpense(h,{...oldInput,reason_code:'correction'});}finally{if(!await stmt("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name=?1",guard).first())await run(saved.sql);}
 const historicalStable=await snap();expect(await cancelExpense(ctx(),oldInput)).toEqual({expense_id:legacy,version:2});expect(await snap()).toEqual(historicalStable);
 expect(await stmt('SELECT reason_code FROM expense_history WHERE expense_id=?1 AND version=2',legacy).first()).toEqual({reason_code:oldInput.reason_code});
 expect((await readExpenseDraft(ctx(),legacy)).reason_code).toBe('legacy_reason');

 await run("INSERT INTO period_locks(id,period,created_at,created_by) VALUES(?1,'2026-01',?2,'user:u_owner')",ulid(),at);
 const e2=await expense(),p2=await payroll(),ed={expense_id:e2,expected_version:1,deferral_reason:'late_expense'},pd={payroll_id:p2,expected_version:1,deferral_reason:'late_salary',approval_reason:'مراجعة المرتب'};
 await reject('expense_history',14,'late_salary',c=>confirmExpense(c,ed),owner);await reject('payroll_history',13,'late_expense',c=>confirmPayroll(c,pd));
 await confirmExpense(ctx(owner),ed);await confirmPayroll(ctx(),pd);
 const ev={expense_id:e2,expected_version:2,reason_code:'correction'},pv={payroll_id:p2,expected_version:2,reason_code:'incorrect_calculation'};
 await reject('expense_history',14,'retired_category',c=>voidExpense(c,ev));await reject('payroll_history',13,'late_salary',c=>voidPayroll(c,pv));await voidExpense(ctx(),ev);await voidPayroll(ctx(),pv);
 const a=(await createAdSpendAccount(ctx(),{platform:'meta',platform_account_id:'fake_'+ulid(),currency:'USD',sync_start_date:null,active:true})).account_id;
 const base={account_id:a,day,campaign_key:'fake_campaign',currency:'USD',amount:100,kind:'base',reason_code:null,idempotency_key:crypto.randomUUID()};
 await reject('ad_spend_entries',9,'correction',c=>enterManualAdSpend(c,base));const b=await enterManualAdSpend(ctx(),base);
 const adj={...base,amount:10,kind:'adjustment',reason_code:'correction',idempotency_key:crypto.randomUUID()};
 await reject('ad_spend_entries',9,'platform_restatement',c=>enterManualAdSpend(c,adj));await enterManualAdSpend(ctx(),adj);
 const posting={entry_id:b.entry_id,reason_code:'late_ad_spend'};await reject('ad_spend_postings',4,'other',c=>postDeferredAdSpend(c,posting));await postDeferredAdSpend(ctx(),posting);
},120000);
