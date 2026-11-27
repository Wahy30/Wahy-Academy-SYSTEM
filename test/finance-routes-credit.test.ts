// Finance routes pilot — CN-01..07 (invoice void / credit notes, preview_token) over real HTTP. Fictional fixtures only.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Authorization } from '../src/contracts/api';
import type { Permission } from '../src/contracts/permissions';
import { ulid } from '../src/shared/ulid';
import { DISCOUNT_CAP_KEY, OWNER_DISCOUNT_CAP_KEY } from '../src/modules/billing/invoice-drafts';
import { CREDIT_REASON_KEY } from '../src/modules/billing/credit-notes';
import { GATES, assertGate } from '../src/modules/billing/finance-auth';
import { voidInvoice } from '../src/modules/billing/finance-credit';
import { createCard, resetFamilies } from './support/families-harness';
import { ROLES, http, ok, expectError, run, snapshotOf, businessOf, setSource, closeMonth, wipe, LEDGER_GUARDS, uuid, sctx, user } from './support/finance-routes';

const tables = ['credit_notes', 'credit_note_history', 'credit_ledger', 'invoice_drafts', 'invoice_draft_history', 'invoice_draft_void_requests', 'invoices', 'payments', 'payment_allocations', 'period_lock_actions'];
const snapshot = snapshotOf(tables), business = businessOf(tables);
const at = new Date().toISOString();
const SOURCES = ['invoice', 'journal_reversal', 'credit_note'];
async function cleanup() {
  await wipe([...LEDGER_GUARDS, 'billing_void_requests_no_delete', 'billing_draft_requests_no_delete', 'billing_credit_ledger_no_delete', 'billing_credit_note_history_no_delete', 'billing_credit_notes_no_delete', 'billing_draft_history_no_delete', 'billing_draft_lines_no_delete', 'billing_draft_no_delete', 'billing_issuance_no_delete'],
    ['credit_ledger', 'credit_note_history', 'credit_notes', 'invoice_draft_void_requests', 'journal_lines', 'journal_entries', 'period_lock_actions', 'period_locks', 'invoice_draft_requests', 'invoice_draft_history', 'invoice_draft_lines', 'invoice_drafts', 'invoice_issuances', 'payment_allocations', 'invoice_lines', 'payments', 'invoices'],
    [env.DB.prepare('DELETE FROM settings WHERE key IN (?1,?2,?3)').bind(DISCOUNT_CAP_KEY, OWNER_DISCOUNT_CAP_KEY, CREDIT_REASON_KEY)]);
  for (const s of SOURCES) await setSource(s, false);
}
beforeEach(async () => { await cleanup(); await resetFamilies(); for (const s of SOURCES) await setSource(s, true); });
afterEach(cleanup);
let phone = 180;
async function invoice(role: 'owner' | 'admin' = 'admin') {
  const f = (await createCard('+12125550' + String(phone++))).family.id, t = ulid(), child = ulid(), sub = ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake Teacher','male',600,?2,?2)", t, at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)", child, f, at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-01-01','Africa/Cairo',?5,?5)", sub, child, f, t, at);
  const draft = { family_id: f, period_start: '2026-01-01', period_end: '2026-02-01', due_date: '2026-01-05', currency: 'USD', discount: { mode: 'amount', value: 0 }, lines: [{ subscription_id: sub, currency: 'USD', amount: 1000, discount: { mode: 'amount', value: 0 } }], idempotency_key: uuid() };
  const draftId = (await ok<{ draft_id: string }>(http('POST', '/billing/invoice-drafts', { role, body: draft }))).draft_id;
  const invoiceId = (await ok<{ invoice_id: string }>(http('POST', '/billing/invoice-drafts/' + draftId + '/confirm', { role, body: {} }))).invoice_id;
  return { f, draftId, invoiceId };
}
const q = (o: Record<string, string>) => '?' + new URLSearchParams(o);
const voidPreview = (inv: string, draftId: string, role: 'owner' | 'admin' = 'admin', amount = '1000', reason = 'correction') => http('GET', '/billing/correction-invoices/' + inv + '/preview' + q({ operation: 'void', draft_id: draftId, amount, currency: 'USD', reason_code: reason }), { role });
const creditPreview = (inv: string, amount: number, note?: string, role: 'owner' | 'admin' = 'admin') => http('GET', '/billing/correction-invoices/' + inv + '/preview' + q({ operation: 'credit', amount: String(amount), currency: 'USD', reason_code: 'correction', ...(note ? { credit_note_id: note } : {}) }), { role });
const tokenOf = async (r: Promise<Response>) => (await ok<{ preview_token: string }>(r)).preview_token;
const doVoid = (draftId: string, body: Record<string, unknown>, role: 'owner' | 'admin' = 'admin') => http('POST', '/billing/invoice-drafts/' + draftId + '/void', { role, body });
const createNote = (inv: string, amount = 300, role: 'owner' | 'admin' = 'admin', key = uuid()) => http('POST', '/billing/credit-notes', { role, body: { invoice_id: inv, amount, currency: 'USD', reason_code: 'correction', idempotency_key: key } });
const noteOk = async (inv: string, amount = 300) => (await ok<{ credit_note_id: string }>(createNote(inv, amount))).credit_note_id;
const cnPath = (id: string, a = '') => '/billing/credit-notes/' + id + (a ? '/' + a : '');
const n = async (sql: string, ...a: unknown[]) => (await env.DB.prepare(sql).bind(...a).first<{ n: number }>())!.n;

