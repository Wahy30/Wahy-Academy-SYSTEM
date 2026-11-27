// R2-09: A06/P02 scope probe for deferred receipt + unreceipted legacy invoice, not a canonical merge.
import { beforeAll,it } from 'vitest';
import { env,expect,resetFamilies,ctx,active,receipt,close,snapshot,stmt,run,journal,jan,mar,ulid,issues,rows } from './support/accounting-review-2';
import { createCard } from './support/families-harness';
import { backfillLedgerSource } from '../src/modules/billing/ledger-reconciliation';
import { record } from '../src/modules/billing/service';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { onFamilyMerged } from '../src/modules/billing/handlers';
let source:string,target:string,id:string,paymentId:string,input:ReturnType<typeof receipt>,recorded:Awaited<ReturnType<typeof record>>;
beforeAll(async()=>{
 await resetFamilies();await active('invoice','payment');
 source=(await createCard('+12025550195')).family.id;target=(await createCard('+12025550197')).family.id;id=ulid();
 await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at,created_by) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-01','USD',1000,0,1000,'open',?3,?3,'user:u_admin')",id,source,jan.toISOString());
 await backfillLedgerSource(ctx(),{source_type:'invoice',source_id:id});await close('2026-01');
 input=receipt(source,id);recorded=await record(ctx(),input);paymentId=recorded.payment_id;
 expect(await journal('payment',paymentId)).toMatchObject({posting_date:'2026-02-01'});expect(await issues()).toEqual([]);
 expect(await stmt('SELECT merged_into_id FROM families WHERE id=?1',source).first()).toEqual({merged_into_id:null});
},120000);
it('R2-09 P02/A06: unrelated family must not acquire both sides of a deferred receipt',async()=>{
 const before=await snapshot();
 try{await env.DB.batch([stmt('UPDATE invoices SET family_id=?2 WHERE id=?1',id,target),stmt('UPDATE payments SET family_id=?2 WHERE id=?1',paymentId,target)]);}
 catch(e){if(!/billing_(issuance|draft|payment_deferral|credit)_immutable|billing_family_closed/.test(String(e)))throw e;expect(await snapshot()).toEqual(before);return;}
 const detected=await issues(),p=await stmt('SELECT family_id FROM payments WHERE id=?1',paymentId).first(),i=await stmt('SELECT family_id FROM invoices WHERE id=?1',id).first();
 expect({p,i},'P02: no merge lineage; reconciliation issues='+JSON.stringify(detected)).toEqual({p:{family_id:source},i:{family_id:source}});
},120000);

it('R2-09 both guards reject standalone ownership changes; audited multi-hop merge and exact replay still work',async()=>{
 const before=await snapshot();
 await expect(run('UPDATE invoices SET family_id=?2 WHERE id=?1',id,target)).rejects.toThrow(/billing_issuance_immutable/);
 await expect(run('UPDATE payments SET family_id=?2 WHERE id=?1',paymentId,target)).rejects.toThrow(/billing_payment_deferral_immutable/);expect(await snapshot()).toEqual(before);
 const final=(await createCard('+12025550198')).family.id,at=mar.toISOString();
 const mark=(from:string,to:string)=>run('UPDATE families SET merged_into_id=?2,deleted_at=?3,updated_at=?3 WHERE id=?1',from,to,at);
 async function plan(from:string,to:string){
  const tx=new TxImpl({db:env.DB,module:def,actor:'handler:billing.onFamilyMerged',now:()=>mar,runtimeCommitOnly:true});
  await onFamilyMerged({id:ulid(),name:'family.merged',payload:{sourceFamilyId:from,targetFamilyId:to},emittedBy:'user:u_admin',at,attempts:0},{env,tx,now:mar});return tx;
 }
 const immutable=()=>Promise.all(['payment_allocations','payment_posting_deferrals','journal_entries','journal_lines','invoice_lines','invoice_issuances'].map(rows));
 const facts=await immutable();
 await mark(source,target);const stale=await plan(source,target);await mark(target,final);
 const beforeStale=await snapshot();await expect(stale.commitByRuntime()).rejects.toMatchObject({code:'conflict'});expect(await snapshot()).toEqual(beforeStale);
 await expect(run('UPDATE invoices SET family_id=?2 WHERE id=?1',id,target)).rejects.toThrow(/billing_issuance_immutable/);
 await expect(run('UPDATE payments SET family_id=?2 WHERE id=?1',paymentId,target)).rejects.toThrow(/billing_payment_deferral_immutable/);
 await (await plan(target,final)).commitByRuntime();
 expect(await stmt('SELECT family_id FROM invoices WHERE id=?1',id).first()).toEqual({family_id:final});expect(await stmt('SELECT family_id FROM payments WHERE id=?1',paymentId).first()).toEqual({family_id:final});expect(await immutable()).toEqual(facts);
 for(const entity of ['invoices','payments'])expect(await stmt("SELECT entity_id FROM audit_log WHERE entity=?1 AND entity_id=?2 AND action='merge' AND json_extract(after_json,'$.source_family_id')=?3",entity,final,target).first()).toEqual({entity_id:final});
 const stable=await snapshot();await (await plan(source,target)).commitByRuntime();expect(await record(ctx(),input)).toEqual(recorded);expect(await snapshot()).toEqual(stable);
 await expect(run('UPDATE invoices SET family_id=?2 WHERE id=?1',id,source)).rejects.toThrow(/billing_issuance_immutable/);
 await expect(run('UPDATE payments SET family_id=?2 WHERE id=?1',paymentId,source)).rejects.toThrow(/billing_payment_deferral_immutable/);expect(await snapshot()).toEqual(stable);expect(await issues()).toEqual([]);
},120000);
