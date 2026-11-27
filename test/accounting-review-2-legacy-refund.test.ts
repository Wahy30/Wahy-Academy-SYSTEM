// R2-06: legacy refund close ordering; owner/accountant decision A04/B19/B20 required.
import { beforeAll,it } from 'vitest';
import { expect,resetFamilies,ctx,owner,active,invoice,receipt,close,snapshot,stmt,journal,issues,refundGate,rejected,apr,run,reopen } from './support/accounting-review-2';
import { record } from '../src/modules/billing/service';
import { createRefundApproval,recordRefund } from '../src/modules/billing/refunds';
import { backfillLedgerSource } from '../src/modules/billing/ledger-reconciliation';
import { sourceIssues } from '../src/modules/billing/ledger-legacy';
import { env } from './support/accounting-review-2';
import { module } from '../src/modules/billing/module';
import { buildRuntime } from '../src/worker/registry';
import { dispatchEvent } from '../src/worker/outbox';
import type { EventPayloads } from '../src/contracts/events';
import { readLedgerJournal,readLedgerReport } from '../src/modules/billing/ledger-reports';
let paymentId:string,v:{approval_id:string;idempotency_key:string};
beforeAll(async()=>{
 await resetFamilies();await active('invoice','payment','refund');await refundGate();const {f,id}=await invoice(undefined,'USD',false);await close('2026-01');
 const p=await record(ctx(),receipt(f,id,400));paymentId=p.payment_id;expect(await journal('payment',paymentId)).toMatchObject({posting_date:'2026-02-01'});await close('2026-02');
 const allocation=await stmt('SELECT id FROM payment_allocations WHERE payment_id=?1',paymentId).first<{id:string}>();if(!allocation)throw Error('missing refund allocation');
 const body={payment_id:paymentId,amount:100,currency:'USD',reason_code:'service_cancelled',allocations:[{allocation_id:allocation.id,amount:100}],idempotency_key:crypto.randomUUID(),requester_user_id:'u_admin'};
 const a=await createRefundApproval(ctx(owner),body);v={approval_id:a.approval_id,idempotency_key:body.idempotency_key};expect(await issues()).toEqual([]);await close('2026-03');
},120000);
it('R2-06 owner policy: a refund after close must not leave a recorded cash-out with no eligible ledger posting',async()=>{
 const before=await snapshot(),proof=await stmt('SELECT * FROM payment_posting_deferrals WHERE payment_id=?1',paymentId).first();let r:Awaited<ReturnType<typeof recordRefund>>;
 try{r=await recordRefund(ctx(),v);}catch(e){expect(e).toMatchObject({code:'conflict'});expect(await snapshot()).toEqual(before);return;}
 const stable=await snapshot();expect(await recordRefund(ctx(),v)).toEqual(r);expect(await snapshot()).toEqual(stable);expect(await stmt('SELECT * FROM payment_posting_deferrals WHERE payment_id=?1',paymentId).first()).toEqual(proof);
 const missing=await sourceIssues(env.DB,'refund',r.refund_id);
 if(missing.includes('missing'))await rejected(()=>backfillLedgerSource(ctx(),{source_type:'refund',source_id:r.refund_id}));
 expect(missing,'A04/B19/B20: refund accepted but missing journal after period close').toEqual([]);
},120000);

