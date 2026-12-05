// عيب من إعادة اختبار QA على staging (رِلي المنسق 7:11 م): إلغاء مرتجع مكتمل بيخلّي قفل الشهر مستحيل — القيد العكسي بتاعه (journal_reversal على قيد refund) بيتعلّم unsupported_source في ledger_legacy_journal_issues لأن آخر تعريف للعرض (0104) بيعفو عكسيات الفاتورة/المصروف/المرتبات بس. 0138 بيعيد تعريف العرض. بيانات وهمية فقط.
import { seedUsdEgpRate } from './support/fx';
import { env } from 'cloudflare:test';
import { beforeAll,expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { record,type Ctx } from '../src/modules/billing/service';
import { reversePayment } from '../src/modules/billing/payment-reversals';
import { readFamilyCredit } from '../src/modules/billing/credit-notes';
import { createInvoiceDraft } from '../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft } from '../src/modules/billing/invoice-lifecycle';
import { createRefundApproval,recordRefund,cancelRefund,REFUND_ENABLE_KEY } from '../src/modules/billing/refunds';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { changePeriodLock } from '../src/modules/billing/ledger-periods';
import { reconcileLedger } from '../src/modules/billing/ledger-reconciliation';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';

const at='2026-01-15T12:00:00.000Z',now=new Date(at);
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'};
const ctx=(p:Principal=admin):Ctx=>({db:env.DB,now,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db:env.DB,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>now})});
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const run=(sql:string,...args:unknown[])=>stmt(sql,...args).run();
const key=()=>crypto.randomUUID();
let phone=310;
async function enable(source_type:string){
  const s=await stmt('SELECT active,updated_at FROM financial_source_types WHERE code=?1',source_type).first<{active:number;updated_at:string}>();if(!s)throw Error('missing source');
  if(!s.active)await setFinancialSourceActive(ctx(owner),{source_type,active:true,expected_updated_at:s.updated_at});
}
beforeAll(async()=>{await resetFamilies();await seedUsdEgpRate(env.DB);},120000);
async function setup(){
  for(const s of ['invoice','payment','payment_reversal','refund','journal_reversal','credit_note','credit_application'])await enable(s);
  if(!(await stmt('SELECT 1 FROM settings WHERE key=?1 AND deleted_at IS NULL',REFUND_ENABLE_KEY).first()))await run('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)',ulid(),REFUND_ENABLE_KEY,'true',at);
}
// قيد فاتورة ليجاسي مكتمل (نفس سطور ledger_legacy_invoice_expected_lines) — وإلا التسوية بتعلّمها missing قبل ما نوصل أصلًا لموضوع الاختبار.
async function legacyInvoiceJournal(invoiceId:string,total:number){
  const j=ulid();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO journal_entries(id,source_type,source_id,posting_kind,posting_date,currency,status,created_at,created_by,updated_at) VALUES(?1,'invoice',?2,'issue','2026-01-15','USD','draft',?3,'user:u_owner',?3)").bind(j,invoiceId,at),
    env.DB.prepare("INSERT INTO journal_lines(id,entry_id,currency,account_id,category_version_id,debit,credit,created_at,created_by) VALUES(?1,?2,'USD','la_receivable',NULL,?3,0,?4,'user:u_owner')").bind(ulid(),j,total,at),
    env.DB.prepare("INSERT INTO journal_lines(id,entry_id,currency,account_id,category_version_id,debit,credit,created_at,created_by) VALUES(?1,?2,'USD','la_tuition','fv_tuition_1',0,?3,?4,'user:u_owner')").bind(ulid(),j,total,at),
    env.DB.prepare("UPDATE journal_entries SET status='posted',posted_at=?2,updated_at=?2 WHERE id=?1").bind(j,at),
  ]);
}
async function legacyPayment(){
  const f=(await createCard('+1214555'+String(++phone).padStart(4,'0'))).family.id,ids=[ulid(),ulid()];
  for(const [i,total] of [600,400].entries()){await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',?3,0,?3,'open',?4,?4)",ids[i],f,total,at);await legacyInvoiceJournal(ids[i]!,total);}
  const payment=await record(ctx(owner),{family_id:f,amount:1000,currency:'USD',paid_at:at,idempotency_key:key(),allocations:ids.map((invoice_id,i)=>({invoice_id,amount:i===0?600:400}))});
  const allocations=(await stmt('SELECT id,amount FROM payment_allocations WHERE payment_id=?1 ORDER BY amount DESC',payment.payment_id).all<{id:string;amount:number}>()).results;
  return {f,paymentId:payment.payment_id,allocations};
}
async function cashRefund(paymentId:string,allocations:{id:string;amount:number}[],amount:number){
  const k=key(),a=await createRefundApproval(ctx(owner),{payment_id:paymentId,amount,currency:'USD',reason_code:'service_cancelled',requester_user_id:'u_admin',idempotency_key:k,allocations:[{allocation_id:allocations[0]!.id,amount}]});
  return (await recordRefund(ctx(admin),{approval_id:a.approval_id,idempotency_key:k})).refund_id;
}
async function managedPayment(){
  const f=(await createCard('+1215555'+String(++phone).padStart(4,'0'))).family.id,t=ulid(),child=ulid(),sub=ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake Cairo teacher','male',600,?2,?2)",t,at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Cairo child',?3,?3)",child,f,at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-01-01','Africa/Cairo',?5,?5)",sub,child,f,t,at);
  const discount={mode:'amount',value:0},d=await createInvoiceDraft(ctx(),{family_id:f,period_start:'2026-01-01',period_end:'2026-02-01',due_date:'2026-01-05',currency:'USD',discount,lines:[{subscription_id:sub,currency:'USD',amount:1000,discount}]});
  const invoice_id=(await confirmInvoiceDraft(ctx(),{draft_id:d.draft_id})).invoice_id;
  const payment=await record(ctx(owner),{family_id:f,amount:1000,currency:'USD',paid_at:at,idempotency_key:key(),allocations:[{invoice_id,amount:1000}]});
  const allocations=(await stmt('SELECT id,amount FROM payment_allocations WHERE payment_id=?1',payment.payment_id).all<{id:string;amount:number}>()).results;
  return {f,paymentId:payment.payment_id,allocations};
}
async function creditRefund(paymentId:string,allocations:{id:string;amount:number}[],lotId:string,amount:number){
  const k=key(),a=await createRefundApproval(ctx(owner),{payment_id:paymentId,amount,currency:'USD',reason_code:'service_cancelled',requester_user_id:'u_admin',idempotency_key:k,allocations:[{allocation_id:allocations[0]!.id,amount}],credit_lot_id:lotId});
  return (await recordRefund(ctx(admin),{approval_id:a.approval_id,idempotency_key:k})).refund_id;
}

