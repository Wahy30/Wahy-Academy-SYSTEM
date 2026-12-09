// QA-I18 (رِلي المنسق 3:51:27 م، خطة متقبولة 4:14:31 م، إعادة عمل إضافية بحكم دوت رِلي 4:49:33 م): إلغاء مرتجع مسجل — قيد عكسي مش مسح، للمالك فقط، ويكتمل بإيصال بيربط المالك والقيد والاسترجاع. بيانات وهمية فقط.
import { env } from 'cloudflare:test';
import { beforeAll,expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { record,type Ctx } from '../src/modules/billing/service';
import { reversePayment } from '../src/modules/billing/payment-reversals';
import { createCreditNote,confirmCreditNote,readFamilyCredit } from '../src/modules/billing/credit-notes';
import { applyCredit } from '../src/modules/billing/credit-applications';
import { createInvoiceDraft } from '../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft } from '../src/modules/billing/invoice-lifecycle';
import { createRefundApproval,recordRefund,cancelRefund,REFUND_ENABLE_KEY } from '../src/modules/billing/refunds';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { changePeriodLock } from '../src/modules/billing/ledger-periods';
import { monthlyRevenueRows } from '../src/modules/billing/queries';
import { SQL_UNDO } from '../src/modules/reports/marketing-revenue';
import { netCashByRootFamily } from '../src/modules/reports/payment-facts';
import { stageJournal } from '../src/modules/billing/ledger-posting';
import { openDay } from '../src/modules/billing/correction-common';
import type { Currency } from '../src/contracts/types';
import { readLedgerHealth } from '../src/modules/billing/ledger-reconciliation';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';

const at='2026-01-15T12:00:00.000Z',now=new Date(at);
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},owner2:Principal={kind:'user',userId:'u_owner2',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'};
function ctx(p:Principal=admin):Ctx{ return ctxAt(now,p); }
function ctxAt(d:Date,p:Principal=admin):Ctx{
  return {db:env.DB,now:d,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db:env.DB,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>d})};
}
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const run=(sql:string,...args:unknown[])=>stmt(sql,...args).run();
const key=()=>crypto.randomUUID();
let phone=210;
async function enable(source_type:string){
  const s=await stmt('SELECT active,updated_at FROM financial_source_types WHERE code=?1',source_type).first<{active:number;updated_at:string}>();if(!s)throw Error('missing source');
  if(!s.active)await setFinancialSourceActive(ctx(owner),{source_type,active:true,expected_updated_at:s.updated_at});
}
async function disable(source_type:string){
  const s=await stmt('SELECT active,updated_at FROM financial_source_types WHERE code=?1',source_type).first<{active:number;updated_at:string}>();if(!s)throw Error('missing source');
  if(s.active)await setFinancialSourceActive(ctx(owner),{source_type,active:false,expected_updated_at:s.updated_at});
}
beforeAll(resetFamilies,120000);
async function setup(){
  for(const s of ['invoice','payment','payment_reversal','refund','journal_reversal','credit_note','credit_application'])await enable(s);
  if(!(await stmt('SELECT 1 FROM settings WHERE key=?1 AND deleted_at IS NULL',REFUND_ENABLE_KEY).first()))await run('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)',ulid(),REFUND_ENABLE_KEY,'true',at);
}
// دفعة 1000 على فاتورتين ليجاسي (600/400) — الإدخال المباشر بيخلي المرتجع الكاش متاح (حارس 0038 بيقفل الكاش على الفواتير المؤكدة).
async function legacyPayment(){
  const f=(await createCard('+1212555'+String(++phone).padStart(4,'0'))).family.id,ids=[ulid(),ulid()];
  for(const [i,total] of [600,400].entries())await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',?3,0,?3,'open',?4,?4)",ids[i],f,total,at);
  // المالك هو اللي بيسجل الدفعة عشان الأدمن يقدر يعكسها (الحارس بيمنع المسجّل يعكس بنفسه).
  const payment=await record(ctx(admin),{family_id:f,amount:1000,currency:'USD',paid_at:at,idempotency_key:key(),allocations:ids.map((invoice_id,i)=>({invoice_id,amount:i===0?600:400}))});
  const allocations=(await stmt('SELECT id,amount FROM payment_allocations WHERE payment_id=?1 ORDER BY amount DESC',payment.payment_id).all<{id:string;amount:number}>()).results;
  return {f,paymentId:payment.payment_id,allocations};
}
async function cashRefund(paymentId:string,allocations:{id:string;amount:number}[],amount:number,allocationIndex=0){
  const k=key(),a=await createRefundApproval(ctx(owner),{payment_id:paymentId,amount,currency:'USD',reason_code:'service_cancelled',requester_user_id:'u_owner2',idempotency_key:k,allocations:[{allocation_id:allocations[allocationIndex]!.id,amount}]});
  return (await recordRefund(ctx(owner2),{approval_id:a.approval_id,idempotency_key:k})).refund_id;
}
// فاتورة مؤكدة 1000 متسددة بالكامل — المرتجع من لوت الرصيد مش محتاج فواتير ليجاسي، والعكس بيشترط فاتورة مُدارة (payment-reversals.ts:67).
async function managedPayment(){
  const f=(await createCard('+1213555'+String(++phone).padStart(4,'0'))).family.id,t=ulid(),child=ulid(),sub=ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake Cairo teacher','male',600,?2,?2)",t,at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Cairo child',?3,?3)",child,f,at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-01-01','Africa/Cairo',?5,?5)",sub,child,f,t,at);
  const discount={mode:'amount',value:0},d=await createInvoiceDraft(ctx(),{family_id:f,period_start:'2026-01-01',period_end:'2026-02-01',due_date:'2026-01-05',currency:'USD',discount,lines:[{subscription_id:sub,currency:'USD',amount:1000,discount}]});
  const invoice_id=(await confirmInvoiceDraft(ctx(),{draft_id:d.draft_id})).invoice_id;
  const payment=await record(ctx(admin),{family_id:f,amount:1000,currency:'USD',paid_at:at,idempotency_key:key(),allocations:[{invoice_id,amount:1000}]});
  const allocations=(await stmt('SELECT id,amount FROM payment_allocations WHERE payment_id=?1',payment.payment_id).all<{id:string;amount:number}>()).results;
  return {f,sub,paymentId:payment.payment_id,allocations};
}
const factsRow=(id:string)=>stmt('SELECT valid FROM ledger_legacy_refund_facts WHERE source_id=?1',id).first<{valid:number}>();
const issueRows=(id:string)=>stmt("SELECT * FROM ledger_legacy_refund_issues WHERE source_id=?1",id).all();
const reversalOf=(refundId:string)=>stmt("SELECT j.id FROM journal_entries j JOIN journal_entries o ON o.id=j.reversal_of WHERE j.source_type='journal_reversal' AND j.status='posted' AND o.source_type='refund' AND o.source_id=?1",refundId).first<{id:string}>();
const receiptOf=(refundId:string)=>stmt('SELECT journal_id,completed_by FROM refund_cancellation_receipts WHERE refund_id=?1',refundId).first<{journal_id:string;completed_by:string}>();

