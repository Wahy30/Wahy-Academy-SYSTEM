// Phase D1 fictional fixtures; unconfirmed, reviewed by ChatGPT only.
import { env } from 'cloudflare:test';
import { afterEach,beforeEach,describe,expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { list as listBilling,record,type Ctx } from '../src/modules/billing/service';
import { createInvoiceDraft,DISCOUNT_CAP_KEY,OWNER_DISCOUNT_CAP_KEY } from '../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft,voidConfirmedInvoice,returnInvoiceToDraft,readConfirmedInvoicePayments } from '../src/modules/billing/invoice-lifecycle';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { REFUND_CREDIT_BLOCK, REVERSAL_CREDIT_BLOCK } from '../src/modules/billing/credit-block';
import { reconcileLedger,backfillLedgerSource,postMissingJournal } from '../src/modules/billing/ledger-reconciliation';
import { issueInvoice } from '../src/modules/billing/invoice-issuance';
import { postJournal } from '../src/modules/billing/ledger-posting';
import { amount as correctionAmount,enabledSource,openDay } from '../src/modules/billing/correction-common';
import { changePeriodLock } from '../src/modules/billing/ledger-periods';
import { ulid } from '../src/shared/ulid';
import { createCreditNote,confirmCreditNote,cancelCreditNote,readFamilyCredit,readCreditNote,CREDIT_REASON_KEY } from '../src/modules/billing/credit-notes';
import { reversePayment,readPaymentReversal } from '../src/modules/billing/payment-reversals';
import { applyCredit,readCreditOrigin,readInvoiceCredit } from '../src/modules/billing/credit-applications';
import { cancelRefundApproval,createRefundApproval,recordRefund,REFUND_ENABLE_KEY } from '../src/modules/billing/refunds';
import { runDaily } from '../src/worker/cron';
import { module as billingModule } from '../src/modules/billing/module';
import { buildRuntime } from '../src/worker/registry';
import { createCard,resetFamilies } from './support/families-harness';
import { http,ok } from './support/finance-routes';
import { historicalDuplicateFixture } from './support/accounting-historical-journal-fixture';
import { REASON_TEXT } from '../src/shared/reason-text';
import { recomputeAll } from '../src/modules/billing/reconciliation-issues-store';

const at='2026-01-15T12:00:00.000Z',now=new Date(at);
const owner:Principal={kind:'user',userId:'u_owner',role:'owner'},admin:Principal={kind:'user',userId:'u_admin',role:'admin'},sales:Principal={kind:'user',userId:'u_sales',role:'sales'};
function ctx(p:Principal=owner,db=env.DB,clock=now):Ctx{return {db,now:clock,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>clock})};}
const run=(sql:string,...params:unknown[])=>env.DB.prepare(sql).bind(...params).run();
const rows=async(table:string)=>(await env.DB.prepare('SELECT * FROM '+table+' ORDER BY id').all()).results;
const snapshot=()=>Promise.all(['payment_reversals','payment_allocation_reversals','payment_reversal_receipts','credit_applications','refunds','refund_approvals','credit_notes','credit_note_history','credit_ledger','invoice_drafts','invoice_draft_lines','invoice_draft_history','invoices','invoice_lines','invoice_issuances','payments','payment_allocations','journal_entries','journal_lines','period_lock_actions','audit_log','events'].map(rows));
async function rejected(f:()=>Promise<unknown>,code='conflict'){const before=await snapshot();await expect(f()).rejects.toMatchObject({code});expect(await snapshot()).toEqual(before);}
const deleteOrder=['refund_approval_cancellations','refunds','refund_approvals','credit_applications','payment_reversal_receipts','payment_allocation_reversals','payment_reversals','credit_ledger','credit_note_history','credit_notes','journal_lines','journal_entries','period_lock_actions','period_locks','invoice_draft_history','invoice_draft_lines','invoice_drafts','invoice_issuances','payment_allocations','invoice_lines','payments','invoices'];
const guards=['billing_refund_cancel_no_update','billing_refund_cancel_no_delete','billing_refunds_no_delete','billing_refund_approvals_no_delete','billing_credit_applications_no_delete','billing_payment_reversal_receipts_no_delete','billing_payment_allocation_reversals_no_delete','billing_payment_reversals_no_delete','billing_credit_ledger_no_delete','billing_credit_note_history_no_delete','billing_credit_notes_no_delete','ledger_journal_lines_no_delete','ledger_journal_entries_no_delete','ledger_period_actions_no_delete','ledger_period_locks_no_delete','billing_draft_history_no_delete','billing_draft_lines_no_delete','billing_draft_no_delete','billing_issuance_no_delete'];
async function cleanup(){
  const db=env.DB,defs=await Promise.all(guards.map(n=>db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{sql:string}>()));
  if(defs.some(d=>!d?.sql))throw Error('missing test cleanup guard');
  await db.batch([...guards.map(n=>db.prepare('DROP TRIGGER '+n)),...deleteOrder.map(t=>db.prepare('DELETE FROM '+t)),...defs.map(d=>db.prepare(d!.sql)),db.prepare("UPDATE financial_source_types SET active=0,updated_at='2026-01-01T00:00:00.000Z' WHERE code IN ('invoice','payment','journal_reversal','credit_note','payment_reversal','credit_application','refund')"),db.prepare('DELETE FROM settings WHERE key IN (?1,?2,?3,?4)').bind(DISCOUNT_CAP_KEY,OWNER_DISCOUNT_CAP_KEY,CREDIT_REASON_KEY,REFUND_ENABLE_KEY)]);
}
beforeEach(async()=>{await cleanup();await resetFamilies();});afterEach(cleanup);
async function enable(type='invoice'){
  const s=await env.DB.prepare('SELECT updated_at FROM financial_source_types WHERE code=?1').bind(type).first<{updated_at:string}>();
  await setFinancialSourceActive(ctx(),{source_type:type,active:true,expected_updated_at:s!.updated_at});
}
async function cap(value:unknown,key=DISCOUNT_CAP_KEY){
  await run('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)',ulid(),key,JSON.stringify(value),at);
}
async function fixture(currency:'USD'|'EGP'='USD',phone='+12125550180'){
  const f=(await createCard(phone)).family.id,t=ulid(),child=ulid(),sub=ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake Teacher','male',600,?2,?2)",t,at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)",child,f,at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,?5,'2026-01-01','Africa/Cairo',?6,?6)",sub,child,f,t,currency,at);
  return {f,body:{family_id:f,period_start:'2026-01-01',period_end:'2026-02-01',due_date:'2026-01-05',currency,discount:{mode:'bps',value:500},lines:[{subscription_id:sub,currency,amount:1001,discount:{mode:'amount',value:100}}]}};
}
const draft=async(body:unknown)=>(await createInvoiceDraft(ctx(admin),body)).draft_id;
const confirm=(id:string,p:Principal=admin,db=env.DB)=>confirmInvoiceDraft(ctx(p,db),{draft_id:id});
const correction=(id:string)=>({draft_id:id,reason_code:'correction'});
const issues=async()=>{await recomputeAll(env.DB);return (await reconcileLedger(ctx(),{limit:100,after:null})).issues;};
const close=()=>changePeriodLock(ctx(),{period:'2026-01',action:'close',expected_version:0,expected_locked:false});
async function pay(f:string,i:string,amount:number,currency='USD',duplicate_ack=false){
  return record(ctx(admin),{family_id:f,amount,currency,paid_at:at,idempotency_key:crypto.randomUUID(),allocations:[{invoice_id:i,amount}],...(duplicate_ack?{duplicate_ack:true}:{})});
}
const noteInput=(id:string,amount:number,currency='USD')=>({invoice_id:id,amount,currency,reason_code:'correction',idempotency_key:crypto.randomUUID()});
const note=async(id:string,a:number)=>(await createCreditNote(ctx(admin),noteInput(id,a))).credit_note_id;
const balance=(family_id:string,currency='USD')=>readFamilyCredit(ctx(),{family_id,currency});
async function postedPayment(f:string,id:string,a:number,duplicate_ack=false){
  const p=await pay(f,id,a,'USD',duplicate_ack);await backfillLedgerSource(ctx(),{source_type:'payment',source_id:p.payment_id});return p;
}
async function confirmed(currency:'USD'|'EGP'='USD',paymentActive=true){
  const f=await fixture(currency),d=await draft(f.body);await enable();await enable('credit_note');if(paymentActive)await enable('payment');const i=await confirm(d);return {...f,d,i:i.invoice_id};
}
const reversalInput=(payment_id:string,mode='to_credit')=>({payment_id,currency:'USD',mode,reason_code:'correction',reversal_reason:'تصحيح قيد مسجل',idempotency_key:crypto.randomUUID()});
const applicationInput=(origin_id:string,invoice_id:string,amount:number)=>({origin_id,invoice_id,amount,currency:'USD',idempotency_key:crypto.randomUUID()});
async function secondInvoice(f:Awaited<ReturnType<typeof confirmed>>){
  const d=await draft({...f.body,period_start:'2026-02-01',period_end:'2026-03-01',due_date:'2026-02-05'});
  return {d,i:(await confirm(d)).invoice_id};
}
async function surplus(){
  const f=await confirmed(),p=await postedPayment(f.f,f.i,856),id=await note(f.i,300);
  await confirmCreditNote(ctx(),id);const l=(await balance(f.f)).lots[0]!;
  return {...f,p,noteId:id,lot:l.id};
}

