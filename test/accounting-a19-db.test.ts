// A19 migration: direct DB evidence and reconciliation. Fictional data only.
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { record,type Ctx } from '../src/modules/billing/service';
import { stageJournal } from '../src/modules/billing/ledger-posting';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { sourceIssues } from '../src/modules/billing/ledger-legacy';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';
const at='2026-03-10T12:00:00.000Z',paid_at='2026-01-31T21:30:00.000Z',now=new Date(at);
const admin:Principal={kind:'user',userId:'u_admin',role:'admin'},owner:Principal={kind:'user',userId:'u_owner',role:'owner'};
function ctx(p:Principal=admin):Ctx{return {db:env.DB,now,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db:env.DB,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>now})};}
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const run=(sql:string,...args:unknown[])=>stmt(sql,...args).run();
async function receipt(f:string){
 const i=ulid();await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at,created_by) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-01','USD',1000,0,1000,'open',?3,?3,'user:u_admin')",i,f,at);
 return (await record(ctx(),{family_id:f,amount:100,currency:'USD',paid_at,idempotency_key:crypto.randomUUID(),allocations:[{invoice_id:i,amount:100}]})).payment_id;
}
const snapshot=()=>Promise.all(['payments','payment_posting_deferrals','journal_entries','journal_lines','audit_log','events'].map(async t=>(await stmt('SELECT * FROM '+t+' ORDER BY id').all()).results));
const lock=(period:string)=>run('INSERT INTO period_locks(id,period,created_at,created_by) VALUES(?1,?2,?3,?4)',ulid(),period,at,'user:u_owner');
const evidenceSql='INSERT INTO payment_posting_deferrals(id,payment_id,journal_id,original_date,posting_date,reason_code,period_lock_action_id,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,NULL,?7,?8)';
async function stage(p:string,day:string,original='2026-01-31',reason='closed_period_late_receipt',amount=100,actor='user:u_admin'){
 const c=ctx(),id=ulid(),lines=[{account_id:'la_cash',category_version_id:null,currency:'USD',debit:amount,credit:0,reverses_line_id:null},{account_id:'la_receivable',category_version_id:null,currency:'USD',debit:0,credit:amount,reverses_line_id:null}];
 const j=await stageJournal(c,{source_type:'payment',source_id:p,posting_kind:'record',posting_date:day,currency:'USD',reversal_of:null,lines});
 c.tx.run(evidenceSql,[id,p,j.journal_id,original,day,reason,at,actor],{entity:'payment_posting_deferrals',entityId:id,action:'create'});
 return c.tx.commit();
}
it('A19 validates deferral evidence, exact Cairo date and next open month; preserves missing and immutable facts',async()=>{
 await resetFamilies();const f=(await createCard('+12025550192')).family.id,p=await receipt(f),q=await receipt(f);
 const state=await stmt("SELECT updated_at FROM financial_source_types WHERE code='payment'").first<{updated_at:string}>();
 await setFinancialSourceActive(ctx(owner),{source_type:'payment',active:true,expected_updated_at:state!.updated_at});
 await lock('2026-01');
 for(const attempt of [()=>stage(p,'2026-03-01'),()=>stage(p,'2026-02-01','2026-02-01'),()=>stage(p,'2026-02-01','2026-01-31','other'),()=>stage(p,'2026-02-01','2026-01-31','closed_period_late_receipt',99),()=>stage(p,'2026-02-01','2026-01-31','closed_period_late_receipt',100,'user:u_sales')]){
  const before=await snapshot();await expect(attempt()).rejects.toThrow();expect(await snapshot()).toEqual(before);
 }
 await stage(p,'2026-02-01');expect(await sourceIssues(env.DB,'payment',p)).toEqual([]);expect(await sourceIssues(env.DB,'payment',q)).toEqual(['missing']);
 const before=await snapshot();
 for(const sql of ["UPDATE payment_posting_deferrals SET posting_date='2026-03-01'","DELETE FROM payment_posting_deferrals","INSERT OR REPLACE INTO payment_posting_deferrals SELECT * FROM payment_posting_deferrals","UPDATE payments SET paid_at='2026-01-30T12:00:00.000Z' WHERE id=?1","INSERT OR REPLACE INTO payments SELECT * FROM payments WHERE id=?1","DELETE FROM payments WHERE id=?1"]){
  const a=stmt(sql,...(sql.includes('?1')?[p]:[]));await expect(a.run()).rejects.toThrow(/billing_payment_deferral_(immutable|conflict)/);expect(await snapshot()).toEqual(before);
 }
 // A raw unreceipted wrong-date journal remains a mismatch, not an approved deferral.
 const c=ctx();await stageJournal(c,{source_type:'payment',source_id:q,posting_kind:'record',posting_date:'2026-02-01',currency:'USD',reversal_of:null,lines:[{account_id:'la_cash',category_version_id:null,currency:'USD',debit:100,credit:0,reverses_line_id:null},{account_id:'la_receivable',category_version_id:null,currency:'USD',debit:0,credit:100,reverses_line_id:null}]});await c.tx.commit();
 // عقد ٧ ديسمبر ٢٠٢٦ (0192): الفرق تاريخ ترحيل بس ← posting_date_mismatch.
expect(await sourceIssues(env.DB,'payment',q)).toEqual(['posting_date_mismatch']);
},120000);
