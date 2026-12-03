// QA-I18 (رِلي المنسق 3:51:27 م، خطة متقبولة 4:14:31 م): إلغاء مرتجع مسجل — قيد عكسي مش مسح، للمالك فقط، والعروض بتستثني الملغي. بيانات وهمية فقط.
import { env } from 'cloudflare:test';
import { beforeAll,expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { record,type Ctx } from '../src/modules/billing/service';
import { reversePayment } from '../src/modules/billing/payment-reversals';
import { readFamilyCredit } from '../src/modules/billing/credit-notes';
import { createRefundApproval,recordRefund,cancelRefund,REFUND_ENABLE_KEY } from '../src/modules/billing/refunds';
import { createInvoiceDraft } from '../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft } from '../src/modules/billing/invoice-lifecycle';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';

const at='2026-01-15T12:00:00.000Z',now=new Date(at);
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'};
function ctx(p:Principal=admin):Ctx{
  return {db:env.DB,now,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db:env.DB,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>now})};
}
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const run=(sql:string,...args:unknown[])=>stmt(sql,...args).run();
const key=()=>crypto.randomUUID();
let phone=210;
async function enable(source_type:string){
  const s=await stmt('SELECT active,updated_at FROM financial_source_types WHERE code=?1',source_type).first<{active:number;updated_at:string}>();if(!s)throw Error('missing source');
  if(!s.active)await setFinancialSourceActive(ctx(owner),{source_type,active:true,expected_updated_at:s.updated_at});
}
beforeAll(resetFamilies,120000);
async function setup(){
  for(const s of ['invoice','payment','payment_reversal','refund','journal_reversal'])await enable(s);
  if(!(await stmt('SELECT 1 FROM settings WHERE key=?1 AND deleted_at IS NULL',REFUND_ENABLE_KEY).first()))await run('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)',ulid(),REFUND_ENABLE_KEY,'true',at);
}
// دفعة 1000 على فاتورتين ليجاسي (600/400) — الإدخال المباشر بيخلي المرتجع الكاش متاح (حارس 0038 بيقفل الكاش على الفواتير المؤكدة).
async function legacyPayment(){
  const f=(await createCard('+1212555'+String(++phone).padStart(4,'0'))).family.id,ids=[ulid(),ulid()];
  for(const [i,total] of [600,400].entries())await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',?3,0,?3,'open',?4,?4)",ids[i],f,total,at);
  // المالك هو اللي بيسجل الدفعة عشان الأدمن يقدر يعكسها (الحارس بيمنع المسجّل يعكس بنفسه).
  const payment=await record(ctx(owner),{family_id:f,amount:1000,currency:'USD',paid_at:at,idempotency_key:key(),allocations:ids.map((invoice_id,i)=>({invoice_id,amount:i===0?600:400}))});
  const allocations=(await stmt('SELECT id,amount FROM payment_allocations WHERE payment_id=?1 ORDER BY amount DESC',payment.payment_id).all<{id:string;amount:number}>()).results;
  return {f,paymentId:payment.payment_id,allocations};
}
async function cashRefund(paymentId:string,allocations:{id:string;amount:number}[],amount:number){
  const k=key(),a=await createRefundApproval(ctx(owner),{payment_id:paymentId,amount,currency:'USD',reason_code:'service_cancelled',requester_user_id:'u_admin',idempotency_key:k,allocations:[{allocation_id:allocations[0]!.id,amount}]});
  return (await recordRefund(ctx(admin),{approval_id:a.approval_id,idempotency_key:k})).refund_id;
}
const factsRow=(id:string)=>stmt('SELECT valid FROM ledger_legacy_refund_facts WHERE source_id=?1',id).first<{valid:number}>();
const issueRows=(id:string)=>stmt("SELECT * FROM ledger_legacy_refund_issues WHERE source_id=?1",id).all();
const reversalOf=(refundId:string)=>stmt("SELECT j.id FROM journal_entries j JOIN journal_entries o ON o.id=j.reversal_of WHERE j.source_type='journal_reversal' AND j.status='posted' AND o.source_type='refund' AND o.source_id=?1",refundId).first<{id:string}>();