it('completed refund cancellations (cash and credit) leave no unsupported_source journal issue and the month closes',async()=>{
  await setup();
  // المسار الكاش: دفعة ليجاسي → مرتجع كاش → إلغاء مكتمل
  const cash=await legacyPayment(),cashRefundId=await cashRefund(cash.paymentId,cash.allocations,300);
  await cancelRefund(ctx(owner),{refund_id:cashRefundId,reason:'اتسجل بالغلط'});
  // مسار الرصيد: فاتورة مُدارة → عكس لرصيد → مرتجع من اللوت → إلغاء مكتمل
  const cr=await managedPayment();
  await reversePayment(ctx(),{payment_id:cr.paymentId,currency:'USD',mode:'to_credit',reason_code:'other',reversal_reason:'إلغاء الفاتورة: تجربة',idempotency_key:key()});
  const lot=(await readFamilyCredit(ctx(owner),{family_id:cr.f,currency:'USD'})).lots[0]!;
  const creditRefundId=await creditRefund(cr.paymentId,cr.allocations,lot.id,400);
  await cancelRefund(ctx(owner),{refund_id:creditRefundId,reason:'اتسجل بالغلط'});
  // القيدان العكسيان موجودان فعلًا (الإلغاء تم) — ومفيش واحد فيهم يتعلّم unsupported_source
  const reversals=(await stmt("SELECT j.id FROM journal_entries j JOIN journal_entries o ON o.id=j.reversal_of WHERE j.source_type='journal_reversal' AND j.status='posted' AND o.source_type='refund'").all()).results;
  expect(reversals.length).toBe(2);
  expect((await stmt("SELECT source_type,source_id,issue FROM ledger_legacy_journal_issues WHERE issue='unsupported_source'").all()).results).toEqual([]);
  // التسوية قبل القفل (شرط changePeriodLock) — ومفيهاش أي issue
  expect((await reconcileLedger(ctx(owner),{limit:100,after:null})).issues).toEqual([]);
  // والشهر يتقفل، ومفيش أي issue يتيمة في العرض بعد القفل
  await expect(changePeriodLock(ctx(owner),{period:'2026-01',action:'close',expected_version:0,expected_locked:false})).resolves.toMatchObject({locked:true});
  expect((await stmt('SELECT source_type,source_id,issue FROM ledger_legacy_journal_issues').all()).results).toEqual([]);
},120000);
