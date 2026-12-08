// أعمار الديون (بند م20): تقرير قراءة بحت — الشرائح والحدود والفلترة على تاريخ الترحيل. بيانات وهمية.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { record, type Ctx } from '../src/modules/billing/service';
import { createInvoiceDraft, DISCOUNT_CAP_KEY, OWNER_DISCOUNT_CAP_KEY } from '../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft } from '../src/modules/billing/invoice-lifecycle';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { readAgingReport } from '../src/modules/billing/aging';
import { assertGate, GATES } from '../src/modules/billing/finance-auth';
import { ulid } from '../src/shared/ulid';
import { createCard, resetFamilies } from './support/families-harness';

const at = '2026-01-15T12:00:00.000Z', now = new Date(at), as_of = '2026-03-01';
const owner: Principal = { kind: 'user', userId: 'u_owner', role: 'owner' };
const admin: Principal = { kind: 'user', userId: 'u_admin', role: 'admin' };
const teacher: Principal = { kind: 'user', userId: 'u_teacher', role: 'teacher' };
const accountant: Principal = { kind: 'user', userId: 'u_acc', role: 'accountant' };
const ctx = (p: Principal = owner): Ctx => ({ db: env.DB, now, auth: authorize(p, 'billing.recordPayment')!, tx: new TxImpl({ db: env.DB, module: def, actor: p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`, now: () => now }) });
const run = (sql: string, ...params: unknown[]) => env.DB.prepare(sql).bind(...params).run();
const deleteOrder = ['payment_reversal_receipts', 'payment_allocation_reversals', 'payment_reversals', 'credit_ledger', 'journal_lines', 'journal_entries', 'period_lock_actions', 'period_locks', 'invoice_draft_history', 'invoice_draft_lines', 'invoice_drafts', 'invoice_issuances', 'payment_allocations', 'invoice_lines', 'payments', 'invoices'];
const guards = ['billing_payment_reversal_receipts_no_delete', 'billing_payment_allocation_reversals_no_delete', 'billing_payment_reversals_no_delete', 'billing_credit_ledger_no_delete', 'ledger_journal_lines_no_delete', 'ledger_journal_entries_no_delete', 'ledger_period_actions_no_delete', 'ledger_period_locks_no_delete', 'billing_draft_history_no_delete', 'billing_draft_lines_no_delete', 'billing_draft_no_delete', 'billing_issuance_no_delete'];
async function cleanup() {
  const db = env.DB, defs = await Promise.all(guards.map(n => db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{ sql: string }>()));
  if (defs.some(d => !d?.sql)) throw Error('missing test cleanup guard');
  await db.batch([...guards.map(n => db.prepare('DROP TRIGGER ' + n)), ...deleteOrder.map(t => db.prepare('DELETE FROM ' + t)), ...defs.map(d => db.prepare(d!.sql)), db.prepare("UPDATE financial_source_types SET active=0,updated_at='2026-01-01T00:00:00.000Z' WHERE code IN ('invoice','payment','journal_reversal')"), db.prepare('DELETE FROM settings WHERE key IN (?1,?2)').bind(DISCOUNT_CAP_KEY, OWNER_DISCOUNT_CAP_KEY)]);
}
beforeEach(async () => { await cleanup(); await resetFamilies(); await enable(); });
afterEach(cleanup);
async function enable() {
  const s = await env.DB.prepare('SELECT updated_at FROM financial_source_types WHERE code=?1').bind('invoice').first<{ updated_at: string }>();
  await setFinancialSourceActive(ctx(), { source_type: 'invoice', active: true, expected_updated_at: s!.updated_at });
}
/** أسرة جديدة + اشتراك، وبيرجع جسم مسودة بمبلغ صافي 856 (1001 − 145) زي باقي فيكسشرز الفوترة. */
async function family(phone = '+12125550180') {
  const f = (await createCard(phone)).family.id, t = ulid(), child = ulid(), sub = ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake Teacher','male',600,?2,?2)", t, at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)", child, f, at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-01-01','Africa/Cairo',?5,?5)", sub, child, f, t, at);
  return { f, body: { family_id: f, period_start: '2026-01-01', period_end: '2026-02-01', invoice_date: '2026-01-01', due_date: '2026-01-05', currency: 'USD', discount: { mode: 'bps', value: 500 }, lines: [{ subscription_id: sub, currency: 'USD', amount: 1001, discount: { mode: 'amount', value: 100 } }] } };
}
/** فاتورة صادرة فعلًا (مسودة + تأكيد) بتاريخ استحقاق محدد. */
async function invoice(due: string, phone?: string) {
  const { f, body } = await family(phone);
  // قرار 5 ديسمبر: الاستحقاق بين تاريخ الفاتورة وسنة بعده، وتاريخ الإصدار مش في المستقبل.
  // فتاريخ الإصدار = الاستحقاق −5 أيام، وبحد أقصى «النهاردة» بتاع الفيكستشر.
  const today = at.slice(0, 10), inv = new Date(due + 'T00:00:00Z'); inv.setUTCDate(inv.getUTCDate() - 5);
  const iso = inv.toISOString().slice(0, 10), invoiceDate = iso > today ? today : iso;
  const d = await createInvoiceDraft(ctx(admin), { ...body, due_date: due, invoice_date: invoiceDate });
  const r = await confirmInvoiceDraft(ctx(admin), { draft_id: d.draft_id });
  return { family_id: f, invoice_id: r.invoice_id };
}
const report = (p: Principal = owner, extra: Record<string, unknown> = {}) => readAgingReport(ctx(p), { currency: 'USD', as_of, ...extra });
const bucketOf = (r: Awaited<ReturnType<typeof report>>, family_id: string) => r.rows.find(x => x.family_id === family_id)?.amounts;

describe('التقرير بيتقفل على تاريخ الترحيل مش على النهاردة', () => {
  // عيب QA 7 ديسمبر 2026: فاتورة INV/2026/00237 اترحّلت 7 ديسمبر وظهرت في تقرير 1 نوفمبر والإجمالي ثابت.
  it('فاتورة اترحّلت بعد تاريخ التقرير مبتظهرش قبل تاريخ ترحيلها، وبتظهر يوم الترحيل', async () => {
    const a = await invoice('2026-01-15', '+12125550195'); // إصدار/ترحيل 2026-01-10
    const before = await report(owner, { as_of: '2026-01-09' });
    expect(before.invoice_count).toBe(0);
    expect(before.totals.total).toBe(0);
    expect(before.rows).toEqual([]);
    const on = await report(owner, { as_of: '2026-01-10' });
    expect(on.invoice_count).toBe(1);
    expect(bucketOf(on, a.family_id)?.not_due).toBe(856);
  });
});

describe('aging buckets', () => {
  it('puts a 45-day-overdue invoice in 31–60 and nothing in the other buckets', async () => {
    const a = await invoice('2026-01-15', '+12125550181');
    const r = await report();
    expect(r.rows).toHaveLength(1);
    expect(bucketOf(r, a.family_id)).toEqual({ not_due: 0, '0_30': 0, '31_60': 856, '61_90': 0, over_90: 0 });
    expect(r.totals).toEqual({ not_due: 0, '0_30': 0, '31_60': 856, '61_90': 0, over_90: 0, total: 856 });
    expect(r.invoice_count).toBe(1);
    expect(r.as_of).toBe(as_of);
  });
  it('lands every boundary day in the right bucket (30/31, 60/61, 90/91)', async () => {
    const due = async (d: string, phone: string) => (await invoice(d, phone)).family_id;
    const d30 = await due('2026-01-30', '+12125550182'); // 30
    const d31 = await due('2026-01-29', '+12125550183'); // 31
    const d60 = await due('2025-12-31', '+12125550184'); // 60
    const d61 = await due('2025-12-30', '+12125550185'); // 61
    const d90 = await due('2025-12-01', '+12125550186'); // 90
    const d91 = await due('2025-11-30', '+12125550187'); // 91
    const r = await report();
    expect(bucketOf(r, d30)?.['0_30']).toBe(856);
    expect(bucketOf(r, d31)?.['31_60']).toBe(856);
    expect(bucketOf(r, d60)?.['31_60']).toBe(856);
    expect(bucketOf(r, d61)?.['61_90']).toBe(856);
    expect(bucketOf(r, d90)?.['61_90']).toBe(856);
    expect(bucketOf(r, d91)?.over_90).toBe(856);
    expect(r.totals).toEqual({ not_due: 0, '0_30': 856, '31_60': 1712, '61_90': 1712, over_90: 856, total: 5136 });
  });
  // قرار الأغلبية 3/3 (6 ديسمبر 2026): الفاتورة اللي ميعادها لسه مجاش شريحة مستقلة «غير مستحقة»،
  // وبيتخصم منها الرصيد المطبّق فعلًا بس (دفعة 400 هنا) — الباقي 456.
  it('puts an invoice that is not due yet in its own «غير مستحقة» bucket and keeps its remaining balance only', async () => {
    const { body } = await family('+12125550188');
    const d = await createInvoiceDraft(ctx(admin), { ...body, due_date: '2026-04-01' });
    const issued = await confirmInvoiceDraft(ctx(admin), { draft_id: d.draft_id });
    await record(ctx(admin), { family_id: body.family_id, amount: 400, currency: 'USD', paid_at: at, idempotency_key: crypto.randomUUID(), allocations: [{ invoice_id: issued.invoice_id, amount: 400 }] });
    const r = await report();
    expect(r.rows).toHaveLength(1);
    expect(bucketOf(r, body.family_id)).toEqual({ not_due: 456, '0_30': 0, '31_60': 0, '61_90': 0, over_90: 0 });
    expect(r.totals.total).toBe(456);
    expect(r.totals.not_due).toBe(456);
    expect(r.totals['0_30']).toBe(0);
  });
  it('keeps the not-due boundary exact: due today is 0–30, due tomorrow is not due', async () => {
    const today = await invoice(as_of, '+12125550190'); // نفس يوم التقرير = صفر يوم تأخير
    const tomorrow = await invoice('2026-03-02', '+12125550191');
    const r = await report();
    expect(bucketOf(r, today.family_id)?.['0_30']).toBe(856);
    expect(bucketOf(r, today.family_id)?.not_due).toBe(0);
    expect(bucketOf(r, tomorrow.family_id)?.not_due).toBe(856);
    expect(bucketOf(r, tomorrow.family_id)?.['0_30']).toBe(0);
    expect(r.totals.not_due).toBe(856);
    expect(r.totals['0_30']).toBe(856);
  });
  it('leaves a fully paid invoice out of the report', async () => {
    const { body } = await family('+12125550189');
    const d = await createInvoiceDraft(ctx(admin), { ...body, due_date: '2026-01-15' });
    const issued = await confirmInvoiceDraft(ctx(admin), { draft_id: d.draft_id });
    await record(ctx(admin), { family_id: body.family_id, amount: 856, currency: 'USD', paid_at: at, idempotency_key: crypto.randomUUID(), allocations: [{ invoice_id: issued.invoice_id, amount: 856 }] });
    const r = await report();
    expect(r.rows).toEqual([]);
    expect(r.totals.total).toBe(0);
    expect(r.invoice_count).toBe(0);
  });
  it('filters on the posting date like the ledger screens', async () => {
    const a = await invoice('2026-01-15', '+12125550190'); // posting_date = 2026-01-15
    expect((await report(owner, { period_end: '2026-01-31' })).rows.map(x => x.family_id)).toEqual([a.family_id]);
    expect((await report(owner, { period_start: '2026-02-01' })).rows).toEqual([]);
    expect((await report(owner, { period_start: '2026-01-01', period_end: '2026-01-31' })).rows).toHaveLength(1);
    await expect(report(owner, { period_start: '2026-02-01', period_end: '2026-01-01' })).rejects.toMatchObject({ code: 'validation' });
  });
  it('is read-only and refuses a role without the finance read grant', async () => {
    await invoice('2026-01-15', '+12125550191');
    const before = (await env.DB.prepare('SELECT COUNT(*) AS n FROM invoices').first<{ n: number }>())!.n;
    await report();
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM invoices').first<{ n: number }>())!.n).toBe(before);
    await expect(readAgingReport(ctx(owner), { currency: 'EUR', as_of })).rejects.toMatchObject({ code: 'validation' });
    // البوابة IR: المالك والمحاسب بيقروا، والمدرّس ممنوع (قرار الأغلبية 5 ديسمبر).
    expect(() => assertGate(GATES.IR, authorize(owner, 'billing.read')!)).not.toThrow();
    expect(() => assertGate(GATES.IR, authorize(accountant, 'billing.read')!)).not.toThrow();
    expect(() => assertGate(GATES.IR, authorize(teacher, 'billing.read')!)).toThrow();
  });
});

it('returns exact totals at 500 distinct indebted families and rejects 501 instead of truncating', async () => {
  const first = await invoice('2026-01-15');
  const journal = await env.DB.prepare("SELECT id FROM journal_entries WHERE source_type='invoice' AND source_id=?1 AND posting_kind='issue' AND status='posted'").bind(first.invoice_id).first<{id:string}>();
  expect(journal).not.toBeNull();
  const lines = (await env.DB.prepare('SELECT id FROM journal_lines WHERE entry_id=?1').bind(journal!.id).all<{id:string}>()).results;
  expect(lines.length).toBeGreaterThanOrEqual(2);
  // Minimal read-report fixtures, with real families, invoices and balanced posted journals; no production guards dropped.
  async function addFamilies(count: number, offset: number) {
    let batch: D1PreparedStatement[] = [];
    for (let n=0; n<count; n++) {
      const f=ulid(), inv=ulid(), j=ulid(), seq=offset+n;
      batch.push(
        env.DB.prepare("INSERT INTO families(id,parent_name,source_key,next_step,next_step_at,assignee_id,created_at,updated_at) SELECT ?1,'Fake Family '||?2,source_key,next_step,next_step_at,assignee_id,created_at,updated_at FROM families WHERE id=?3").bind(f,seq,first.family_id),
        env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,created_by,updated_at,reference,invoice_date) SELECT ?1,?2,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,created_by,updated_at,?3,invoice_date FROM invoices WHERE id=?4").bind(inv,f,'INV-'+String(seq+1).padStart(8,'0'),first.invoice_id),
        env.DB.prepare("INSERT INTO journal_entries(id,source_type,source_id,posting_kind,posting_date,currency,status,created_at,created_by,updated_at) SELECT ?1,source_type,?2,posting_kind,posting_date,currency,'draft',created_at,created_by,created_at FROM journal_entries WHERE id=?3").bind(j,inv,journal!.id),
        ...lines.map(l=>env.DB.prepare("INSERT INTO journal_lines(id,entry_id,currency,account_id,category_version_id,debit,credit,created_at,created_by) SELECT ?1,?2,currency,account_id,category_version_id,debit,credit,created_at,created_by FROM journal_lines WHERE id=?3").bind(ulid(),j,l.id)),
        env.DB.prepare("UPDATE journal_entries SET status='posted',posted_at=?2,updated_at=?2 WHERE id=?1").bind(j,at),
      );
      if(batch.length>=60){await env.DB.batch(batch);batch=[];}
    }
    if(batch.length) await env.DB.batch(batch);
  }
  await addFamilies(499,1);
  const full=await report();
  expect(full.rows).toHaveLength(500); expect(full.invoice_count).toBe(500); expect(full.totals['31_60']).toBe(500*856); expect(full.totals.total).toBe(500*856); expect(full.truncated).toBe(false);
  await addFamilies(1,500);
  const count=await env.DB.prepare("SELECT COUNT(DISTINCT family_id) AS n FROM invoices WHERE status='open' AND currency='USD'").first<{n:number}>();
  expect(count!.n).toBe(501);
  await expect(report()).rejects.toMatchObject({code:'conflict',message:'التقرير فيه أكتر من 500 أسرة، فالإجمالي غير متاح. ضيّق فترة الترحيل واعرض التقرير تاني.'});
},120_000);