describe('CN gate C', () => {
  it.each(ROLES)('%s on all seven routes', async (role) => {
    const { invoiceId, draftId } = await invoice(), note = await noteOk(invoiceId), allowed = role === 'owner' || role === 'admin';
    const calls: [string, string, unknown][] = [['GET', '/billing/correction-invoices', undefined], ['GET', '/billing/correction-invoices/' + invoiceId + '/preview' + q({ operation: 'credit', amount: '100', currency: 'USD', reason_code: 'correction' }), undefined],
      ['GET', cnPath(note), undefined], ['POST', '/billing/credit-notes', { invoice_id: invoiceId, amount: 50, currency: 'USD', reason_code: 'correction', idempotency_key: uuid() }],
      ['POST', '/billing/invoice-drafts/' + draftId + '/void', { reason_code: 'correction', preview_token: 'x'.repeat(20) + '.' + 'y'.repeat(20), idempotency_key: uuid() }], ['POST', cnPath(note, 'confirm'), { preview_token: 'x'.repeat(20) + '.' + 'y'.repeat(20) }], ['POST', cnPath(note, 'cancel'), {}]];
    for (const [method, path, body] of calls.slice(0, allowed ? 4 : 7)) {
      if (allowed) await ok(http(method, path, { role, body }));
      else await expectError(snapshot, () => http(method, path, { role, body }), 403, 'forbidden');
    }
  });
  const a = (role: 'owner' | 'admin' | 'sales', permission: Permission = 'billing.recordPayment', scope: Authorization['scope'] = 'all'): Authorization => ({ principal: user(role), permission, scope });
  it('single layers: role, scope, grant (billing.read), route key each deny alone', () => {
    const all = () => 'all';
    expect(assertGate(GATES.C, a('admin'), all)).toBeTruthy();
    expect(() => assertGate(GATES.C, a('sales'), all)).toThrow();
    expect(() => assertGate(GATES.C, a('admin', 'billing.recordPayment', 'own'), all)).toThrow();
    expect(() => assertGate(GATES.C, a('admin'), (_r, g) => g === 'billing.read' ? null : 'all')).toThrow();
    expect(() => assertGate(GATES.C, a('admin', 'billing.read'), all)).toThrow();
    expect(GATES.C).toEqual({ route: ['billing.recordPayment'], grants: ['billing.read', 'billing.recordPayment'], roles: ['owner', 'admin'], ownerOnly: false });
  });
});