it('cash refund cancel: owner only, reversal journal posted, refund leaves the facts/issues views, cover sums freed, replay idempotent',async()=>{
  await setup();
  const {paymentId,allocations}=await legacyPayment();
  const refundId=await cashRefund(paymentId,allocations,300);
  expect((await factsRow(refundId))?.valid).toBe(1);
  await expect(cancelRefund(ctx(admin),{refund_id:refundId,reason:'اتسجل بالغلط'})).rejects.toMatchObject({code:'forbidden'});
  await expect(cancelRefund(ctx(owner),{refund_id:refundId,reason:'no'})).rejects.toMatchObject({code:'validation'});
  await expect(cancelRefund(ctx(owner),{refund_id:ulid(),reason:'اتسجل بالغلط'})).rejects.toMatchObject({code:'conflict'});
  const r=await cancelRefund(ctx(owner),{refund_id:refundId,reason:'اتسجل بالغلط'});
  expect(r).toEqual({refund_id:refundId,cancelled:true});
  expect(await cancelRefund(ctx(owner),{refund_id:refundId,reason:'اتسجل بالغلط'})).toEqual(r);
  expect((await stmt('SELECT COUNT(*) n FROM refund_cancellations WHERE refund_id=?1',refundId).first<{n:number}>())!.n).toBe(1);
  const rev=await reversalOf(refundId);expect(rev).not.toBeNull();
  const c=await stmt('SELECT reason,journal_id,cancelled_by FROM refund_cancellations WHERE refund_id=?1',refundId).first<{reason:string;journal_id:string;cancelled_by:string}>();
  expect(c).toMatchObject({reason:'اتسجل بالغلط',journal_id:rev!.id,cancelled_by:'user:u_owner'});
  expect(await factsRow(refundId)).toBeNull();
  expect((await issueRows(refundId)).results).toEqual([]);
  expect((await stmt('SELECT COUNT(*) n FROM ledger_legacy_refund_expected_lines WHERE source_id=?1',refundId).first<{n:number}>())!.n).toBe(0);
  // مجموع المرتجعات على الدفعة بقى صفر بعد الاستثناء.
  expect((await stmt('SELECT COALESCE(SUM(rr.amount),0) s FROM refunds rr WHERE rr.payment_id=?1 AND NOT EXISTS(SELECT 1 FROM refund_cancellations x WHERE x.refund_id=rr.id)',paymentId).first<{s:number}>())!.s).toBe(0);
},120000);