it('cash refund cancel: needs billing.returnToDraft (owner/admin), reversal journal posted, receipt links it, refund leaves the facts/issues views, cover sums freed, replay idempotent',async()=>{
  await setup();
  const {paymentId,allocations}=await legacyPayment();
  const refundId=await cashRefund(paymentId,allocations,300);
  expect((await factsRow(refundId))?.valid).toBe(1);
  // قرار ٩ ديسمبر ٢٠٢٦ (طلب الأب): إلغاء المرتجع على صلاحية `billing.returnToDraft` — المالك والإدارة،
  // مش المالك بس. اللي مش عنده الصلاحية (المبيعات) بيت refused قبل أي كتابة.
  const sales:Principal={kind:'user',userId:'u_sales',role:'sales'};
  await expect(cancelRefund(ctx(sales),{refund_id:refundId,reason:'اتسجل بالغلط'})).rejects.toMatchObject({code:'forbidden'});
  expect((await factsRow(refundId))?.valid).toBe(1);
  await expect(cancelRefund(ctx(owner),{refund_id:refundId,reason:'no'})).rejects.toMatchObject({code:'validation'});
  await expect(cancelRefund(ctx(owner),{refund_id:ulid(),reason:'اتسجل بالغلط'})).rejects.toMatchObject({code:'conflict'});
  await cancelRefund(ctx(owner),{refund_id:refundId,reason:'اتسجل بالغلط'});
  const rev=await reversalOf(refundId);expect(rev).not.toBeNull();
  // الإيصال بيربط القيد العكسي والمالك، والكاش من غير restore_id.
  expect(await receiptOf(refundId)).toMatchObject({journal_id:rev!.id,completed_by:'user:u_owner'});
  const c=await stmt('SELECT reason,cancelled_by FROM refund_cancellations WHERE refund_id=?1',refundId).first<{reason:string;cancelled_by:string}>();
  expect(c).toMatchObject({reason:'اتسجل بالغلط',cancelled_by:'user:u_owner'});
  expect(await factsRow(refundId)).toBeNull();
  expect((await issueRows(refundId)).results).toEqual([]);
  expect((await stmt('SELECT COUNT(*) n FROM ledger_legacy_refund_expected_lines WHERE source_id=?1',refundId).first<{n:number}>())!.n).toBe(0);
  // مجموع المرتجعات على الدفعة بقى صفر بعد الاستثناء.
  expect((await stmt('SELECT COALESCE(SUM(rr.amount),0) s FROM refunds rr WHERE rr.payment_id=?1 AND NOT EXISTS(SELECT 1 FROM refund_cancellation_receipts x WHERE x.refund_id=rr.id)',paymentId).first<{s:number}>())!.s).toBe(0);
  // إعادة الإلغاء replay آمن.
  await expect(cancelRefund(ctx(owner),{refund_id:refundId,reason:'اتسجل بالغلط'})).resolves.toEqual({refund_id:refundId,cancelled:true});
  expect((await stmt('SELECT COUNT(*) n FROM refund_cancellation_receipts WHERE refund_id=?1',refundId).first<{n:number}>())!.n).toBe(1);
},120000);

