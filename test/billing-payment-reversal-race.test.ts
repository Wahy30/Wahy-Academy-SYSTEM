// Gemini contradiction cases 3+4 (parent relay 7:13): concurrent reversal vs reversal, reversal vs month close, cross-user replay. Fictional data only.
import { beforeAll,expect,it } from 'vitest';
import { env,stmt,run,jan,mar,late,invoice,ctx,admin,owner,active,resetFamilies,competingBatch,issues } from './support/accounting-review-2';
import { createCard } from './support/families-harness';
import { record } from '../src/modules/billing/service';
import { reversePayment } from '../src/modules/billing/payment-reversals';
import { changePeriodLock } from '../src/modules/billing/ledger-periods';
import type { Principal } from '../src/contracts/api';
const admin2:Principal={kind:'user',userId:'u_admin2',role:'admin'};
const at=jan.toISOString();
const revInput=(payment_id:string,key=crypto.randomUUID())=>({payment_id,currency:'USD' as const,mode:'cash_correction' as const,reason_code:'correction',reversal_reason:'تصحيح قيد مسجل',idempotency_key:key});
let phone=0;
async function fixture(){
  const f=(await createCard('+12025550'+(100+phone++))).family.id;
  const {id}=await invoice(f);
  const p=await record(ctx(admin,env.DB,mar),{family_id:f,amount:400,currency:'USD',paid_at:late,idempotency_key:crypto.randomUUID(),allocations:[{invoice_id:id,amount:400}]});
  return p.payment_id;
}
const reversalCount=async(id:string)=>(await stmt('SELECT COUNT(*) AS c FROM payment_reversals WHERE payment_id=?1',id).first<{c:number}>())!.c;
const closeAt=(period:string,version:number,locked:boolean)=>changePeriodLock(ctx(owner,env.DB,mar),{period,action:'close',expected_version:version,expected_locked:locked});
const reopenAt=(period:string,version:number)=>changePeriodLock(ctx(owner,env.DB,mar),{period,action:'reopen',expected_version:version,expected_locked:true});
beforeAll(async()=>{await resetFamilies();
  await active('invoice','payment','payment_reversal');
  await run("INSERT INTO users(id,name,username,password_hash,role,active,created_at,updated_at) VALUES('u_admin2','Fake second admin','u_admin2','x','admin',1,?1,?1) ON CONFLICT(id) DO NOTHING",at);
});
it('concurrent reversals of one payment: exactly one lands; the loser gets a conflict, not a second row',async()=>{
  const payment_id=await fixture();
  let winnerId:string|undefined;
  const proxy=competingBatch(async()=>{winnerId=(await reversePayment(ctx(owner,env.DB,mar),revInput(payment_id))).payment_reversal_id;});
  await expect(reversePayment(ctx(admin2,proxy,mar),revInput(payment_id))).rejects.toMatchObject({code:'conflict'});
  expect(winnerId).toBeTruthy();
  expect(await reversalCount(payment_id)).toBe(1);
});
it('a reversal racing a month close is refused after the close and fully precedes it otherwise',async()=>{
  const payment_id=await fixture();
  const proxy=competingBatch(async()=>{await closeAt('2026-01',0,false);});
  await expect(reversePayment(ctx(owner,proxy,mar),revInput(payment_id))).rejects.toMatchObject({code:'conflict'});
  expect(await reversalCount(payment_id)).toBe(0); // close won; no half-written reversal
  await reopenAt('2026-01',1);
  // Reverse order: the reversal lands first, fully valid, then the close succeeds on a clean state.
  const r=await reversePayment(ctx(owner,env.DB,mar),revInput(payment_id));
  expect(r.payment_reversal_id).toBeTruthy();
  expect(await reversalCount(payment_id)).toBe(1);
  await closeAt('2026-01',2,false);
  expect(await issues()).toEqual([]);
  await reopenAt('2026-01',3);
});
it('reversal replay: same user + same key replays; a different user with the same key and a new key on the same payment both conflict',async()=>{
  const payment_id=await fixture();
  const input=revInput(payment_id);
  const r=await reversePayment(ctx(owner,env.DB,mar),input);
  expect(await reversePayment(ctx(owner,env.DB,mar),input)).toEqual(r);
  await expect(reversePayment(ctx(admin2,env.DB,mar),input)).rejects.toMatchObject({code:'conflict'});
  await expect(reversePayment(ctx(owner,env.DB,mar),revInput(payment_id))).rejects.toMatchObject({code:'conflict'});
  expect(await reversalCount(payment_id)).toBe(1);
});