// فاتورة مؤكدة 1000 متسددة بالكامل — المرتجع من لوت الرصيد مش محتاج فواتير ليجاسي (ده شرط المرتجع الكاش على الفاتورة نفسها)، والعكس بيشترط فاتورة مُدارة (payment-reversals.ts:67).
async function managedPayment(){
  const f=(await createCard('+1213555'+String(++phone).padStart(4,'0'))).family.id,t=ulid(),child=ulid(),sub=ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake Cairo teacher','male',600,?2,?2)",t,at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Cairo child',?3,?3)",child,f,at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-01-01','Africa/Cairo',?5,?5)",sub,child,f,t,at);
  const discount={mode:'amount',value:0},d=await createInvoiceDraft(ctx(),{family_id:f,period_start:'2026-01-01',period_end:'2026-02-01',due_date:'2026-01-05',currency:'USD',discount,lines:[{subscription_id:sub,currency:'USD',amount:1000,discount}]});
  const invoice_id=(await confirmInvoiceDraft(ctx(),{draft_id:d.draft_id})).invoice_id;
  const payment=await record(ctx(owner),{family_id:f,amount:1000,currency:'USD',paid_at:at,idempotency_key:key(),allocations:[{invoice_id,amount:1000}]});
  const allocations=(await stmt('SELECT id,amount FROM payment_allocations WHERE payment_id=?1',payment.payment_id).all<{id:string;amount:number}>()).results;
  return {f,paymentId:payment.payment_id,allocations};
}
it('credit-lot refund cancel: lot balance restored and journal reversed; refund stops blocking the close',async()=>{
  await setup();
  const {f,paymentId,allocations}=await managedPayment();
  await reversePayment(ctx(),{payment_id:paymentId,currency:'USD',mode:'to_credit',reason_code:'other',reversal_reason:'إلغاء الفاتورة: تجربة',idempotency_key:key()});
  const before=(await readFamilyCredit(ctx(owner),{family_id:f,currency:'USD'})).lots[0]!;
  const k=key(),a=await createRefundApproval(ctx(owner),{payment_id:paymentId,amount:400,currency:'USD',reason_code:'service_cancelled',requester_user_id:'u_admin',idempotency_key:k,allocations:[{allocation_id:allocations[0]!.id,amount:400}],credit_lot_id:before.id});
  const refundId=(await recordRefund(ctx(admin),{approval_id:a.approval_id,idempotency_key:k})).refund_id;
  expect((await factsRow(refundId))?.valid).toBe(1);
  const mid=(await readFamilyCredit(ctx(owner),{family_id:f,currency:'USD'})).lots.find(l=>l.id===before.id)!;
  expect(mid.balance).toBe(before.balance-400);
  await cancelRefund(ctx(owner),{refund_id:refundId,reason:'اتسجل بالغلط'});
  const after=(await readFamilyCredit(ctx(owner),{family_id:f,currency:'USD'})).lots.find(l=>l.id===before.id)!;
  expect(after.balance).toBe(before.balance);
  expect(await reversalOf(refundId)).not.toBeNull();
  expect(await factsRow(refundId)).toBeNull();
  expect((await issueRows(refundId)).results).toEqual([]);
  expect((await stmt("SELECT COUNT(*) n FROM credit_ledger WHERE source_type='refund_cancellation' AND source_id=?1 AND origin_id=?2 AND amount=400",refundId,before.id).first<{n:number}>())!.n).toBe(1);
  expect((await stmt("SELECT COUNT(*) n FROM ledger_credit_ledger_issues WHERE source_id IN (SELECT id FROM credit_ledger WHERE source_type='refund_cancellation' AND source_id=?1)",refundId).first<{n:number}>())!.n).toBe(0);
},120000);

it('database guards: cancellation is owner-only and append-only, journal must be the refund reversal',async()=>{
  await setup();
  const {paymentId,allocations}=await legacyPayment();
  const refundId=await cashRefund(paymentId,allocations,300);
  await cancelRefund(ctx(owner),{refund_id:refundId,reason:'اتسجل بالغلط'});
  await expect(run("INSERT INTO refund_cancellations(refund_id,reason,journal_id,cancelled_by,cancelled_at) VALUES(?1,'سبب كافي',NULL,'user:u_admin',?2)",ulid(),at)).rejects.toThrow(/billing_refund_conflict/);
  await expect(run("INSERT INTO refund_cancellations(refund_id,reason,journal_id,cancelled_by,cancelled_at) VALUES(?1,'سبب كافي',NULL,'user:u_owner',?2)",refundId,at)).rejects.toThrow(/billing_refund/);
  await expect(run("UPDATE refund_cancellations SET reason='تعديل' WHERE refund_id=?1",refundId)).rejects.toThrow(/billing_refund_append_only/);
  await expect(run("DELETE FROM refund_cancellations WHERE refund_id=?1",refundId)).rejects.toThrow(/billing_refund_append_only/);
  const j=(await stmt("SELECT id FROM journal_entries WHERE source_type='payment' AND status='posted' LIMIT 1").first<{id:string}>())!;
  const orphan=await legacyPayment();
  const r2=await cashRefund(orphan.paymentId,orphan.allocations,300);
  await expect(run("INSERT INTO refund_cancellations(refund_id,reason,journal_id,cancelled_by,cancelled_at) VALUES(?1,'سبب كافي للإلغاء',?2,'user:u_owner',?3)",r2,j.id,at)).rejects.toThrow(/billing_refund_conflict/);
},120000);