// دفعة أرصدة الأسر (قرار أحمد 4 Dec 2026): ٤ تستات HTTP على POST /api/billing/credit-applications.
describe('أرصدة الأسر — تطبيق رصيد على فاتورة عبر HTTP', () => {
  it('تطبيق ناجح: بيرجّع رقم التطبيق والقيد ويقلّل المتبقي على الفاتورة', async () => {
    const f = await surplus(), target = await secondInvoice(f); await enable('credit_application');
    const body = applicationInput(f.lot, target.i, 200);
    const r = await http('POST', '/billing/credit-applications', { role: 'owner', body });
    expect(r.status).toBe(200);
    const out = await ok<{ credit_application_id: string; journal_id: string }>(r);
    expect(out.credit_application_id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(out.journal_id).toBeTruthy();
    expect(await balance(f.f)).toMatchObject({ balance: 100 });
    expect(await readInvoiceCredit(ctx(), target.i)).toMatchObject({ outstanding: 656, applications: [{ id: out.credit_application_id, origin_id: f.lot, amount: 200 }] });
  });

  it('أكبر من رصيد اللوت ← 409 بسبب insufficient_balance', async () => {
    const f = await surplus(), target = await secondInvoice(f); await enable('credit_application');
    const r = await http('POST', '/billing/credit-applications', { role: 'owner', body: applicationInput(f.lot, target.i, 301) });
    expect(r.status).toBe(409);
    const err = await r.json<{ error: { code: string; reason?: string } }>();
    expect(err.error.reason).toBe('insufficient_balance');
    expect(await balance(f.f)).toMatchObject({ balance: 300 });
  });

  it('فاتورة مدفوعة ← 409 بسبب invalid_state ومفيش أي تطبيق بيتسجل', async () => {
    const f = await surplus(), target = await secondInvoice(f); await enable('credit_application');
    await postedPayment(f.f, target.i, 856);
    expect((await rows('invoices')).find((i) => i.id === target.i)).toMatchObject({ status: 'paid' });
    const before = await snapshot();
    const r = await http('POST', '/billing/credit-applications', { role: 'owner', body: applicationInput(f.lot, target.i, 100) });
    expect(r.status).toBe(409);
    expect((await r.json<{ error: { reason?: string } }>()).error.reason).toBe('invalid_state');
    expect(await snapshot()).toEqual(before);
  });

  // T-1 (QA 4 Dec 2026): المبلغ صفر أو سالب بيسمّي خانة amount، ومش بيوصل لمرحلة خصم الرصيد.
  it('مبلغ صفر أو سالب ← 400 بسبب field_invalid_format على خانة amount', async () => {
    const f = await surplus(), target = await secondInvoice(f); await enable('credit_application');
    const before = await snapshot();
    for (const amount of [0, -100]) {
      const r = await http('POST', '/billing/credit-applications', { role: 'owner', body: { ...applicationInput(f.lot, target.i, 100), amount } });
      expect(r.status).toBe(400);
      const err = await r.json<{ error: { code: string; reason?: string; field?: string; message: string } }>();
      expect(err.error).toMatchObject({ reason: 'field_invalid_format', field: 'amount', message: REASON_TEXT.field_invalid_format });
    }
    expect(await snapshot()).toEqual(before);
    expect(await balance(f.f)).toMatchObject({ balance: 300 });
  });

  // T-3 (QA 4 Dec 2026): اختلاف العملة سبب منفصل عن «السجل مش في حالة» — بيسمّي خانة currency.
  it('عملة مختلفة عن الفاتورة ← 400 بسبب currency_mismatch على خانة currency', async () => {
    const f = await surplus(), target = await secondInvoice(f); await enable('credit_application');
    const before = await snapshot();
    const r = await http('POST', '/billing/credit-applications', { role: 'owner', body: { ...applicationInput(f.lot, target.i, 100), currency: 'EGP' } });
    expect(r.status).toBe(400);
    const err = await r.json<{ error: { reason?: string; field?: string; message: string } }>();
    expect(err.error).toMatchObject({ reason: 'currency_mismatch', field: 'currency', message: REASON_TEXT.currency_mismatch });
    expect(await snapshot()).toEqual(before);
  });

  it('نفس مفتاح التكرار: نفس الطلب بيرجع نفس النتيجة، وطلب مختلف بيه ← 409 duplicate_record', async () => {
    const f = await surplus(), target = await secondInvoice(f); await enable('credit_application');
    const body = applicationInput(f.lot, target.i, 200);
    const first = await ok(await http('POST', '/billing/credit-applications', { role: 'owner', body }));
    const stable = await rows('credit_applications');
    const again = await http('POST', '/billing/credit-applications', { role: 'owner', body });
    expect(again.status).toBe(200);
    expect(await ok(again)).toEqual(first);
    expect(await rows('credit_applications')).toEqual(stable);
    const r = await http('POST', '/billing/credit-applications', { role: 'owner', body: { ...body, amount: 100 } });
    expect(r.status).toBe(409);
    expect((await r.json<{ error: { reason?: string } }>()).error.reason).toBe('duplicate_record');
    expect(await rows('credit_applications')).toEqual(stable);
  });
});

// عيب 00239 (7 ديسمبر 2026): «إشعار دائن» و«رصيد مطبّق» حاجتين مختلفتين، وكانوا في عمود واحد
// اسمه «المخصوم بإشعار» — فإشعار ٥٠ كان بيتقال عليه إنه إشعار ١٥٠. القايمة والكشف بيرجّعوا الرقمين منفصلين.
it('عيب 00239: الإشعار الدائن والرصيد المطبّق رقمين منفصلين في القايمة وفي كشف الأسرة', async () => {
  const f = await surplus(), target = await secondInvoice(f);
  await enable('credit_application'); await enable('credit_note');
  const noteId = await note(target.i, 50);
  await confirmCreditNote(ctx(owner), noteId);
  await ok(await http('POST', '/billing/credit-applications', { role: 'owner', body: applicationInput(f.lot, target.i, 100) }));
  const readCtx: Ctx = { db: env.DB, now, tx: undefined as never, auth: { principal: { kind: 'user', userId: 'u_admin', role: 'admin' }, permission: 'billing.read', scope: 'all' } as never };
  const listed = (await listBilling(readCtx, 'invoices', { family_id: [f.f] })).rows as Record<string, unknown>[];
  const row = listed.find(r => r.id === target.i)!;
  expect(row).toMatchObject({ credit_note_amount: 50, credit_applied_amount: 100, paid_amount: 0, credited_amount: 150 });
  expect(row.remaining).toBe((row.total as number) - 150);
  const res = await http('GET', '/billing/families/' + f.f + '/statement', { role: 'owner' });
  expect(res.status).toBe(200);
  const inv = (await res.json<{ invoices: Record<string, unknown>[] }>()).invoices.find(i => i.id === target.i)!;
  expect(inv).toMatchObject({ credit_note_amount: 50, credit_applied_amount: 100, cash: 0, credit: 150, allocated: 150 });
});