it('credit-lot refund cancel: lot balance restored through credit_lot_restores (credit_ledger untouched), journal reversed, refund stops blocking the close',async()=>{
  await setup();
  const {f,paymentId,allocations}=await managedPayment();
  await reversePayment(ctx(owner),{payment_id:paymentId,currency:'USD',mode:'to_credit',reason_code:'other',reversal_reason:'إلغاء الفاتورة: تجربة',idempotency_key:key()});
  const before=(await readFamilyCredit(ctx(owner),{family_id:f,currency:'USD'})).lots[0]!;
  const k=key(),a=await createRefundApproval(ctx(owner),{payment_id:paymentId,amount:400,currency:'USD',reason_code:'service_cancelled',requester_user_id:'u_owner2',idempotency_key:k,allocations:[{allocation_id:allocations[0]!.id,amount:400}],credit_lot_id:before.id});
  const refundId=(await recordRefund(ctx(owner2),{approval_id:a.approval_id,idempotency_key:k})).refund_id;
  expect((await factsRow(refundId))?.valid).toBe(1);
  const mid=(await readFamilyCredit(ctx(owner),{family_id:f,currency:'USD'})).lots.find(l=>l.id===before.id)!;
  expect(mid.balance).toBe(before.balance-400);
  await cancelRefund(ctx(owner),{refund_id:refundId,reason:'اتسجل بالغلط'});
  const after=(await readFamilyCredit(ctx(owner),{family_id:f,currency:'USD'})).lots.find(l=>l.id===before.id)!;
  expect(after.balance).toBe(before.balance);
  expect(await reversalOf(refundId)).not.toBeNull();
  expect(await factsRow(refundId)).toBeNull();
  expect((await issueRows(refundId)).results).toEqual([]);
  // الاسترجاع في الجدول المستقل ومربوط بالإيصال، وcredit_ledger ما اتلمسش بصف جديد.
  const restore=(await stmt('SELECT id,lot_id,amount FROM credit_lot_restores WHERE refund_id=?1',refundId).first<{id:string;lot_id:string;amount:number}>())!;
  expect(restore).toMatchObject({lot_id:before.id,amount:400});
    expect((await stmt("SELECT COUNT(*) n FROM credit_ledger WHERE source_type='refund_cancellation'",).first<{n:number}>())!.n).toBe(0);
},120000);

it('refund without a posted journal cannot be cancelled (cash and credit), and a bare intent row conflicts instead of passing as done',async()=>{
  await setup();
  // مصدر المرتجعات مقفول → recordRefund من غير قيد (مسار التأجيل الشرعي).
  await disable('refund');
  const {paymentId,allocations}=await legacyPayment();
  const k=key(),a=await createRefundApproval(ctx(owner),{payment_id:paymentId,amount:300,currency:'USD',reason_code:'service_cancelled',requester_user_id:'u_owner2',idempotency_key:k,allocations:[{allocation_id:allocations[0]!.id,amount:300}]});
  const refundId=(await recordRefund(ctx(owner2),{approval_id:a.approval_id,idempotency_key:k})).refund_id;
  expect(await reversalOf(refundId)).toBeNull();
  await enable('refund');
  await expect(cancelRefund(ctx(owner),{refund_id:refundId,reason:'اتسجل بالغلط'})).rejects.toMatchObject({code:'conflict',message:'refund journal unavailable'});
  // صف نية لوحده (إدخال خام) = حالة مكسورة: conflict مش نجاح.
  const refund2=await cashRefund(paymentId,allocations,100,1);
  await run("INSERT INTO refund_cancellations(refund_id,reason,cancelled_by,cancelled_at,created_at) VALUES(?1,'سبب كافي','user:u_owner',?2,?2)",refund2,at);
  await expect(cancelRefund(ctx(owner),{refund_id:refund2,reason:'اتسجل بالغلط'})).rejects.toMatchObject({code:'conflict',message:'refund cancellation incomplete'});
},120000);

