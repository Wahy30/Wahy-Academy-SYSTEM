import { it } from 'vitest';
import { env,expect,resetFamilies,ctx,admin,active,invoice,receipt,close,reopen,snapshot,competingBatch,journal,stmt,issues,rejected } from './support/accounting-review-2';
import { record } from '../src/modules/billing/service';
import { backfillLedgerSource } from '../src/modules/billing/ledger-reconciliation';
it('R2-01 same-key deferred payment wins before close; loser and later retries cannot change the closed posting',async()=>{
 await resetFamilies();await active('invoice','payment');const {f,id}=await invoice();await close('2026-01');
 const v=receipt(f,id);let winner:Awaited<ReturnType<typeof record>>|undefined,settled:Awaited<ReturnType<typeof snapshot>>|undefined;
 const proxy=competingBatch(async()=>{winner=await record(ctx(),v);await close('2026-02');settled=await snapshot();});
 const r=await record(ctx(admin,proxy),v);expect(winner).toBeDefined();expect(r).toEqual(winner);expect(await snapshot()).toEqual(settled);
 expect(await journal('payment',r.payment_id)).toMatchObject({posting_date:'2026-02-01',currency:'USD'});
 expect(await stmt('SELECT COUNT(*) AS n FROM payment_posting_deferrals WHERE payment_id=?1',r.payment_id).first()).toEqual({n:1});
 const next=await record(ctx(),receipt(f,id));expect(await journal('payment',next.payment_id)).toMatchObject({posting_date:'2026-03-01'});
 await close('2026-03');const stable=await snapshot();expect(await record(ctx(),v)).toEqual(r);expect(await backfillLedgerSource(ctx(),{source_type:'payment',source_id:r.payment_id})).toEqual({journal_id:(await journal('payment',r.payment_id)).id,inserted:false});expect(await snapshot()).toEqual(stable);
 await rejected(()=>record(ctx(),{...v,amount:101,allocations:[{invoice_id:id,amount:101}]}));await reopen('2026-01');expect(await journal('payment',r.payment_id)).toMatchObject({posting_date:'2026-02-01'});expect(await issues()).toEqual([]);
},120000);
