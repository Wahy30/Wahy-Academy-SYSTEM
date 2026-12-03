// Return-to-draft endpoint (queue item 1) + 0136 audit reason column/backfill. Fictional fixtures only.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { DISCOUNT_CAP_KEY, OWNER_DISCOUNT_CAP_KEY } from '../src/modules/billing/invoice-drafts';
import { createCard, resetFamilies } from './support/families-harness';
import { http, ok, expectError, run, snapshotOf, setSource, wipe, LEDGER_GUARDS, uuid } from './support/finance-routes';

const tables = ['invoice_drafts', 'invoice_draft_lines', 'invoice_draft_history', 'invoice_draft_requests', 'invoices', 'invoice_lines', 'invoice_issuances'];
const snapshot = snapshotOf(tables);
const at = new Date().toISOString();
async function cleanup() {
  await wipe([...LEDGER_GUARDS, 'billing_draft_requests_no_delete', 'billing_draft_history_no_delete', 'billing_draft_lines_no_delete', 'billing_draft_no_delete', 'billing_issuance_no_delete'],
    ['journal_lines', 'journal_entries', 'period_lock_actions', 'period_locks', 'invoice_draft_requests', 'invoice_draft_history', 'invoice_draft_lines', 'invoice_drafts', 'invoice_issuances', 'payment_allocations', 'invoice_lines', 'payments', 'invoices'],
    [env.DB.prepare('DELETE FROM settings WHERE key IN (?1,?2)').bind(DISCOUNT_CAP_KEY, OWNER_DISCOUNT_CAP_KEY)]);
  await setSource('invoice', false); await setSource('journal_reversal', false);
}
beforeEach(async () => { await cleanup(); await resetFamilies(); await setSource('invoice', true); await setSource('journal_reversal', true); });
afterEach(cleanup);

let seq = 0;
async function confirmedInvoice() {
  const f = (await createCard('+1212555018' + String(seq++ % 10))).family.id, t = ulid(), child = ulid(), sub = ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake Teacher','male',600,?2,?2)", t, at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)", child, f, at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-01-01','Africa/Cairo',?5,?5)", sub, child, f, t, at);
  const draft = (await ok<{ draft_id: string }>(http('POST', '/billing/invoice-drafts', { role: 'admin', body: { family_id: f, period_start: '2026-01-01', period_end: '2026-02-01', due_date: '2026-01-05', currency: 'USD', discount: { mode: 'bps', value: 500 }, lines: [{ subscription_id: sub, currency: 'USD', amount: 1000, discount: { mode: 'amount', value: 100 } }], idempotency_key: uuid() } }))).draft_id;
  const r = await ok<{ invoice_id: string }>(http('POST', '/billing/invoice-drafts/' + draft + '/confirm', { role: 'owner', body: {} }));
  return { f, sub, draft, invoice_id: r.invoice_id };
}
const REASON = 'الفاتورة اتعملت بغلط في بند الاشتراك ولازم تتعدل';
const ret = (invoiceId: string, role: 'owner' | 'admin', body: unknown) => http('POST', '/billing/invoices/' + invoiceId + '/return-to-draft', { role, body });
const auditRows = async (invoiceId: string) => (await env.DB.prepare("SELECT action,reason,after_json FROM audit_log WHERE entity='invoices' AND entity_id=?1").bind(invoiceId).all<{ action: string; reason: string | null; after_json: string }>()).results;