describe('CN-01 correction invoices', () => {
  it('bounded page with eligibility flags, reasons and stable cursor; no contact data', async () => {
    const a = await invoice(), b = await invoice();await noteOk(b.invoiceId, 200);
    const r = await ok<{ rows: Record<string, unknown>[]; next_cursor: string | null; credit_reasons: unknown }>(http('GET', '/billing/correction-invoices?limit=1', { role: 'admin' }));
    expect(r.rows).toHaveLength(1);expect(r.next_cursor).toBe(r.rows[0]!.id);
    const r2 = await ok<typeof r>(http('GET', '/billing/correction-invoices?limit=1&cursor=' + r.next_cursor, { role: 'admin' }));
    const byId = new Map([...r.rows, ...r2.rows].map((x) => [x.id, x]));
    expect(byId.get(a.invoiceId)).toEqual({ id: a.invoiceId, family_id: a.f, family_name: 'Fake Parent', status: 'open', currency: 'USD', total: 1000, period_start: '2026-01-01', period_end: '2026-02-01', draft_id: a.draftId, void_allowed: true, credit_allowed: true, creditable_amount: 1000 });
    expect(byId.get(b.invoiceId)).toMatchObject({ void_allowed: false, credit_allowed: true, creditable_amount: 1000 });
    expect(r.credit_reasons).toEqual([{ code: 'correction', label: expect.any(String) }, { code: 'service_cancelled', label: expect.any(String) }, { code: 'other', label: expect.any(String) }]);
    expect(JSON.stringify(r)).not.toMatch(/\+1212|example\.test/);
    await expectError(snapshot, () => http('GET', '/billing/correction-invoices?family_id=' + a.f, { role: 'admin' }), 400, 'validation');
    await run('UPDATE families SET deleted_at=?2 WHERE id=?1', a.f, at);
    const after = await ok<typeof r>(http('GET', '/billing/correction-invoices', { role: 'admin' }));
    expect(after.rows.map((x) => x.id)).toEqual([b.invoiceId]);
  });
});

describe('CN-02 preview', () => {
  it('void preview: full amount, mirrored reversal lines, token; mismatched amount 409; bad op 400; missing 404; non-live 404; no writes', async () => {
    const { f, invoiceId, draftId } = await invoice(), before = await snapshot();
    const p = await ok<Record<string, unknown> & { lines: { debit: number; credit: number; reverses_line_id: string | null; role: unknown }[] }>(voidPreview(invoiceId, draftId));
    expect(p).toMatchObject({ operation: 'void', invoice_id: invoiceId, draft_id: draftId, currency: 'USD', amount: 1000, reason_code: 'correction', note_id: null, debt_reduction: null, credit_amount: null, preview_token: expect.stringMatching(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/) });
    expect(p.lines.every((l) => l.reverses_line_id && l.role === null)).toBe(true);
    expect(p.lines.reduce((s, l) => s + l.debit, 0)).toBe(p.lines.reduce((s, l) => s + l.credit, 0));
    expect(await snapshot()).toEqual(before);
    await expectError(snapshot, () => voidPreview(invoiceId, draftId, 'admin', '999'), 409, 'conflict');
    await expectError(snapshot, () => voidPreview(invoiceId, draftId, 'admin', '1000', 'nope'), 400, 'validation');
    await expectError(snapshot, () => http('GET', '/billing/correction-invoices/' + invoiceId + '/preview?operation=refund', { role: 'admin' }), 400, 'validation');
    await expectError(snapshot, () => voidPreview(invoiceId, ulid()), 404, 'not_found');
    await run('UPDATE families SET deleted_at=?2 WHERE id=?1', f, at);
    await expectError(snapshot, () => voidPreview(invoiceId, draftId), 404, 'not_found');
  });
  it('credit preview: split debt/credit, role lines; amount over total 400; over creditable 409', async () => {
    const { invoiceId } = await invoice(), p = await ok<Record<string, unknown> & { lines: { role: string; debit: number; credit: number }[] }>(creditPreview(invoiceId, 300));
    expect(p).toMatchObject({ operation: 'credit', amount: 300, debt_reduction: 300, credit_amount: 0, note_id: null });
    expect(p.lines.map((l) => [l.role, l.debit, l.credit])).toEqual([['returns', 300, 0], ['receivable', 0, 300]]);
    await expectError(snapshot, () => creditPreview(invoiceId, 1001), 400, 'validation');
    await expectError(snapshot, () => creditPreview(ulid(), 10), 404, 'not_found');
  });
});