it('database guards: owner-only append-only tables, receipt binds journal and restore, and existing credit references stay intact (foreign_key_check clean)',async()=>{
  await setup();
  const {paymentId,allocations}=await legacyPayment();
  const refundId=await cashRefund(paymentId,allocations,300);
  await cancelRefund(ctx(owner),{refund_id:refundId,reason:'اتسجل بالغلط'});
  // مالك فقط + append-only على الجداول التلاتة.
  await expect(run("INSERT INTO refund_cancellations(refund_id,reason,cancelled_by,cancelled_at,created_at) VALUES(?1,'سبب كافي','user:u_admin',?2,?2)",ulid(),at)).rejects.toThrow(/billing_refund_conflict/);
  await expect(run("INSERT INTO refund_cancellations(refund_id,reason,cancelled_by,cancelled_at,created_at) VALUES(?1,'سبب كافي','user:u_owner',?2,?2)",refundId,at)).rejects.toThrow(/billing_refund/);
  await expect(run("UPDATE refund_cancellations SET reason='تعديل' WHERE refund_id=?1",refundId)).rejects.toThrow(/billing_refund_append_only/);
  await expect(run("DELETE FROM refund_cancellation_receipts WHERE refund_id=?1",refundId)).rejects.toThrow(/billing_refund_append_only/);
  // إيصال بقيد مش عكسي للمرتجع يترفض.
  const refund2=await cashRefund(paymentId,allocations,100,1);
  await run("INSERT INTO refund_cancellations(refund_id,reason,cancelled_by,cancelled_at,created_at) VALUES(?1,'سبب كافي','user:u_owner',?2,?2)",refund2,at);
  await expect(run("INSERT INTO refund_cancellation_receipts(refund_id,journal_id,completed_by,completed_at,created_at,created_by) VALUES(?1,?2,'user:u_owner',?3,?3,'user:u_owner')",refund2,ulid(),at)).rejects.toThrow(/billing_refund_conflict/);
  // استرجاع بلا إيصال مكتمل يترفض، وبفاعل مختلف عن فاعل الإيصال يترفض.
  await expect(run("INSERT INTO credit_lot_restores(id,refund_id,lot_id,amount,currency,created_at,created_by) VALUES(?1,?2,?3,999,'USD',?4,'user:u_owner')",ulid(),refund2,ulid(),at)).rejects.toThrow(/billing_refund_conflict/);
  await expect(run("INSERT INTO credit_lot_restores(id,refund_id,lot_id,amount,currency,created_at,created_by) VALUES(?1,?2,?3,400,'USD',?4,'user:u_admin')",ulid(),refundId,ulid(),at)).rejects.toThrow(/billing_refund_conflict/);
  // الحالات المُشيرة التلاتة موجودة: تطبيق رصيد (credit_applications.origin_id) + موافقة ومرتجع بلوت — وسلامة المراجع سليمة بعد الإلغاء.
  const {f,sub,paymentId:pid2,allocations:al2}=await managedPayment();
  await reversePayment(ctx(owner),{payment_id:pid2,currency:'USD',mode:'to_credit',reason_code:'other',reversal_reason:'إلغاء الفاتورة: تجربة',idempotency_key:key()});
  const lot=(await readFamilyCredit(ctx(owner),{family_id:f,currency:'USD'})).lots[0]!;
  const discount={mode:'amount',value:0},d2=await createInvoiceDraft(ctx(),{family_id:f,period_start:'2026-02-01',period_end:'2026-03-01',due_date:'2026-02-05',currency:'USD',discount,lines:[{subscription_id:sub,currency:'USD',amount:500,discount}]});
  const inv2=(await confirmInvoiceDraft(ctx(),{draft_id:d2.draft_id})).invoice_id;
  await applyCredit(ctx(admin),{origin_id:lot.id,invoice_id:inv2,amount:100,currency:'USD',idempotency_key:key()});
  const k2=key(),a2=await createRefundApproval(ctx(owner),{payment_id:pid2,amount:400,currency:'USD',reason_code:'service_cancelled',requester_user_id:'u_owner2',idempotency_key:k2,allocations:[{allocation_id:al2[0]!.id,amount:400}],credit_lot_id:lot.id});
  const refund3=(await recordRefund(ctx(owner2),{approval_id:a2.approval_id,idempotency_key:k2})).refund_id;
  await cancelRefund(ctx(owner),{refund_id:refund3,reason:'اتسجل بالغلط'});
  expect((await readFamilyCredit(ctx(owner),{family_id:f,currency:'USD'})).lots.find(l=>l.id===lot.id)!.balance).toBe(1000-100);
  expect((await stmt('PRAGMA foreign_key_check').all()).results).toEqual([]);
},120000);
it('late cancellation keeps the original in its month and adds the correction in the cancellation month, stays consistent across main/marketing/reconciliation, and an incomplete cancellation blocks the month close',async()=>{
  await setup();
  const {paymentId,allocations}=await legacyPayment();
  const refundId=await cashRefund(paymentId,allocations,600);
  // الإلغاء في شهر لاحق (فبراير) — الأصل يفضل في يناير والتصحيح يظهر موجب في فبراير (قرار المنسق 5:08:31 م).
  await cancelRefund(ctxAt(new Date('2026-02-15T12:00:00.000Z'),owner),{refund_id:refundId,reason:'اتسجل بالغلط'});
  const jan=await monthlyRevenueRows(env.DB,'2026-01-01T00:00:00.000Z','2026-02-01T00:00:00.000Z');
  const feb=await monthlyRevenueRows(env.DB,'2026-02-01T00:00:00.000Z','2026-03-01T00:00:00.000Z');
  const janUsd=jan.find(r=>r.currency==='USD')!,febUsd=feb.find(r=>r.currency==='USD')!;
  expect(janUsd.refunded).toBeGreaterThanOrEqual(600);
  expect(febUsd.refunded).toBe(-600);
  expect(febUsd.net).toBe(600);
  // نفس المبلغ في تقرير التسويق: التصحيح موجب في شهر الإلغاء.
  const undo=(await env.DB.prepare(SQL_UNDO).bind('2026-02-01T00:00:00.000Z','2026-03-01T00:00:00.000Z').all<{level:string;currency:string;net:number}>()).results;
  expect(undo.find(r=>r.level==='month'&&r.currency==='USD')).toMatchObject({net:600});
  // مرتجع بديل بنفس المبلغ بعد الإلغاء: فحص صحة الدفتر مبيطلعش إنذار تجاوز غلط (المجموع 600+600 من غير الاستثناء كان هيبقى 1200>1000).
  await cashRefund(paymentId,allocations,600);
  const health=await readLedgerHealth(ctx(owner));
  expect(health.by_currency['USD']).toMatchObject({payments_with_excess_refunds:0,payments_with_currency_mismatched_refunds:0});
  // نية بلا إتمام (إدخال خام) = مشكلة مطابقة تمنع إقفال الشهر.
  const refund2=await cashRefund(paymentId,allocations,100,1);
  await run("INSERT INTO refund_cancellations(refund_id,reason,cancelled_by,cancelled_at,created_at) VALUES(?1,'سبب كافي','user:u_owner',?2,?2)",refund2,at);
  expect((await stmt('SELECT COUNT(*) n FROM refund_cancellation_issues').first<{n:number}>())!.n).toBeGreaterThan(0);
  await expect(changePeriodLock(ctx(owner),{period:'2026-01',action:'close',expected_version:0,expected_locked:false})).rejects.toMatchObject({code:'conflict',message:'ledger reconciliation required before close'});
},120000);

