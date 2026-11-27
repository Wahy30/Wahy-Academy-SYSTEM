// Finance routes pilot — CN review tests (message 3): in-batch live-family races, refunded preview, preview_token pins. Fictional fixtures only.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { b64url, fromB64url } from '../src/shared/crypto';
import { DISCOUNT_CAP_KEY, OWNER_DISCOUNT_CAP_KEY } from '../src/modules/billing/invoice-drafts';
import { CREDIT_REASON_KEY, REFUNDED } from '../src/modules/billing/credit-notes';
import { LIVE_FAMILY_SQL } from '../src/modules/billing/queries';
import { voidInvoice, preview, confirmNote, cancelNote } from '../src/modules/billing/finance-credit';
import { createCard, resetFamilies } from './support/families-harness';
import { http, ok, expectError, run, snapshotOf, setSource, wipe, LEDGER_GUARDS, uuid, sctx, user } from './support/finance-routes';
const tables = ['credit_notes', 'credit_note_history', 'credit_ledger', 'invoice_drafts', 'invoice_draft_history', 'invoice_draft_void_requests', 'invoices', 'payments', 'payment_allocations', 'period_lock_actions'];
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
const snapshot = snapshotOf(tables);
const KEY = () => env.TOTP_ENC_KEY;
/** Read stub: the given SELECT sees `row` while the commit batch sees the real DB — simulates a change between check and batch. */
function stubDb(sql: string, row: unknown): D1Database {
  return new Proxy(env.DB, { get(t, k) {
    if (k === 'prepare') return (s: string) => s === sql ? { bind: () => ({ first: async () => row }) } : t.prepare(s);
    const v = Reflect.get(t, k); return typeof v === 'function' ? v.bind(t) : v;
  } });
}
async function rejectsNoWrite(f: () => Promise<unknown>, match: Record<string, unknown>) {
  const before = await snapshot();await expect(f()).rejects.toMatchObject(match);expect(await snapshot()).toEqual(before);
}
const goneFamily = (f: string) => run('UPDATE families SET deleted_at=?2 WHERE id=?1', f, new Date().toISOString());

describe('(1) CN in-batch live-family races (family stops being live between the read check and the batch)', () => {
  it('CN-06 confirm: 409, nothing written', async () => {
    const { f, invoiceId } = await invoice(), id = await noteOk(invoiceId), token = await tokenOf(creditPreview(invoiceId, 300, id));
    await goneFamily(f);
    await rejectsNoWrite(() => confirmNote({ ...sctx(user('admin')), db: stubDb(LIVE_FAMILY_SQL, { 1: 1 }) }, KEY(), id, { preview_token: token }), { code: 'conflict' });
  });
  it('CN-07 cancel: 409, nothing written', async () => {
    const { f, invoiceId } = await invoice(), id = await noteOk(invoiceId);
    await goneFamily(f);
    await rejectsNoWrite(() => cancelNote({ ...sctx(user('admin')), db: stubDb(LIVE_FAMILY_SQL, { 1: 1 }) }, id, {}), { code: 'conflict' });
  });
  it('CN-03 void: 409, nothing written (pinned by the void service batch)', async () => {
    const { f, invoiceId, draftId } = await invoice(), token = await tokenOf(voidPreview(invoiceId, draftId));
    await goneFamily(f);
    await rejectsNoWrite(() => voidInvoice({ ...sctx(user('admin')), db: stubDb(LIVE_FAMILY_SQL, { 1: 1 }) }, KEY(), draftId, { reason_code: 'correction', preview_token: token, idempotency_key: uuid() }), { code: 'conflict' });
  });
  it('without the race the route answers 404 for a non-live family (confirm, cancel, void), nothing written', async () => {
    const { f, invoiceId, draftId } = await invoice(), id = await noteOk(invoiceId), t = await tokenOf(creditPreview(invoiceId, 300, id)), vt = await tokenOf(creditPreview(invoiceId, 10));
    await goneFamily(f);
    await expectError(snapshot, () => http('POST', cnPath(id, 'confirm'), { role: 'admin', body: { preview_token: t } }), 404, 'not_found');
    await expectError(snapshot, () => http('POST', cnPath(id, 'cancel'), { role: 'admin', body: {} }), 404, 'not_found');
    await expectError(snapshot, () => doVoid(draftId, { reason_code: 'correction', preview_token: vt, idempotency_key: uuid() }), 404, 'not_found');
  });
});

