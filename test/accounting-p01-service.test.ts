// P01 services: approved inputs, internal references and historical transitions without rewriting facts.
import { seedUsdEgpRate } from './support/fx';
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import type { Ctx } from '../src/modules/billing/service';
import { createExpense,reviseExpense,cancelExpense,readExpenseDraft } from '../src/modules/billing/expenses';
import { confirmExpense,voidExpense,recordExpensePayment,readExpense,readExpensesByPeriod } from '../src/modules/billing/expense-ledger';
import { readLedgerJournal } from '../src/modules/billing/ledger-reports';
import { reconcileLedger } from '../src/modules/billing/ledger-reconciliation';
import { correctionKey } from '../src/modules/billing/correction-common';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { ulid } from '../src/shared/ulid';
import { resetFamilies } from './support/families-harness';
const at='2026-01-15T12:00:00.000Z',now=new Date(at),day='2026-01-14',guard='billing_expense_labels_allowed';
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'},sales:Principal={kind:'user',userId:'u_sales',role:'sales'};
function ctx(p:Principal=admin):Ctx{return {db:env.DB,now,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db:env.DB,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>now})};}
const stmt=(s:string,...a:unknown[])=>env.DB.prepare(s).bind(...a);
const snap=()=>Promise.all(['expenses','expense_history','expense_payments','journal_entries','journal_lines','audit_log','events'].map(async t=>(await stmt('SELECT * FROM '+t+' ORDER BY id').all()).results));
const facts={category_code:'software',currency:'USD',amount:100,expense_date:day,payee_label:'software_provider',description:'software_subscription',receipt_ref:'internal_receipt'};
const legacyFacts={...facts,payee_label:'Fake Person',description:'fictional.person@example.test',receipt_ref:'2025550199'};
const row=(id:string,v:number)=>stmt('SELECT * FROM expense_history WHERE expense_id=?1 AND version=?2',id,v).first();
async function historical(){
 const id=ulid(),key=crypto.randomUUID(),hash=await correctionKey('expense',key),db=env.DB,saved=await stmt("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1",guard).first<{sql:string}>();if(!saved?.sql)throw Error('missing P01 guard');
 try{await db.batch([db.prepare('DROP TRIGGER '+guard),stmt("INSERT INTO expenses(id,idempotency_key_hash,created_at,created_by) VALUES(?1,?2,?3,'user:u_admin')",id,hash,at),stmt("INSERT INTO expense_history(id,expense_id,version,status,category_code,currency,amount,expense_date,payee_label,description,receipt_ref,created_at,created_by) VALUES(?1,?2,1,'draft','software','USD',100,?3,?4,?5,?6,?7,'user:u_admin')",ulid(),id,day,legacyFacts.payee_label,legacyFacts.description,legacyFacts.receipt_ref,at),db.prepare(saved.sql)]);}
 finally{if(!await stmt("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name=?1",guard).first())await db.prepare(saved.sql).run();}
 return {id,input:{expense:legacyFacts,idempotency_key:key}};
}
async function enable(source_type:string){const s=await stmt('SELECT updated_at FROM financial_source_types WHERE code=?1',source_type).first<{updated_at:string}>();await setFinancialSourceActive(ctx(owner),{source_type,active:true,expected_updated_at:s!.updated_at});}
it('P01 services reject arbitrary metadata, generate a bound receipt, preserve replay and suppress only new legacy snapshots',async()=>{
 await resetFamilies();await seedUsdEgpRate(env.DB);for(const s of ['expense','expense_payment','journal_reversal'])await enable(s);
 for(const change of [{payee_label:'Fake Person'},{description:'fictional.person@example.test'},{receipt_ref:'2025550199'},{receipt_ref:'receipt_'+ulid()},{payee_label:'legacy_payee'}]){
  const before=await snap();await expect(createExpense(ctx(),{expense:{...facts,...change},idempotency_key:crypto.randomUUID()})).rejects.toMatchObject({code:'validation'});expect(await snap()).toEqual(before);
 }
 const v={expense:facts,idempotency_key:crypto.randomUUID()},r=await createExpense(ctx(),v),id=r.expense_id;
 expect(await row(id,1)).toMatchObject({payee_label:facts.payee_label,description:facts.description,receipt_ref:'receipt_'+id});const stable=await snap();expect(await createExpense(ctx(),v)).toEqual(r);expect(await snap()).toEqual(stable);
 await expect(reviseExpense(ctx(),{expense_id:id,expected_version:1,expense:{...facts,description:'fictional.person@example.test'}})).rejects.toMatchObject({code:'validation'});expect(await snap()).toEqual(stable);
 await reviseExpense(ctx(),{expense_id:id,expected_version:1,expense:{...facts,description:'hosting_service',receipt_ref:'receipt_'+id}});
 expect(await row(id,2)).toMatchObject({description:'hosting_service',receipt_ref:'receipt_'+id});
 const old=await historical(),prior=await row(old.id,1),beforeReplay=await snap();
 const safe={payee_label:'legacy_payee',description:'legacy_description',receipt_ref:null};
 expect(await readExpenseDraft(ctx(),old.id)).toMatchObject(safe);
 await expect(readExpenseDraft(ctx(sales),old.id)).rejects.toMatchObject({code:'forbidden'});
 expect(await readExpenseDraft(ctx(),id)).toMatchObject({description:'hosting_service',receipt_ref:'receipt_'+id});
 expect(await snap()).toEqual(beforeReplay);
 expect(await createExpense(ctx(),old.input)).toEqual({expense_id:old.id,version:1});expect(await snap()).toEqual(beforeReplay);
 await expect(createExpense(ctx(),{...old.input,expense:{...legacyFacts,amount:101}})).rejects.toMatchObject({code:'conflict'});
 const c=await confirmExpense(ctx(owner),{expense_id:old.id,expected_version:1,deferral_reason:null});expect(await row(old.id,2)).toMatchObject({amount:100,currency:'USD',expense_date:day,payee_label:'legacy_payee',description:'legacy_description',receipt_ref:null});
 const rev=await voidExpense(ctx(),{expense_id:old.id,expected_version:2,reason_code:'correction'});expect(await row(old.id,3)).toMatchObject({amount:100,currency:'USD',payee_label:'legacy_payee',description:'legacy_description',receipt_ref:null});expect(await row(old.id,1)).toEqual(prior);
 const cancelled=await historical();await cancelExpense(ctx(),{expense_id:cancelled.id,expected_version:1,reason_code:'correction'});expect(await row(cancelled.id,2)).toMatchObject({amount:100,payee_label:'legacy_payee',description:'legacy_description',receipt_ref:null});
 const payable=await historical();await confirmExpense(ctx(owner),{expense_id:payable.id,expected_version:1,deferral_reason:null});await recordExpensePayment(ctx(),{expense_id:payable.id,currency:'USD',amount:100,payment_date:day,idempotency_key:crypto.randomUUID()});
 expect(c.journal_id).not.toBe(rev.journal_id);
 const readStable=await snap(),detail=await readExpense(ctx(),old.id);expect(detail.expense).toMatchObject({...safe,amount:100,currency:'USD',status:'voided'});expect(detail.history).toHaveLength(3);
 for(const h of detail.history)expect(h).toMatchObject(safe);
 expect(await readExpense(ctx(owner),old.id)).toEqual(detail);await expect(readExpense(ctx(sales),old.id)).rejects.toMatchObject({code:'forbidden'});
 if(!c.journal_id||!rev.journal_id)throw Error('missing P01 journal');
 const report=await readExpensesByPeriod(ctx(),{period_start:'2026-01-01',period_end:'2026-01-31',currency:'USD',category_code:null});
 expect(report).toMatchObject({recognized_amount:100,paid_amount:100});
 for(const value of [detail,await readLedgerJournal(ctx(),c.journal_id),await readLedgerJournal(ctx(),rev.journal_id),report])for(const raw of [legacyFacts.payee_label,legacyFacts.description,legacyFacts.receipt_ref])expect(JSON.stringify(value)).not.toContain(raw);
 expect((await reconcileLedger(ctx(),{limit:100,after:null})).issues).toEqual([]);expect(await snap()).toEqual(readStable);expect(await row(old.id,1)).toEqual(prior);
},120000);
