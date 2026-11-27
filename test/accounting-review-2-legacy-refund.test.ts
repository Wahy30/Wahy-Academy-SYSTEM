// R2-06: legacy refund close ordering; owner/accountant decision A04/B19/B20 required.
import { beforeAll,it } from 'vitest';
import { expect,resetFamilies,ctx,owner,active,invoice,receipt,close,snapshot,stmt,journal,issues,refundGate,rejected } from './support/accounting-review-2';
import { record } from '../src/modules/billing/service';
import { createRefundApproval,recordRefund } from '../src/modules/billing/refunds';
import { backfillLedgerSource } from '../src/modules/billing/ledger-reconciliation';
import { sourceIssues } from '../src/modules/billing/ledger-legacy';
import { env } from './support/accounting-review-2';
let paymentId:string,v:{approval_id:string;idempotency_key:string};
beforeAll(async()=>{
 await resetFamilies();await active('invoice','payment','refund');await refundGate();const {f,id}=await invoice(undefined,'USD',false);await close('2026-01');
 const p=await record(ctx(),receipt(f,id,400));paymentId=p.payment_id;expect(await journal('payment',paymentId)).toMatchObject({posting_date:'2026-02-01'});await close('2026-02');
 const allocation=await stmt('SELECT id FROM payment_allocations WHERE payment_id=?1',paymentId).first<{id:string}>();if(!allocation)throw Error('missing refund allocation');
 const body={payment_id:paymentId,amount:100,currency:'USD',reason_code:'service_cancelled',allocations:[{allocation_id:allocation.id,amount:100}],idempotency_key:crypto.randomUUID(),requester_user_id:'u_admin'};
 const a=await createRefundApproval(ctx(owner),body);v={approval_id:a.approval_id,idempotency_key:body.idempotency_key};expect(await issues()).toEqual([]);await close('2026-03');
},120000);
it.fails('R2-06 owner policy: a refund after close must not leave a recorded cash-out with no eligible ledger posting',async()=>{
 const before=await snapshot(),proof=await stmt('SELECT * FROM payment_posting_deferrals WHERE payment_id=?1',paymentId).first();let r:Awaited<ReturnType<typeof recordRefund>>;
 try{r=await recordRefund(ctx(),v);}catch(e){expect(e).toMatchObject({code:'conflict'});expect(await snapshot()).toEqual(before);return;}
 const stable=await snapshot();expect(await recordRefund(ctx(),v)).toEqual(r);expect(await snapshot()).toEqual(stable);expect(await stmt('SELECT * FROM payment_posting_deferrals WHERE payment_id=?1',paymentId).first()).toEqual(proof);
 const missing=await sourceIssues(env.DB,'refund',r.refund_id);
 if(missing.includes('missing'))await rejected(()=>backfillLedgerSource(ctx(),{source_type:'refund',source_id:r.refund_id}));
 expect(missing,'A04/B19/B20: refund accepted but missing journal after period close').toEqual([]);
},120000);