// دوت round70 (رِلي 5:31:15 م): بوابة الاكتمال — مفيش أي أثر مالي (تصحيح إيراد، تراجع تسويق، تحرير تغطية، احتساب العكس) إلا بعد الاكتمال (إيصال + استرجاع للرصيدي، إيصال للكاش). الحالات الناقصة مصنوعة يدويًا: نية خام + قيد عكسي منشور بالمسار نفسه + إيصال خام.
// عكس قيد المرتجع بنفس مسار cancelRefund: النية الأول (حارس 0038 بيشترطها بنفس الفاعل ونفس الطابع)، وبعدها stageJournal على سياق المالك.
async function craftReversal(refundId:string){
  const j=(await stmt("SELECT id,currency FROM journal_entries WHERE source_type='refund' AND source_id=?1 AND status='posted' AND reversal_of IS NULL",refundId).first<{id:string;currency:Currency}>())!;
  const originals=(await stmt('SELECT id,account_id,category_version_id,currency,debit,credit FROM journal_lines WHERE entry_id=?1 ORDER BY id',j.id).all<{id:string;account_id:string;category_version_id:string|null;currency:Currency;debit:number;credit:number}>()).results;
  const c=ctx(owner);
  const rev=await stageJournal(c,{source_type:'journal_reversal',source_id:j.id,posting_kind:'reverse',posting_date:await openDay(c),currency:j.currency,reversal_of:j.id,lines:originals.map(l=>({account_id:l.account_id,category_version_id:l.category_version_id,currency:l.currency,debit:l.credit,credit:l.debit,reverses_line_id:l.id}))});
  await c.tx.commit();
  return rev.journal_id;
}
it('receipt without restore: no revenue or marketing correction, no restore, no coverage release, replay conflicts as incomplete',async()=>{
  await setup();
  const {f,paymentId,allocations}=await managedPayment();
  await reversePayment(ctx(owner),{payment_id:paymentId,currency:'USD',mode:'to_credit',reason_code:'other',reversal_reason:'إلغاء الفاتورة: تجربة',idempotency_key:key()});
  const lot=(await readFamilyCredit(ctx(owner),{family_id:f,currency:'USD'})).lots[0]!;
  const k=key(),a=await createRefundApproval(ctx(owner),{payment_id:paymentId,amount:400,currency:'USD',reason_code:'service_cancelled',requester_user_id:'u_owner2',idempotency_key:k,allocations:[{allocation_id:allocations[0]!.id,amount:400}],credit_lot_id:lot.id});
  const refundId=(await recordRefund(ctx(owner2),{approval_id:a.approval_id,idempotency_key:k})).refund_id;
  const janArgs:['2026-01-01T00:00:00.000Z','2026-02-01T00:00:00.000Z']=['2026-01-01T00:00:00.000Z','2026-02-01T00:00:00.000Z'];
  const revBefore=(await monthlyRevenueRows(env.DB,...janArgs)).find(r=>r.currency==='USD')!;
  const undoBefore=(await env.DB.prepare(SQL_UNDO).bind(...janArgs).all<{level:string;currency:string;net:number}>()).results.find(r=>r.level==='month'&&r.currency==='USD');
  // حالة ناقصة: نية + عكس منشور + إيصال، من غير استرجاع.
  await run("INSERT INTO refund_cancellations(refund_id,reason,cancelled_by,cancelled_at,created_at) VALUES(?1,'سبب كافي','user:u_owner',?2,?2)",refundId,at);
  const journalId=await craftReversal(refundId);
  await run("INSERT INTO refund_cancellation_receipts(refund_id,journal_id,completed_by,completed_at,created_at,created_by) VALUES(?1,?2,'user:u_owner',?3,?3,'user:u_owner')",refundId,journalId,at);
  expect(await stmt('SELECT 1 FROM credit_lot_restores WHERE refund_id=?1',refundId).first()).toBeNull();
  // مفيش تصحيح في الإيراد الشهري ولا تراجع في التسويق: الأرقام زي ما كانت قبل الإيصال بالظبط.
  expect((await monthlyRevenueRows(env.DB,...janArgs)).find(r=>r.currency==='USD')).toEqual(revBefore);
  expect((await env.DB.prepare(SQL_UNDO).bind(...janArgs).all<{level:string;currency:string;net:number}>()).results.find(r=>r.level==='month'&&r.currency==='USD')).toEqual(undoBefore);
  // الرصيد ما اترجعش (الاسترجاع مش موجود) ومشكلة المطابقة ظاهرة.
  expect((await readFamilyCredit(ctx(owner),{family_id:f,currency:'USD'})).lots.find(l=>l.id===lot.id)!.balance).toBe(lot.balance-400);
  expect((await stmt("SELECT issue FROM refund_cancellation_issues WHERE source_id=?1",refundId).all<{issue:string}>()).results.map(r=>r.issue)).toEqual(['receipt_without_restore']);
  // التغطية ما اتحررتش: موافقة جديدة بـ700 على تخصيص اتخصم منه 400 (فاضل 600) مرفوضة.
  // تنبيه: الرفض ده مش بيفرّق البوابة الجديدة من القديمة — فحص رصيد اللوت بيرفض لوحده، والدفعة معكوسة فأي اعتماد كاشي بيترفض من حارس «الدفعة متعكسة» قبل فحص الغطاء (ترتيب BLOCKERS قبل ALLOCATION_COVER). الحالة دي (إيصال + مرتجع رصيدي بلا استرجاع) ممنوع توصل لفحص الإدخال أصلًا، فالتمييز الحقيقي على نص التريجر المثبت + تقييم الشرط على الحالة المصنوعة — عشان كده محدش يشيل شرط credit_lot_restores من 0135/ALLOCATION_COVER.
  await expect(createRefundApproval(ctx(owner),{payment_id:paymentId,amount:700,currency:'USD',reason_code:'service_cancelled',requester_user_id:'u_owner2',idempotency_key:key(),allocations:[{allocation_id:allocations[0]!.id,amount:700}],credit_lot_id:lot.id})).rejects.toMatchObject({code:'conflict'});
  const guard=(await stmt("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='billing_refund_approval_guard'").first<{sql:string}>())!.sql;
  expect(guard).toContain('credit_lot_restores');
  expect((await stmt("SELECT (NOT EXISTS(SELECT 1 FROM refund_cancellation_receipts rc WHERE rc.refund_id=?1) OR (SELECT r.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM credit_lot_restores rz WHERE rz.refund_id=r.id) FROM refunds r WHERE r.id=?1)) AS counts",refundId).first<{counts:number}>())!.counts).toBe(1);
  // إعادة النداء conflict مش نجاح — الاكتمال شرط الريبلي.
  await expect(cancelRefund(ctx(owner),{refund_id:refundId,reason:'اتسجل بالغلط'})).rejects.toMatchObject({code:'conflict',message:'refund cancellation incomplete'});
},120000);
it('reversal without receipt: reversal excluded from net cash, coverage held, reconciliation issue shown, replay conflicts as incomplete',async()=>{
  await setup();
  const {f,paymentId,allocations}=await legacyPayment();
  const refundId=await cashRefund(paymentId,allocations,300);
  const cutoff='2026-12-31T00:00:00.000Z';
  const netBefore=(await netCashByRootFamily(env.DB,cutoff)).find(r=>r.family_root_id===f&&r.currency==='USD');
  // نية + عكس منشور، بلا إيصال.
  await run("INSERT INTO refund_cancellations(refund_id,reason,cancelled_by,cancelled_at,created_at) VALUES(?1,'سبب كافي','user:u_owner',?2,?2)",refundId,at);
  const journalId=await craftReversal(refundId);
  expect(journalId).toBeTruthy();
  // العكس بلا إيصال ما يتحسبش في صافي النقد.
  const netAfter=(await netCashByRootFamily(env.DB,cutoff)).find(r=>r.family_root_id===f&&r.currency==='USD');
  expect(netAfter).toBeDefined();
  expect(netAfter).toEqual(netBefore);
  expect((await stmt("SELECT issue FROM refund_cancellation_issues WHERE source_id=?1",refundId).all<{issue:string}>()).results.map(r=>r.issue)).toEqual(['cancellation_without_receipt']);
  // التغطية محجوزة: موافقة 500 على تخصيص 600 اتخصم منه 300 مرفوضة.
  await expect(createRefundApproval(ctx(owner),{payment_id:paymentId,amount:500,currency:'USD',reason_code:'service_cancelled',requester_user_id:'u_owner2',idempotency_key:key(),allocations:[{allocation_id:allocations[0]!.id,amount:500}]})).rejects.toMatchObject({code:'conflict',message:'refund allocation already reserved'});
  await expect(cancelRefund(ctx(owner),{refund_id:refundId,reason:'اتسجل بالغلط'})).rejects.toMatchObject({code:'conflict',message:'refund cancellation incomplete'});
},120000);
it('an incomplete cancellation fences the month close at the database level, not only in the service path',async()=>{
  await setup();
  const {paymentId,allocations}=await legacyPayment();
  const refundId=await cashRefund(paymentId,allocations,100,1);
  await run("INSERT INTO refund_cancellations(refund_id,reason,cancelled_by,cancelled_at,created_at) VALUES(?1,'سبب كافي','user:u_owner',?2,?2)",refundId,at);
  // إدخال خام مباشر (متجاوز مسار الخدمة) يتمنع بقفل القاعدة نفسه.
  await expect(run("INSERT INTO period_lock_actions(id,period,version,action,created_at,created_by) VALUES(?1,'2026-02',1,'close',?2,'user:u_owner')",ulid(),at)).rejects.toThrow(/ledger_reconciliation_conflict/);
},120000);