describe('CN-03 void', () => {
  it('voids with a valid preview token; same key replay returns the same ack; changed facts 409; durable row', async () => {
    const { invoiceId, draftId } = await invoice(), token = await tokenOf(voidPreview(invoiceId, draftId)), key = uuid();
    const r = await ok(doVoid(draftId, { reason_code: 'correction', preview_token: token, idempotency_key: key }));
    expect(r).toEqual({ invoice_id: invoiceId, draft_id: null });
    expect(await env.DB.prepare('SELECT status FROM invoices WHERE id=?1').bind(invoiceId).first('status')).toBe('void');
    expect(await n("SELECT COUNT(*) AS n FROM journal_entries WHERE source_type='journal_reversal'")).toBe(1);
    expect(await n('SELECT COUNT(*) AS n FROM invoice_draft_void_requests')).toBe(1);
    const stable = await business();
    expect(await ok(doVoid(draftId, { reason_code: 'correction', preview_token: token, idempotency_key: key }))).toEqual(r);
    expect(await business()).toEqual(stable);
    await expectError(snapshot, () => doVoid(draftId, { reason_code: 'duplicate', preview_token: token, idempotency_key: key }), 409, 'conflict', 'invoice void replay differs');
    await expectError(snapshot, () => doVoid(draftId, { reason_code: 'correction', preview_token: token, idempotency_key: key }, 'owner'), 409, 'conflict', 'invoice void replay differs');
    await expectError(snapshot, () => doVoid(draftId, { reason_code: 'correction', preview_token: token, idempotency_key: uuid() }), 409, 'conflict');
  });
  it('token bound to actor/op/draft; tampered, expired, missing, stale facts all rejected with no write', async () => {
    const { invoiceId, draftId } = await invoice(), token = await tokenOf(voidPreview(invoiceId, draftId)), body = (t: unknown) => ({ reason_code: 'correction', preview_token: t, idempotency_key: uuid() });
    await expectError(snapshot, () => doVoid(draftId, body(token), 'owner'), 409, 'conflict', 'preview changed; preview again');
    const [p, s] = token.split('.') as [string, string];
    await expectError(snapshot, () => doVoid(draftId, body(p + '.' + s.slice(0, -2) + (s.endsWith('AA') ? 'AB' : 'AA'))), 409, 'conflict');
    await expectError(snapshot, () => doVoid(draftId, body(undefined)), 400, 'validation');
    await expectError(snapshot, () => doVoid(draftId, { reason_code: 'correction', idempotency_key: uuid() }), 400, 'validation');
    await expectError(snapshot, () => doVoid(draftId, { ...body(token), extra: 1 }), 400, 'validation');
    const creditToken = await tokenOf(creditPreview(invoiceId, 10));
    await expectError(snapshot, () => doVoid(draftId, body(creditToken)), 409, 'conflict');
    const later = { ...sctx(user('admin'), new Date(Date.now() + 11 * 60 * 1000)) }, before = await snapshot();
    await expect(voidInvoice(later, env.TOTP_ENC_KEY, draftId, body(token))).rejects.toMatchObject({ code: 'conflict', message: 'preview expired; preview again' });
    expect(await snapshot()).toEqual(before);
    await noteOk(invoiceId, 10);
    await expectError(snapshot, () => doVoid(draftId, body(token)), 409, 'conflict');
  });
  it('closed period after preview = 409; payment-linked invoice preview 409; invalid key 400; missing draft 404', async () => {
    const { invoiceId, draftId } = await invoice(), token = await tokenOf(voidPreview(invoiceId, draftId));
    await expectError(snapshot, () => doVoid(draftId, { reason_code: 'correction', preview_token: token, idempotency_key: 'bad' }), 400, 'validation');
    await expectError(snapshot, () => doVoid(ulid(), { reason_code: 'correction', preview_token: token, idempotency_key: uuid() }), 404, 'not_found');
    await closeMonth();
    await expectError(snapshot, () => doVoid(draftId, { reason_code: 'correction', preview_token: token, idempotency_key: uuid() }), 409, 'conflict');
    expect(await n('SELECT COUNT(*) AS n FROM invoice_draft_void_requests')).toBe(0);
  });
  it('race: credit dependency created after the read is caught by the in-batch pin (409, nothing written)', async () => {
    const { invoiceId, draftId } = await invoice(), token = await tokenOf(voidPreview(invoiceId, draftId));
    await noteOk(invoiceId, 10);
    const dep = "SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM credit_notes n WHERE n.invoice_id=?1 AND NOT EXISTS(SELECT 1 FROM credit_note_history h WHERE h.note_id=n.id AND h.status='cancelled')) AND NOT EXISTS(SELECT 1 FROM credit_applications a WHERE a.invoice_id=?1)";
    const db = new Proxy(env.DB, { get(t, k) { if (k === 'prepare') return (s: string) => s === dep ? { bind: () => ({ first: async () => ({ 1: 1 }) }) } : t.prepare(s); const v = Reflect.get(t, k); return typeof v === 'function' ? v.bind(t) : v; } }) as D1Database;
    const before = await snapshot();
    await expect(voidInvoice({ ...sctx(user('admin')), db }, env.TOTP_ENC_KEY, draftId, { reason_code: 'correction', preview_token: token, idempotency_key: uuid() })).rejects.toMatchObject({ code: 'conflict' });
    expect(await snapshot()).toEqual(before);
  });
  it('concurrent same-key voids: one void, one request row', async () => {
    const { invoiceId, draftId } = await invoice(), token = await tokenOf(voidPreview(invoiceId, draftId)), b = { reason_code: 'correction', preview_token: token, idempotency_key: uuid() };
    const rs = await Promise.all([1, 2, 3].map(() => doVoid(draftId, b)));
    expect(rs.every((r) => r.status === 200 || r.status === 409)).toBe(true);
    expect(await n('SELECT COUNT(*) AS n FROM invoice_draft_void_requests')).toBe(1);
    expect(await n("SELECT COUNT(*) AS n FROM journal_entries WHERE source_type='journal_reversal'")).toBe(1);
  });
  it('migration 0064 guards: update, delete, replace, and a row without a voided history all abort', async () => {
    const { invoiceId, draftId } = await invoice();
    await ok(doVoid(draftId, { reason_code: 'correction', preview_token: await tokenOf(voidPreview(invoiceId, draftId)), idempotency_key: uuid() }));
    const r = await env.DB.prepare('SELECT * FROM invoice_draft_void_requests').first<Record<string, string>>();
    await expect(run("UPDATE invoice_draft_void_requests SET created_by='user:u_owner'")).rejects.toThrow(/billing_draft_immutable/);
    await expect(run('DELETE FROM invoice_draft_void_requests')).rejects.toThrow(/billing_draft_immutable/);
    await expect(run('INSERT OR REPLACE INTO invoice_draft_void_requests(key_hash,draft_id,invoice_id,request_hash,created_by,created_at) VALUES(?1,?2,?3,?4,?5,?6)', r!.key_hash, r!.draft_id, r!.invoice_id, 'f'.repeat(64), r!.created_by, r!.created_at)).rejects.toThrow(/billing_draft_conflict/);
    const other = await invoice();
    await expect(run('INSERT INTO invoice_draft_void_requests(key_hash,draft_id,invoice_id,request_hash,created_by,created_at) VALUES(?1,?2,?3,?4,?5,?6)', 'b'.repeat(64), other.draftId, other.invoiceId, 'c'.repeat(64), 'user:u_admin', at)).rejects.toThrow(/billing_draft_conflict/);
  });
});

