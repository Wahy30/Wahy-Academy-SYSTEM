// دوت round62 بند 1 (رِلي المنسق 4:34:10 م): حجز المرتجع على مستوى تخصيص الفاتورة — الموافقات المعلقة بتتحسب من الغطاء، والإلغاء بيفرّجه. بيانات وهمية فقط.
import { seedUsdEgpRate } from './support/fx';
import { env } from 'cloudflare:test';
import { beforeAll,expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { record,type Ctx } from '../src/modules/billing/service';
import { createRefundApproval,recordRefund,cancelRefund,REFUND_ENABLE_KEY } from '../src/modules/billing/refunds';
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
let phone=310;
beforeAll(async()=>{await resetFamilies();await seedUsdEgpRate(env.DB);},120000);
async function enable(source_type:string){
  const s=await stmt('SELECT active,updated_at FROM financial_source_types WHERE code=?1',source_type).first<{active:number;updated_at:string}>();if(!s)throw Error('missing source');
  if(!s.active)await setFinancialSourceActive(ctx(owner),{source_type,active:true,expected_updated_at:s.updated_at});
}
async function setup(){
  for(const s of ['invoice','payment','refund','journal_reversal'])await enable(s);
  if(!(await stmt('SELECT 1 FROM settings WHERE key=?1 AND deleted_at IS NULL',REFUND_ENABLE_KEY).first()))await run('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)',ulid(),REFUND_ENABLE_KEY,'true',at);
}
// دفعة 1000 موزعة 600/400 على فاتورتين ليجاسي؛ المالك بيسجل عشان يسيب الأدمن ينفذ.
async function legacyPayment(){
  const f=(await createCard('+1214555'+String(++phone).padStart(4,'0'))).family.id,ids=[ulid(),ulid()];
  for(const [i,total] of [600,400].entries())await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',?3,0,?3,'open',?4,?4)",ids[i],f,total,at);
  const payment=await record(ctx(owner),{family_id:f,amount:1000,currency:'USD',paid_at:at,idempotency_key:key(),allocations:ids.map((invoice_id,i)=>({invoice_id,amount:i===0?600:400}))});
  const allocations=(await stmt('SELECT id,amount FROM payment_allocations WHERE payment_id=?1 ORDER BY amount DESC',payment.payment_id).all<{id:string;amount:number}>()).results;
  return {paymentId:payment.payment_id,allocations};
}
async function approve(paymentId:string,allocationId:string,amount:number){
  const k=key(),a=await createRefundApproval(ctx(owner),{payment_id:paymentId,amount,currency:'USD',reason_code:'service_cancelled',requester_user_id:'u_admin',idempotency_key:k,allocations:[{allocation_id:allocationId,amount}]});
  return {...a,key:k};
}

it('pending approvals reserve their invoice allocation: second 500 on a 600 allocation is rejected at service and trigger, other allocation stays free',async()=>{
  await setup();
  const {paymentId,allocations}=await legacyPayment();
  await approve(paymentId,allocations[0]!.id,500);
  await expect(approve(paymentId,allocations[0]!.id,500)).rejects.toMatchObject({code:'conflict',message:'refund allocation already reserved'});
  // الحارس نفسه بيقفل الإدخال المباشر (من غير الخدمة).
  await expect(run("INSERT INTO refund_approvals(id,payment_id,amount,currency,reason_code,allocations_json,idempotency_key_hash,created_at,created_by,requester_actor) VALUES(?1,?2,500,'USD','service_cancelled',?3,?4,?5,'user:u_owner','user:u_admin')",
    ulid(),paymentId,JSON.stringify([{allocation_id:allocations[0]!.id,amount:500}]),key(),at)).rejects.toThrow(/billing_refund_conflict/);
  // التخصيص التاني (400) لسه فاضي: موافقة 400 تعدي عادي.
  await approve(paymentId,allocations[1]!.id,400);
},120000);

it('executing under another pending approval works, and cancelling the refund frees the allocation cover',async()=>{
  await setup();
  const {paymentId,allocations}=await legacyPayment();
  const a1=await approve(paymentId,allocations[0]!.id,500);
  await approve(paymentId,allocations[1]!.id,400);
  // تنفيذ a1: حجزه هو ما يتحسبش ضده (استثناء الموافقة المُنفذة)، والمعلق على التخصيص التاني ما يأثرش.
  const refundId=(await recordRefund(ctx(admin),{approval_id:a1.approval_id,idempotency_key:a1.key})).refund_id;
  // بعد التنفيذ: 500 مسجل على تخصيص 600 → موافقة 200 مرفوضة، 100 مقبولة.
  await expect(approve(paymentId,allocations[0]!.id,200)).rejects.toMatchObject({code:'conflict',message:'refund allocation already reserved'});
  await approve(paymentId,allocations[0]!.id,100);
  // إلغاء المرتجع بيفرّج الغطاء: 500 تاني يعدي بعد الإلغاء.
  await cancelRefund(ctx(owner),{refund_id:refundId,reason:'اتسجل بالغلط'});
  await approve(paymentId,allocations[0]!.id,500);
},120000);