it('R2-06 historical disabled-source refund backfills once with immutable evidence and exact Cairo reports',async()=>{
 await run("UPDATE financial_source_types SET active=0 WHERE code='refund'");
 const r=await recordRefund(ctx(),v);expect(await sourceIssues(env.DB,'refund',r.refund_id)).toEqual(['missing']);await active('refund');
 const old=await stmt('SELECT * FROM refunds WHERE id=?1',r.refund_id).first();
 await rejected(()=>backfillLedgerSource(ctx(),{source_type:'refund',source_id:r.refund_id}));
 const j=await backfillLedgerSource(ctx(undefined,env.DB,apr),{source_type:'refund',source_id:r.refund_id});
 expect(j.inserted).toBe(true);expect(await journal('refund',r.refund_id)).toMatchObject({posting_date:'2026-04-01',currency:'USD'});
 const evidence=await stmt('SELECT * FROM refund_posting_deferrals WHERE refund_id=?1',r.refund_id).first();expect(evidence).toMatchObject({original_date:'2026-03-10',posting_date:'2026-04-01',reason_code:'closed_period_late_refund',journal_id:j.journal_id});
 expect(await stmt('SELECT * FROM refunds WHERE id=?1',r.refund_id).first()).toEqual(old);expect(await issues()).toEqual([]);
 const before=await snapshot();await expect(run("UPDATE refund_posting_deferrals SET reason_code='other' WHERE refund_id=?1",r.refund_id)).rejects.toThrow(/billing_refund_deferral_immutable/);await expect(run('DELETE FROM refund_posting_deferrals WHERE refund_id=?1',r.refund_id)).rejects.toThrow(/billing_refund_deferral_immutable/);expect(await snapshot()).toEqual(before);
 await close('2026-04',apr);const stable=await snapshot();expect(await backfillLedgerSource(ctx(undefined,env.DB,apr),{source_type:'refund',source_id:r.refund_id})).toEqual({journal_id:j.journal_id,inserted:false});expect(await recordRefund(ctx(),v)).toEqual(r);expect(await snapshot()).toEqual(stable);
 await reopen('2026-03');expect(await issues()).toEqual([]);expect(await stmt('SELECT * FROM refund_posting_deferrals WHERE refund_id=?1',r.refund_id).first()).toEqual(evidence);
 const detail=await readLedgerJournal(ctx(),j.journal_id);expect(detail.source.related).toEqual([expect.objectContaining({reason_code:'closed_period_late_refund',original_date:'2026-03-10',posting_date:'2026-04-01'})]);
 const cash=await readLedgerReport(ctx(),{kind:'cash_movements',currency:'USD',period_start:'2026-04-01',period_end:'2026-04-30',limit:100,after:null});expect(cash.total.cash_out).toBe(100);expect(cash.rows.flatMap(r=>r.lines)).toEqual([expect.objectContaining({refund_deferral_reason:'closed_period_late_refund'})]);
},120000);

it('R2-06 actual refund outbox handler cannot authorize deferral; retry and duplicate after authorized backfill are read-only',async()=>{
 await run("UPDATE financial_source_types SET active=0 WHERE code='refund'");
 const r=await recordRefund(ctx(),v);await active('refund');
 const event=await stmt("SELECT id,payload_json FROM events WHERE name='payment.refunded' AND json_extract(payload_json,'$.paymentId')=?1",paymentId).first<{id:string;payload_json:string}>();
 if(!event)throw Error('missing actual refund outbox event');
 const rt=buildRuntime([module]),handler='billing.onLedgerPaymentRefunded';
 const done=async(id:string)=>stmt('SELECT handler FROM event_handlers_done WHERE event_id=?1 AND handler=?2',id,handler).first();
 // Only outbox metadata may change on dispatch; the helper snapshot's final element is events.
 const financial=async()=> (await snapshot()).slice(0,-1);
 const before=await financial();
 expect(await dispatchEvent(env,rt,event.id,apr)).toBe('retry');expect(await done(event.id)).toBeNull();
 expect(await stmt('SELECT status,attempts,last_error FROM events WHERE id=?1',event.id).first()).toMatchObject({status:'failed',attempts:1,last_error:expect.stringContaining('closed refund period requires authorized legacy deferral')});
 expect(await financial()).toEqual(before);expect(await sourceIssues(env.DB,'refund',r.refund_id)).toEqual(['missing']);
 const j=await backfillLedgerSource(ctx(owner,env.DB,apr),{source_type:'refund',source_id:r.refund_id});expect(j.inserted).toBe(true);
 expect(await journal('refund',r.refund_id)).toMatchObject({posting_date:'2026-04-01',currency:'USD'});
 expect(await stmt('SELECT journal_id,original_date,posting_date,reason_code FROM refund_posting_deferrals WHERE refund_id=?1',r.refund_id).first()).toEqual({journal_id:j.journal_id,original_date:'2026-03-10',posting_date:'2026-04-01',reason_code:'closed_period_late_refund'});
 await close('2026-04',apr);const stable=await financial();
 expect(await dispatchEvent(env,rt,event.id,apr)).toBe('done');expect(await done(event.id)).toEqual({handler});expect(await financial()).toEqual(stable);
 expect(await dispatchEvent(env,rt,event.id,apr)).toBe('skipped');expect(await financial()).toEqual(stable);
 const c=ctx(owner,env.DB,apr),duplicate=c.tx.emit('payment.refunded',JSON.parse(event.payload_json) as EventPayloads['payment.refunded']);await c.tx.commit();
 const duplicateBaseline=await financial();expect(await dispatchEvent(env,rt,duplicate,apr)).toBe('done');expect(await done(duplicate)).toEqual({handler});expect(await financial()).toEqual(duplicateBaseline);
 expect(await issues()).toEqual([]);expect(await stmt("SELECT COUNT(*) AS n FROM journal_entries WHERE source_type='refund' AND source_id=?1",r.refund_id).first()).toEqual({n:1});
},120000);