describe('(2) refunded invoice in the CN preview', () => {
  it('credit preview of an invoice with a prior cash refund = 409 "invoice already refunded" at the preview adapter, no write', async () => {
    const { invoiceId } = await invoice();
    // A real legacy cash refund needs the full approval/payment/ledger chain behind ~15 refund triggers; the read stub
    // feeds the REFUNDED predicate a hit so this pins the preview's own check (the service would mask it only at confirm).
    await rejectsNoWrite(() => preview({ ...sctx(user('admin')), db: stubDb(REFUNDED, { 1: 1 }) }, KEY(), invoiceId, { operation: ['credit'], amount: ['100'], currency: ['USD'], reason_code: ['correction'] }), { code: 'conflict', message: 'invoice already refunded' });
    expect(await preview(sctx(user('admin')), KEY(), invoiceId, { operation: ['credit'], amount: ['100'], currency: ['USD'], reason_code: ['correction'] })).toMatchObject({ operation: 'credit', amount: 100 });
  });
});

const vbody = (t: unknown) => ({ reason_code: 'correction', preview_token: t, idempotency_key: uuid() });
describe('(4) signed preview_token pins', () => {

  it('expired token (TTL 10 min) is rejected for void and for credit confirm; just inside the TTL is accepted', async () => {
    const { invoiceId, draftId } = await invoice(), vt = await tokenOf(voidPreview(invoiceId, draftId));
    const other = await invoice(), id = await noteOk(other.invoiceId), ct = await tokenOf(creditPreview(other.invoiceId, 300, id));
    const late = sctx(user('admin'), new Date(Date.now() + 10 * 60 * 1000 + 5000));
    await rejectsNoWrite(() => voidInvoice(late, KEY(), draftId, vbody(vt)), { code: 'conflict', message: 'preview expired; preview again' });
    await rejectsNoWrite(() => confirmNote(sctx(user('admin'), new Date(Date.now() + 11 * 60 * 1000)), KEY(), id, { preview_token: ct }), { code: 'conflict', message: 'preview expired; preview again' });
    expect(await voidInvoice(sctx(user('admin'), new Date(Date.now() + 9 * 60 * 1000)), KEY(), draftId, vbody(vt))).toEqual({ invoice_id: invoiceId, draft_id: null });
  });
  it('token for a different draft, a different note/amount, or a different actor is rejected', async () => {
    const a = await invoice(), b = await invoice(), ta = await tokenOf(voidPreview(a.invoiceId, a.draftId));
    await expectError(snapshot, () => doVoid(b.draftId, vbody(ta)), 409, 'conflict', 'preview changed; preview again');
    await expectError(snapshot, () => doVoid(a.draftId, vbody(ta), 'owner'), 409, 'conflict', 'preview changed; preview again');
    const n300 = await noteOk(b.invoiceId, 300), n200 = await noteOk(b.invoiceId, 200), t300 = await tokenOf(creditPreview(b.invoiceId, 300, n300));
    await expectError(snapshot, () => http('POST', cnPath(n200, 'confirm'), { role: 'admin', body: { preview_token: t300 } }), 409, 'conflict', 'preview changed; preview again');
    const unbound = await tokenOf(creditPreview(b.invoiceId, 200));
    await expectError(snapshot, () => http('POST', cnPath(n200, 'confirm'), { role: 'admin', body: { preview_token: unbound } }), 409, 'conflict', 'preview changed; preview again');
  });
  it('tampered signature, tampered payload (amount/split) and a token signed with another key are rejected', async () => {
    const { invoiceId } = await invoice(), id = await noteOk(invoiceId), t = await tokenOf(creditPreview(invoiceId, 300, id));
    const [payload, sig] = t.split('.') as [string, string], body = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    const flipped = sig.slice(0, 5) + (sig[5] === 'A' ? 'B' : 'A') + sig.slice(6);
    const forged = b64url(new TextEncoder().encode(JSON.stringify({ ...body, dbt: 1, cr: 299 }))) + '.' + sig;
    for (const bad of [payload + '.' + flipped, forged]) await expectError(snapshot, () => http('POST', cnPath(id, 'confirm'), { role: 'admin', body: { preview_token: bad } }), 409, 'conflict', 'preview changed; preview again');
    const otherKey = b64url(crypto.getRandomValues(new Uint8Array(32)));
    await rejectsNoWrite(() => confirmNote(sctx(user('admin')), otherKey, id, { preview_token: t }), { code: 'conflict', message: 'preview changed; preview again' });
    await expect(confirmNote(sctx(user('admin')), KEY(), id, { preview_token: t })).resolves.toMatchObject({ credit_note_id: id });
  });
  it('missing signing key fails closed (500 internal) for preview, void and confirm, nothing written', async () => {
    const { invoiceId, draftId } = await invoice(), vt = await tokenOf(voidPreview(invoiceId, draftId)), id = await noteOk(invoiceId), ct = await tokenOf(creditPreview(invoiceId, 300, id));
    const fail = { code: 'internal', message: 'preview signing unavailable' };
    await rejectsNoWrite(() => preview(sctx(user('admin')), undefined, invoiceId, { operation: ['credit'], amount: ['100'], currency: ['USD'], reason_code: ['correction'] }), fail);
    await rejectsNoWrite(() => voidInvoice(sctx(user('admin')), undefined, draftId, vbody(vt)), fail);
    await rejectsNoWrite(() => confirmNote(sctx(user('admin')), undefined, id, { preview_token: ct }), fail);
    for (const [method, path, body] of [['GET', '/billing/correction-invoices/' + invoiceId + '/preview' + q({ operation: 'credit', amount: '100', currency: 'USD', reason_code: 'correction' }), undefined], ['POST', cnPath(id, 'confirm'), { preview_token: ct }]] as const)
      await expectError(snapshot, () => http(method, path, { role: 'admin', body, envOverride: { TOTP_ENC_KEY: undefined } }), 500, 'internal');
  });
});