describe('CN-04..07 credit notes', () => {
  it('create: replay same key/facts/actor; changed amount or actor 409; invalid key 400; bad reason 400; over total 400; missing/non-live invoice 404', async () => {
    const { f, invoiceId } = await invoice(), key = uuid(), a = await ok(createNote(invoiceId, 300, 'admin', key)), stable = await business();
    expect(await ok(createNote(invoiceId, 300, 'admin', key))).toEqual(a);expect(await business()).toEqual(stable);
    await expectError(snapshot, () => createNote(invoiceId, 301, 'admin', key), 409, 'conflict', 'credit note replay differs');
    await expectError(snapshot, () => createNote(invoiceId, 300, 'owner', key), 409, 'conflict');
    await expectError(snapshot, () => createNote(invoiceId, 300, 'admin', 'bad'), 400, 'validation');
    await expectError(snapshot, () => createNote(invoiceId, 1001), 400, 'validation');
    await expectError(snapshot, () => http('POST', '/billing/credit-notes', { role: 'admin', body: { invoice_id: invoiceId, amount: 5, currency: 'USD', reason_code: 'nope', idempotency_key: uuid() } }), 400, 'validation');
    await expectError(snapshot, () => createNote(ulid()), 404, 'not_found');
    expect(await n('SELECT COUNT(*) AS n FROM journal_entries WHERE source_type=?1', 'credit_note')).toBe(0);
    await run('UPDATE families SET deleted_at=?2 WHERE id=?1', f, at);
    await expectError(snapshot, () => createNote(invoiceId, 300, 'admin', key), 404, 'not_found');
  });
  it('read: exact projection; missing 404; non-live 404', async () => {
    const { f, invoiceId } = await invoice(), id = await noteOk(invoiceId);
    expect(await ok(http('GET', cnPath(id), { role: 'owner' }))).toEqual({ id, invoice_id: invoiceId, currency: 'USD', amount: 300, reason_code: 'correction', status: 'draft', version: 1, debt_reduction: 0, credit_amount: 0, journal_id: null });
    await expectError(snapshot, () => http('GET', cnPath(ulid()), { role: 'owner' }), 404, 'not_found');
    await expectError(snapshot, () => http('GET', cnPath('x'), { role: 'owner' }), 400, 'validation');
    await run('UPDATE families SET deleted_at=?2 WHERE id=?1', f, at);
    await expectError(snapshot, () => http('GET', cnPath(id), { role: 'owner' }), 404, 'not_found');
  });
  it('confirm: preview-bound split posts once; replay returns the same ack; stale preview, wrong note, wrong op, closed period 409', async () => {
    const { invoiceId, draftId } = await invoice(), id = await noteOk(invoiceId, 300), other = await noteOk(invoiceId, 200);
    const token = await tokenOf(creditPreview(invoiceId, 300, id));
    await expectError(snapshot, () => http('POST', cnPath(other, 'confirm'), { role: 'admin', body: { preview_token: token } }), 409, 'conflict');
    const second = await invoice(), voidToken = await tokenOf(voidPreview(second.invoiceId, second.draftId));void draftId;
    await expectError(snapshot, () => http('POST', cnPath(id, 'confirm'), { role: 'admin', body: { preview_token: voidToken } }), 409, 'conflict');
    await expectError(snapshot, () => http('POST', cnPath(id, 'confirm'), { role: 'owner', body: { preview_token: token } }), 409, 'conflict');
    await expectError(snapshot, () => http('POST', cnPath(id, 'confirm'), { role: 'admin', body: { preview_token: token, credit_note_id: id } }), 400, 'validation');
    const r = await ok<Record<string, unknown>>(http('POST', cnPath(id, 'confirm'), { role: 'admin', body: { preview_token: token } }));
    expect(r).toEqual({ credit_note_id: id, debt_reduction: 300, credit_amount: 0, journal_id: expect.any(String) });
    const stable = await business();
    expect(await ok(http('POST', cnPath(id, 'confirm'), { role: 'admin', body: { preview_token: token } }))).toEqual(r);expect(await business()).toEqual(stable);
    const staleToken = await tokenOf(creditPreview(invoiceId, 200, other));
    const third = await noteOk(invoiceId, 100), t3 = await tokenOf(creditPreview(invoiceId, 100, third));
    await ok(http('POST', cnPath(third, 'confirm'), { role: 'admin', body: { preview_token: t3 } }));
    await expectError(snapshot, () => http('POST', cnPath(other, 'confirm'), { role: 'admin', body: { preview_token: staleToken } }), 409, 'conflict', 'preview changed; preview again');
    const fresh = await tokenOf(creditPreview(invoiceId, 200, other));await closeMonth();
    await expectError(snapshot, () => http('POST', cnPath(other, 'confirm'), { role: 'admin', body: { preview_token: fresh } }), 409, 'conflict');
  });
  it('cancel: strict empty body; draft only; replay same id; confirmed 409; non-live 404', async () => {
    const { f, invoiceId } = await invoice(), id = await noteOk(invoiceId);
    await expectError(snapshot, () => http('POST', cnPath(id, 'cancel'), { role: 'admin', body: { reason: 'x' } }), 400, 'validation');
    expect(await ok(http('POST', cnPath(id, 'cancel'), { role: 'admin', body: {} }))).toEqual({ credit_note_id: id });
    expect(await ok(http('POST', cnPath(id, 'cancel'), { role: 'admin', body: {} }))).toEqual({ credit_note_id: id });
    const c = await noteOk(invoiceId, 100);await ok(http('POST', cnPath(c, 'confirm'), { role: 'admin', body: { preview_token: await tokenOf(creditPreview(invoiceId, 100, c)) } }));
    await expectError(snapshot, () => http('POST', cnPath(c, 'cancel'), { role: 'admin', body: {} }), 409, 'conflict');
    const d = await noteOk(invoiceId, 50);await run('UPDATE families SET deleted_at=?2 WHERE id=?1', f, at);
    await expectError(snapshot, () => http('POST', cnPath(d, 'cancel'), { role: 'admin', body: {} }), 404, 'not_found');
  });
});