describe('POST /billing/invoices/:id/return-to-draft', () => {
  it('owner returns a confirmed invoice: replacement draft, return_to_draft audit with readable reason, no void row', async () => {
    const { invoice_id } = await confirmedInvoice();
    const r = await ok<{ invoice_id: string; draft_id: string; replay: boolean }>(ret(invoice_id, 'owner', { reason: REASON }));
    expect(r).toMatchObject({ invoice_id, replay: false }); expect(r.draft_id).toBeTruthy();
    expect((await env.DB.prepare('SELECT status FROM invoices WHERE id=?1').bind(invoice_id).first<{ status: string }>())!.status).toBe('void');
    const audits = await auditRows(invoice_id);
    expect(audits.some(a => a.action === 'void')).toBe(false);
    const row = audits.find(a => a.action === 'return_to_draft')!;
    expect(row.reason).toBe(REASON);
    expect(JSON.parse(row.after_json)).toMatchObject({ status: 'void', reason_code: 'other', reason_text: REASON });
  });
  it('admin (financial permission) can return, sales is refused by the gate, and a missing or short reason is refused in Arabic', async () => {
    const { invoice_id } = await confirmedInvoice();
    await expectError(snapshot, () => http('POST', '/billing/invoices/' + invoice_id + '/return-to-draft', { role: 'sales', body: { reason: REASON } }), 403, 'forbidden');
    const r = await ok<{ draft_id: string; replay: boolean }>(ret(invoice_id, 'admin', { reason: REASON }));
    expect(r.replay).toBe(false);
    const second = await confirmedInvoice();
    await expectError(snapshot, () => ret(second.invoice_id, 'owner', {}), 400, 'validation');
    await expectError(snapshot, () => ret(second.invoice_id, 'owner', { reason: 'آه' }), 400, 'validation');
  });
  it('a never-issued draft id gets the Arabic "still a draft" message with its repair step', async () => {
    const f = (await createCard('+1212555018' + String(seq++ % 10))).family.id, t = ulid(), child = ulid(), sub = ulid();
    await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake Teacher','male',600,?2,?2)", t, at);
    await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)", child, f, at);
    await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-01-01','Africa/Cairo',?5,?5)", sub, child, f, t, at);
    const draft = (await ok<{ draft_id: string }>(http('POST', '/billing/invoice-drafts', { role: 'admin', body: { family_id: f, period_start: '2026-01-01', period_end: '2026-02-01', due_date: '2026-01-05', currency: 'USD', discount: { mode: 'bps', value: 500 }, lines: [{ subscription_id: sub, currency: 'USD', amount: 1000, discount: { mode: 'amount', value: 100 } }], idempotency_key: uuid() } }))).draft_id;
    const res = await ret(draft, 'owner', { reason: REASON });
    expect(res.status).toBe(409);
    const msg = ((await res.json()) as { error: { message: string } }).error.message;
    expect(msg).toContain('لسه مسودة'); expect(msg).toContain('شاشة الإصدار');
  });
  it('an anonymized family gets the Arabic anonymized message instead of the generic unavailable one', async () => {
    const { f, invoice_id } = await confirmedInvoice();
    // mimic the real anonymization: personal fields cleared, otherwise the 0010 guard aborts later cleanup updates on the row
    await run("UPDATE families SET anonymized_at=?2,parent_name=NULL,email=NULL,state_city=NULL,notes=NULL,next_step='[REDACTED]',priority_suggested_reason=NULL,portal_auth_version=portal_auth_version+1,updated_at=?2 WHERE id=?1", f, at);
    const res = await ret(invoice_id, 'owner', { reason: REASON });
    expect(res.status).toBe(409);
    const msg = ((await res.json()) as { error: { message: string } }).error.message;
    expect(msg).toContain('مجهّلة'); expect(msg).not.toContain('unavailable');
  });
  it('second call replays the same replacement draft', async () => {
    const { invoice_id } = await confirmedInvoice();
    const first = await ok<{ draft_id: string; replay: boolean }>(ret(invoice_id, 'owner', { reason: REASON }));
    const second = await ok<{ draft_id: string; replay: boolean }>(ret(invoice_id, 'owner', { reason: REASON }));
    expect(second).toMatchObject({ draft_id: first.draft_id, replay: true });
    expect((await auditRows(invoice_id)).filter(a => a.action === 'return_to_draft')).toHaveLength(1);
  });
  it('a re-issued replacement shows the original invoice reference (root chain at read time)', async () => {
    const { invoice_id } = await confirmedInvoice();
    const r = await ok<{ draft_id: string }>(ret(invoice_id, 'owner', { reason: REASON }));
    const reissued = await ok<{ invoice_id: string }>(http('POST', '/billing/invoice-drafts/' + r.draft_id + '/confirm', { role: 'owner', body: {} }));
    expect(reissued.invoice_id).not.toBe(invoice_id);
    const doc = await ok<{ reference?: string }>(http('GET', '/billing/invoices/' + reissued.invoice_id + '/document', { role: 'owner' }));
    expect(doc.reference).toBe('INV-' + invoice_id.slice(-8));
    const original = await ok<{ reference?: string }>(http('GET', '/billing/invoices/' + invoice_id + '/document', { role: 'owner' }));
    expect(original.reference).toBe('INV-' + invoice_id.slice(-8));
  });
  it('a recorded payment allocation blocks the return with the Arabic guard', async () => {
    const { f, invoice_id } = await confirmedInvoice();
    await ok(http('POST', '/billing/payments', { role: 'admin', body: { family_id: f, amount: 855, currency: 'USD', paid_at: '2026-01-10T12:00:00.000Z', idempotency_key: uuid(), txn_ref: null, allocations: [{ invoice_id, amount: 855 }] } }));
    const res = await ret(invoice_id, 'owner', { reason: REASON });
    expect(res.status).toBe(409);
    const body = await res.json() as { error: { message: string } };
    expect(body.error.message).toContain('دفعة مسجلة');
    expect((await env.DB.prepare('SELECT status FROM invoices WHERE id=?1').bind(invoice_id).first<{ status: string }>())!.status).not.toBe('void');
  });
  it('a locked issue month blocks the return with the Arabic guard', async () => {
    const { invoice_id } = await confirmedInvoice();
    const month = (await env.DB.prepare("SELECT posting_date FROM journal_entries WHERE source_type='invoice' AND source_id=?1 AND posting_kind='issue' AND status='posted'").bind(invoice_id).first<{ posting_date: string }>())!.posting_date.slice(0, 7);
    await run("INSERT INTO period_locks(id,period,created_at,created_by) VALUES(?1,?2,?3,'user:u_owner')", ulid(), month, at);
    const res = await ret(invoice_id, 'owner', { reason: REASON });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { message: string } }).error.message).toContain('اتقفل محاسبيًا');
  });
});

