// R2-09: A06/P02 scope probe for deferred receipt + unreceipted legacy invoice, not a canonical merge.
import { beforeAll,it } from 'vitest';
import { env,expect,resetFamilies,ctx,active,receipt,close,snapshot,stmt,run,journal,jan,ulid,issues } from './support/accounting-review-2';
import { createCard } from './support/families-harness';
import { backfillLedgerSource } from '../src/modules/billing/ledger-reconciliation';
import { record } from '../src/modules/billing/service';
let source:string,target:string,id:string,paymentId:string;
beforeAll(async()=>{
 await resetFamilies();await active('invoice','payment');
 source=(await createCard('+12025550195')).family.id;target=(await createCard('+12025550197')).family.id;id=ulid();
 await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at,created_by) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-01','USD',1000,0,1000,'open',?3,?3,'user:u_admin')",id,source,jan.toISOString());
 await backfillLedgerSource(ctx(),{source_type:'invoice',source_id:id});await close('2026-01');
 paymentId=(await record(ctx(),receipt(source,id))).payment_id;
 expect(await journal('payment',paymentId)).toMatchObject({posting_date:'2026-02-01'});expect(await issues()).toEqual([]);
 expect(await stmt('SELECT merged_into_id FROM families WHERE id=?1',source).first()).toEqual({merged_into_id:null});
},120000);
it.fails('R2-09 P02/A06: unrelated family must not acquire both sides of a deferred receipt',async()=>{
 const before=await snapshot();
 try{await env.DB.batch([stmt('UPDATE invoices SET family_id=?2 WHERE id=?1',id,target),stmt('UPDATE payments SET family_id=?2 WHERE id=?1',paymentId,target)]);}
 catch(e){if(!/billing_(issuance|draft|payment_deferral|credit)_immutable|billing_family_closed/.test(String(e)))throw e;expect(await snapshot()).toEqual(before);return;}
 const detected=await issues(),p=await stmt('SELECT family_id FROM payments WHERE id=?1',paymentId).first(),i=await stmt('SELECT family_id FROM invoices WHERE id=?1',id).first();
 expect({p,i},'P02: no merge lineage; reconciliation issues='+JSON.stringify(detected)).toEqual({p:{family_id:source},i:{family_id:source}});
},120000);
