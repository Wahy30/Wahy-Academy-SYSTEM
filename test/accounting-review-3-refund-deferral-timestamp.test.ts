// R3-14: real D1 CHECK isolation for 0059:11, with fictional historical refund facts.
import { seedUsdEgpRate } from './support/fx';
import { it } from 'vitest';
import { env,expect,resetFamilies,ctx,owner,active,invoice,receipt,close,snapshot,stmt,issues,refundGate,run,ulid } from './support/accounting-review-2';
import { record } from '../src/modules/billing/service';
import { createRefundApproval,recordRefund } from '../src/modules/billing/refunds';
import { sourceIssues } from '../src/modules/billing/ledger-legacy';

it('R3-14 0059:11 rejects a parseable noncanonical deferral timestamp atomically',async()=>{
  await resetFamilies();await seedUsdEgpRate(env.DB);await active('invoice','payment');await refundGate();
  const {f,id}=await invoice(undefined,'USD',false),p=await record(ctx(),receipt(f,id,400));
  const allocation=await stmt('SELECT id FROM payment_allocations WHERE payment_id=?1',p.payment_id).first<{id:string}>();
  if(!allocation)throw Error('missing refund allocation');
  const body={payment_id:p.payment_id,amount:100,currency:'USD',reason_code:'service_cancelled',allocations:[{allocation_id:allocation.id,amount:100}],idempotency_key:crypto.randomUUID(),requester_user_id:'u_admin'};
  const approval=await createRefundApproval(ctx(owner),body);
  await close('2026-03');await run("UPDATE financial_source_types SET active=0 WHERE code='refund'");
  const r=await recordRefund(ctx(),{approval_id:approval.approval_id,idempotency_key:body.idempotency_key});
  expect(await sourceIssues(env.DB,'refund',r.refund_id)).toEqual(['missing']);await active('refund');
  const lock=await stmt("SELECT id FROM period_lock_actions WHERE period='2026-03' AND action='close'").first<{id:string}>();
  if(!lock)throw Error('missing original close evidence');
  const good='2026-04-15T12:00:00.000Z',bad='2026-04-15 12:00:00.000Z',day='2026-04-01',actor='user:u_admin',j=ulid(),cash=ulid(),returns=ulid(),proof=ulid();
  // Both values have length 24 and resolve to the same covered Cairo day.
  // Only the strftime round-trip distinguishes them; length alone is redundant.
  for(const at of [good,bad])expect(await stmt("SELECT length(?1) AS n,strftime('%Y-%m-%dT%H:%M:%fZ',?1) AS canonical,(SELECT date(?1,printf('%+d minutes',offset_minutes)) FROM ledger_cairo_utc_offsets_v1 WHERE ?1>=start_utc AND ?1<end_utc) AS cairo_day",at).first()).toEqual({n:24,canonical:good,cairo_day:'2026-04-15'});
  // Use the same timestamp in the journal and deferral so source identity and
  // calendar guards cannot mask the CHECK. No installed trigger is disabled.
  const post=(at:string)=>env.DB.batch([
    stmt("INSERT INTO journal_entries(id,source_type,source_id,posting_kind,posting_date,currency,status,created_at,created_by,updated_at) VALUES(?1,'refund',?2,'refund',?3,'USD','draft',?4,?5,?4)",j,r.refund_id,day,at,actor),
    stmt("INSERT INTO journal_lines(id,entry_id,currency,account_id,category_version_id,debit,credit,created_at,created_by) VALUES(?1,?2,'USD','la_cash',NULL,0,100,?3,?4)",cash,j,at,actor),
    stmt("INSERT INTO journal_lines(id,entry_id,currency,account_id,category_version_id,debit,credit,created_at,created_by) VALUES(?1,?2,'USD','la_returns','fv_returns_1',100,0,?3,?4)",returns,j,at,actor),
    stmt("UPDATE journal_entries SET status='posted',posted_at=?2,updated_at=?2 WHERE id=?1",j,at),
    stmt("INSERT INTO refund_posting_deferrals(id,refund_id,journal_id,original_date,posting_date,reason_code,period_lock_action_id,created_at,created_by) VALUES(?1,?2,?3,'2026-03-10',?4,'closed_period_late_refund',?5,?6,?7)",proof,r.refund_id,j,day,lock.id,at,actor)
  ]);
  const before=await snapshot();
  await expect(post(bad)).rejects.toThrow(/CHECK constraint failed/i);
  expect(await snapshot()).toEqual(before);
  // Positive control: identical batch, IDs, original refund, lock and amounts.
  await post(good);
  expect(await stmt('SELECT created_at,journal_id FROM refund_posting_deferrals WHERE id=?1',proof).first()).toEqual({created_at:good,journal_id:j});
  expect(await sourceIssues(env.DB,'refund',r.refund_id)).toEqual([]);expect(await issues()).toEqual([]);
},120000);