describe('0136 audit reason column and backfill', () => {
  it('column exists, new writes land, and the backfill fills old rows from JSON keys in priority order', async () => {
    const cols = (await env.DB.prepare("SELECT name FROM pragma_table_info('audit_log')").all<{ name: string }>()).results.map(c => c.name);
    expect(cols).toContain('reason');
    const put = (after: unknown, before: unknown = null) => run("INSERT INTO audit_log(id,actor,entity,entity_id,action,before_json,after_json,at) VALUES(?1,'user:u_owner','invoices',?2,'void',?3,?4,?5)", ulid(), ulid(), before === null ? null : JSON.stringify(before), JSON.stringify(after), at);
    const free = ulid(), coded = ulid(), stopped = ulid(), empty = ulid(), beforeOnly = ulid();
    await run("INSERT INTO audit_log(id,actor,entity,entity_id,action,after_json,at) VALUES(?1,'user:u_owner','invoices',?2,'void',?3,?4)", ulid(), free, JSON.stringify({ status: 'void', reason_code: 'other', reason_text: 'سبب حر مقروء' }), at);
    await run("INSERT INTO audit_log(id,actor,entity,entity_id,action,after_json,at) VALUES(?1,'user:u_owner','invoices',?2,'void',?3,?4)", ulid(), coded, JSON.stringify({ status: 'void', reason_code: 'duplicate' }), at);
    await run("INSERT INTO audit_log(id,actor,entity,entity_id,action,after_json,at) VALUES(?1,'user:u_owner','subscriptions',?2,'change_close',?3,?4)", ulid(), stopped, JSON.stringify({ status: 'stopped', stop_reason_key: 'parent_request' }), at);
    await run("INSERT INTO audit_log(id,actor,entity,entity_id,action,after_json,at) VALUES(?1,'user:u_owner','invoices',?2,'void',?3,?4)", ulid(), empty, JSON.stringify({ status: 'void' }), at);
    await run("INSERT INTO audit_log(id,actor,entity,entity_id,action,before_json,after_json,at) VALUES(?1,'user:u_owner','refund_cancellations',?2,'create',?3,?4,?5)", ulid(), beforeOnly, JSON.stringify({ reason: 'قبل' }), JSON.stringify({ reason: 'بعد' }), at);
    // re-run the migration's backfill sequence as written (guard drop -> update -> verbatim recreate); the ALTER already ran at build
    const migration = env.TEST_MIGRATIONS.find(m => m.name.startsWith('0136'))!;
    const seq = migration.queries.filter(q => !/ALTER TABLE/i.test(q));
    expect(seq.some(q => /DROP TRIGGER audit_log_no_update/i.test(q))).toBe(true);
    expect(seq.some(q => /UPDATE audit_log/i.test(q))).toBe(true);
    expect(seq.some(q => /CREATE TRIGGER audit_log_no_update/i.test(q))).toBe(true);
    for (const q of seq) await env.DB.prepare(q).run();
    // the guard is back, byte-identical to 0007
    const g0007 = env.TEST_MIGRATIONS.find(m => m.name.startsWith('0007'))!.queries.find(q => /CREATE TRIGGER audit_log_no_update/i.test(q))!;
    const now = (await env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='audit_log_no_update'").first<{ sql: string }>())!.sql;
    expect(now.replace(/\s+/g, ' ')).toBe(g0007.replace(/\s+/g, ' ').replace(/^CREATE TRIGGER/i, 'CREATE TRIGGER'));
    const read = async (id: string) => (await env.DB.prepare('SELECT reason FROM audit_log WHERE entity_id=?1').bind(id).first<{ reason: string | null }>())!.reason;
    expect(await read(free)).toBe('سبب حر مقروء');        // free text wins over reason_code
    expect(await read(coded)).toBe('duplicate');
    expect(await read(stopped)).toBe('parent_request');
    expect(await read(empty)).toBeNull();                  // no recorded reason stays NULL — nothing invented
    expect(await read(beforeOnly)).toBe('بعد');            // after_json wins over before_json
  });
});
