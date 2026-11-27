// A06 follow-up: regression first, fictional receipted invoice attribution and canonical merge.
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { record,type Ctx } from '../src/modules/billing/service';
import { issueInvoice } from '../src/modules/billing/invoice-issuance';
import { onFamilyMerged } from '../src/modules/billing/handlers';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { backfillLedgerSource,reconcileLedger } from '../src/modules/billing/ledger-reconciliation';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';
const at='2026-11-15T12:00:00.000Z',now=new Date(at);
const admin:Principal={kind:'user',userId:'u_admin',role:'admin'},owner:Principal={kind:'user',userId:'u_owner',role:'owner'};
function ctx(p:Principal=admin):Ctx{return {db:env.DB,now,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db:env.DB,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>now})};}
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const run=(sql:string,...args:unknown[])=>stmt(sql,...args).run();
const rows=async(t:string)=>(await stmt('SELECT * FROM '+t+' ORDER BY id').all()).results;
const immutable=()=>Promise.all(['invoice_lines','invoice_issuances','payment_allocations','journal_entries','journal_lines'].map(rows));
const snapshot=()=>Promise.all(['invoices','payments','invoice_lines','invoice_issuances','payment_allocations','journal_entries','journal_lines','audit_log','events'].map(rows));
const mark=(source:string,target:string)=>run('UPDATE families SET merged_into_id=?2,deleted_at=?3,updated_at=?3 WHERE id=?1',source,target,at);
async function plan(source:string,target:string){
 const tx=new TxImpl({db:env.DB,module:def,actor:'handler:billing.onFamilyMerged',now:()=>now,runtimeCommitOnly:true});
 await onFamilyMerged({id:ulid(),name:'family.merged',payload:{sourceFamilyId:source,targetFamilyId:target},emittedBy:'user:u_admin',at,attempts:0},{env,tx,now});return tx;
}
async function enable(source_type:string){const s=await stmt('SELECT updated_at FROM financial_source_types WHERE code=?1',source_type).first<{updated_at:string}>();await setFinancialSourceActive(ctx(owner),{source_type,active:true,expected_updated_at:s!.updated_at});}
it('A06 rejects issued invoice period/due-date rewrites and unrelated or intermediate family moves; canonical merge remains audited',async()=>{
 await resetFamilies();const a=(await createCard('+12025550181')).family.id,b=(await createCard('+12025550182')).family.id,c=(await createCard('+12025550183')).family.id,d=(await createCard('+12025550184')).family.id,t=ulid(),child=ulid(),sub=ulid();
 await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake teacher','male',600,?2,?2)",t,at);
 await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake child',?3,?3)",child,a,at);
 await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-01-01','Africa/Cairo',?5,?5)",sub,child,a,t,at);
 const v={family_id:a,period_start:'2026-01-01',period_end:'2026-02-01',due_date:'2026-01-05',currency:'USD',subtotal:1000,discount_total:0,total:1000,idempotency_key:crypto.randomUUID(),lines:[{subscription_id:sub,currency:'USD',amount:1000,discount_amount:0}]};
 const issued=await issueInvoice(ctx(),v),id=issued.invoice_id;await enable('invoice');await backfillLedgerSource(ctx(),{source_type:'invoice',source_id:id});await enable('payment');
 const first=await record(ctx(),{family_id:a,amount:100,currency:'USD',paid_at:at,idempotency_key:crypto.randomUUID(),allocations:[{invoice_id:id,amount:100}]});
 const reject=async(sql:string,...args:unknown[])=>{const before=await snapshot();await expect(run(sql,...args)).rejects.toThrow(/billing_issuance_immutable/);expect(await snapshot()).toEqual(before);};
 await reject("UPDATE invoices SET period_start='2026-01-02' WHERE id=?1",id);
 await reject("UPDATE invoices SET period_end='2026-02-02' WHERE id=?1",id);
 await reject("UPDATE invoices SET period_start='2026-02-01',period_end='2026-03-01' WHERE id=?1",id);
 await reject("UPDATE invoices SET due_date='2026-01-06' WHERE id=?1",id);
 await reject('UPDATE invoices SET family_id=?2 WHERE id=?1',id,d);
 // No-op facts and normal settlement remain legal, with exact pre-merge issuance replay.
 await run('UPDATE invoices SET family_id=family_id,period_start=period_start,period_end=period_end,due_date=due_date,updated_at=?2 WHERE id=?1',id,at);
 const replay=await snapshot();expect(await issueInvoice(ctx(),v)).toEqual(issued);expect(await snapshot()).toEqual(replay);
 expect(await stmt('SELECT status FROM invoices WHERE id=?1',id).first()).toEqual({status:'partial'});
 // Simulate delayed A→B followed by B→C. Reject stale plan and intermediate B; retry follows current final C.
 await mark(a,b);const stale=await plan(a,b);await mark(b,c);
 const beforeStale=await snapshot();await expect(stale.commitByRuntime()).rejects.toMatchObject({code:'conflict'});expect(await snapshot()).toEqual(beforeStale);
 await reject('UPDATE invoices SET family_id=?2 WHERE id=?1',id,b);
 await reject('UPDATE invoices SET family_id=?2,period_end=\'2026-03-01\' WHERE id=?1',id,c);
 const facts=await immutable(),before=await stmt('SELECT * FROM invoices WHERE id=?1',id).first<Record<string,unknown>>();
 await (await plan(b,c)).commitByRuntime();
 expect(await stmt('SELECT * FROM invoices WHERE id=?1',id).first()).toEqual({...before,family_id:c,updated_at:at});
 expect(await stmt('SELECT family_id FROM payments WHERE id=?1',first.payment_id).first()).toEqual({family_id:c});expect(await immutable()).toEqual(facts);
 expect(await stmt("SELECT entity_id FROM audit_log WHERE entity='invoices' AND action='merge' AND entity_id=?1 AND json_extract(after_json,'$.source_family_id')=?2",c,b).first()).toEqual({entity_id:c});
 const settled=await snapshot();await (await plan(a,b)).commitByRuntime();expect(await snapshot()).toEqual(settled);
 await reject('UPDATE invoices SET family_id=?2 WHERE id=?1',id,a);
 await reject('UPDATE invoices SET family_id=?2 WHERE id=?1',id,d);
 await record(ctx(),{family_id:c,amount:900,currency:'USD',paid_at:at,idempotency_key:crypto.randomUUID(),allocations:[{invoice_id:id,amount:900}]});
 expect(await stmt('SELECT family_id,period_start,period_end,due_date,total,status FROM invoices WHERE id=?1',id).first()).toEqual({family_id:c,period_start:v.period_start,period_end:v.period_end,due_date:v.due_date,total:1000,status:'paid'});
 expect((await reconcileLedger(ctx(),{limit:100,after:null})).issues).toEqual([]);
},120000);