it('0135 dynamic: a raw approval insert exceeding only the allocation cover is aborted by the installed trigger while an in-cover twin succeeds (receipt without restore still counts)',async()=>{
  await setup();
  // تركيبة بتوصل فعلًا لتريجر الغطاء من غير ما فحص رصيد اللوت يخنق الفرق: فاتورة 2000 عليها دفعتين 600+600 (تخصيصين)، وإشعار دائن بكامل قيمتها بيدّي لوت 1200 (المدفوع 1200). المرتجع 200 من اللوت على التخصيص الأول: رصيد اللوت 1000 بيسمح بأي مبلغ، فالرافض الوحيد الممكن هو غطاء التخصيص (400 بالبوابة الجديدة مقابل 600 بالقديمة).
  const f=(await createCard('+1214555'+String(++phone).padStart(4,'0'))).family.id,t=ulid(),child=ulid(),sub=ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake Cairo teacher','male',600,?2,?2)",t,at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Cairo child',?3,?3)",child,f,at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',2000,'USD','2026-01-01','Africa/Cairo',?5,?5)",sub,child,f,t,at);
  const discount={mode:'amount',value:0},d=await createInvoiceDraft(ctx(),{family_id:f,period_start:'2026-01-01',period_end:'2026-02-01',due_date:'2026-01-05',currency:'USD',discount,lines:[{subscription_id:sub,currency:'USD',amount:2000,discount}]});
  const invoiceId=(await confirmInvoiceDraft(ctx(),{draft_id:d.draft_id})).invoice_id;
  const payment=await record(ctx(admin),{family_id:f,amount:600,currency:'USD',paid_at:at,idempotency_key:key(),allocations:[{invoice_id:invoiceId,amount:600}]});
  await record(ctx(admin),{family_id:f,amount:600,currency:'USD',paid_at:at,idempotency_key:key(),allocations:[{invoice_id:invoiceId,amount:600}]});
  const a2=(await stmt('SELECT id FROM payment_allocations WHERE payment_id=?1',payment.payment_id).first<{id:string}>())!.id;
  const n1=await createCreditNote(ctx(),{invoice_id:invoiceId,amount:2000,currency:'USD',reason_code:'correction',idempotency_key:key()});
  await confirmCreditNote(ctx(owner),n1.credit_note_id);
  const lot=(await readFamilyCredit(ctx(owner),{family_id:f,currency:'USD'})).lots[0]!;
  expect(lot.balance).toBe(1200);
  // مرتجع 200 من اللوت على التخصيص الأول، ثم حالة ناقصة مصنوعة: إيصال بلا استرجاع.
  const k0=key(),a0=await createRefundApproval(ctx(owner),{payment_id:payment.payment_id,amount:200,currency:'USD',reason_code:'service_cancelled',requester_user_id:'u_owner2',idempotency_key:k0,allocations:[{allocation_id:a2,amount:200}],credit_lot_id:lot.id});
  const refundId=(await recordRefund(ctx(owner2),{approval_id:a0.approval_id,idempotency_key:k0})).refund_id;
  await run("INSERT INTO refund_cancellations(refund_id,reason,cancelled_by,cancelled_at,created_at) VALUES(?1,'سبب كافي','user:u_owner',?2,?2)",refundId,at);
  const journalId=await craftReversal(refundId);
  await run("INSERT INTO refund_cancellation_receipts(refund_id,journal_id,completed_by,completed_at,created_at,created_by) VALUES(?1,?2,'user:u_owner',?3,?3,'user:u_owner')",refundId,journalId,at);
  const rawApproval=(id:string,amount:number,hash:string)=>run("INSERT INTO refund_approvals(id,payment_id,amount,currency,reason_code,allocations_json,idempotency_key_hash,created_at,created_by,requester_actor,credit_lot_id) VALUES(?1,?2,?3,'USD','other',?4,?5,?6,'user:u_owner','user:u_admin',?7)",id,payment.payment_id,amount,JSON.stringify([{allocation_id:a2,amount}]),hash,at,lot.id);
  // المفرّق 450: غطاء التخصيص 400 بالبوابة الجديدة (المرتجع ناقص الإتمام لسه محسوب) → إجهاض فعلي من التريجر. بالشرط القديم (الإيصال لوحده يحرر) كان الغطاء هيبقى 600 ويعدّي.
  await expect(rawApproval(ulid(),450,'1'.padStart(64,'0'))).rejects.toThrow(/billing_refund/);
  // مرجع 400 = الغطاء بالظبط: ينجح — يثبت إن كل الحراس التانية بتعدّي الشكل ده وإن الرفض فوق من بوابة الغطاء وحدها.
  await rawApproval(ulid(),400,'2'.padStart(64,'0'));
  // مطابقة النص على التريجرين اللي اتعدلوا في a65bd04 مع بعض.
  for(const name of ['billing_refund_approval_guard','billing_refund_insert_guard']){
    const sql=(await stmt("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1",name).first<{sql:string}>())!.sql;
    expect(sql,name+' keeps the completion clause').toContain('credit_lot_restores');
  }
},120000);
