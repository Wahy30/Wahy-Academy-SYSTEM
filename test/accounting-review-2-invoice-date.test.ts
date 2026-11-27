// R2-08: A06 receipted invoice creation timestamp versus later legacy backfill.
import { beforeAll,it } from 'vitest';
import { env,expect,resetFamilies,ctx,active,invoice,snapshot,stmt,run,journal,jan,mar,issues } from './support/accounting-review-2';
import { backfillLedgerSource } from '../src/modules/billing/ledger-reconciliation';
import { sourceIssues } from '../src/modules/billing/ledger-legacy';
let id:string;
beforeAll(async()=>{
 await resetFamilies();await active('invoice');
 id=(await invoice(undefined,'USD',false,'2026-01-01','2026-02-01',false)).id;
 expect(await stmt('SELECT created_at FROM invoice_issuances WHERE invoice_id=?1',id).first()).toEqual({created_at:jan.toISOString()});
 expect(await sourceIssues(env.DB,'invoice',id)).toEqual(['missing']);
},120000);
it.fails('R2-08 A06: receipted invoice cannot silently change recognition month before backfill',async()=>{
 const before=await snapshot();
 try{await run('UPDATE invoices SET created_at=?2 WHERE id=?1',id,mar.toISOString());}
 catch(e){if(!/billing_issuance_immutable|billing_draft_immutable/.test(String(e)))throw e;expect(await snapshot()).toEqual(before);}
 const after=await snapshot();
 try{await backfillLedgerSource(ctx(),{source_type:'invoice',source_id:id});}
 catch(e){expect(e).toMatchObject({code:'conflict'});expect(await snapshot()).toEqual(after);return;}
 expect(await stmt('SELECT created_at FROM invoice_issuances WHERE invoice_id=?1',id).first()).toEqual({created_at:jan.toISOString()});
 expect(await journal('invoice',id),'receipt creation time remains January; issues='+JSON.stringify(await issues())).toMatchObject({posting_date:'2026-01-15'});
},120000);