describe('(4) token binding checks alone (paths where the snapshot digest cannot mask them)', () => {
  it('actor binding: an already-confirmed note replays only for the actor the token was issued to', async () => {
    const { invoiceId } = await invoice(), id = await noteOk(invoiceId, 300), t = await tokenOf(creditPreview(invoiceId, 300, id));
    await ok(http('POST', cnPath(id, 'confirm'), { role: 'admin', body: { preview_token: t } }));
    await expectError(snapshot, () => http('POST', cnPath(id, 'confirm'), { role: 'owner', body: { preview_token: t } }), 409, 'conflict', 'preview changed; preview again');
  });
  it('note binding: a token for note A never replays confirmed note B even with an identical split', async () => {
    const { invoiceId } = await invoice(), a = await noteOk(invoiceId, 300), b = await noteOk(invoiceId, 300);
    const ta = await tokenOf(creditPreview(invoiceId, 300, a)), tb = await tokenOf(creditPreview(invoiceId, 300, b));
    await ok(http('POST', cnPath(b, 'confirm'), { role: 'admin', body: { preview_token: tb } }));
    await expectError(snapshot, () => http('POST', cnPath(b, 'confirm'), { role: 'admin', body: { preview_token: ta } }), 409, 'conflict', 'preview changed; preview again');
  });
  it('draft binding: a void token for draft A is refused on draft B before B is even evaluated', async () => {
    const a = await invoice(), b = await invoice(), ta = await tokenOf(voidPreview(a.invoiceId, a.draftId));
    await noteOk(b.invoiceId, 10); // B alone would fail with a different reason (credit dependency)
    await expectError(snapshot, () => doVoid(b.draftId, vbody(ta)), 409, 'conflict', 'preview changed; preview again');
  });
});
