// Finance routes pilot — message 5: preview_token checks masked by other layers, each pinned alone with a re-signed token. Fictional fixtures.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { b64url, fromB64url } from '../src/shared/crypto';
import { DISCOUNT_CAP_KEY, OWNER_DISCOUNT_CAP_KEY } from '../src/modules/billing/invoice-drafts';
import { CREDIT_REASON_KEY } from '../src/modules/billing/credit-notes';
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
async function rejectsNoWrite(f: () => Promise<unknown>, match: Record<string, unknown>) {
  const before = await snapshot();await expect(f()).rejects.toMatchObject(match);expect(await snapshot()).toEqual(before);
}
const vbody = (t: unknown) => ({ reason_code: 'correction', preview_token: t, idempotency_key: uuid() });
/** Test-side signer with the same HKDF derivation as finance-credit.ts: lets one field change while the signature stays valid. */
async function resign(token: string, patch: Record<string, unknown>) {
  const enc = (s: string) => new TextEncoder().encode(s), body = JSON.parse(new TextDecoder().decode(fromB64url(token.split('.')[0]!)));
  const ikm = await crypto.subtle.importKey('raw', fromB64url(env.TOTP_ENC_KEY!), 'HKDF', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: enc('wahy:finance-preview-token:v1') }, ikm, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']);
  const payload = b64url(enc(JSON.stringify({ ...body, ...patch })));
  return payload + '.' + b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc(payload))));
}

describe('resign control', () => {
  it('a re-signed but otherwise unchanged token is accepted (so each failure below is the single changed field)', async () => {
    const { invoiceId, draftId } = await invoice(), t = await resign(await tokenOf(voidPreview(invoiceId, draftId)), {});
    expect(await ok(doVoid(draftId, vbody(t)))).toEqual({ invoice_id: invoiceId, draft_id: null });
  });
});

describe('(1) operation binding alone', () => {
  it('a void token re-labelled as credit (same digest, ids) is refused by the void route', async () => {
    const { invoiceId, draftId } = await invoice(), t = await resign(await tokenOf(voidPreview(invoiceId, draftId)), { op: 'credit' });
    await expectError(snapshot, () => doVoid(draftId, vbody(t)), 409, 'conflict', 'preview changed; preview again');
  });
  it('a credit-note token re-labelled as void is refused by the credit-note route (confirmed replay path: no digest to mask it)', async () => {
    const { invoiceId } = await invoice(), id = await noteOk(invoiceId), t = await tokenOf(creditPreview(invoiceId, 300, id));
    await ok(http('POST', cnPath(id, 'confirm'), { role: 'admin', body: { preview_token: t } }));
    const forged = await resign(t, { op: 'void' });
    await expectError(snapshot, () => http('POST', cnPath(id, 'confirm'), { role: 'admin', body: { preview_token: forged } }), 409, 'conflict', 'preview changed; preview again');
  });
});

describe('(2) invoice binding alone', () => {
  it('a void token carrying another invoice id (same draft, same digest) is refused', async () => {
    const a = await invoice(), b = await invoice(), t = await resign(await tokenOf(voidPreview(a.invoiceId, a.draftId)), { inv: b.invoiceId });
    await expectError(snapshot, () => doVoid(a.draftId, vbody(t)), 409, 'conflict', 'preview changed; preview again');
  });
  it('a credit token carrying another invoice id is refused on the confirmed replay path', async () => {
    const a = await invoice(), b = await invoice(), id = await noteOk(a.invoiceId), t = await tokenOf(creditPreview(a.invoiceId, 300, id));
    await ok(http('POST', cnPath(id, 'confirm'), { role: 'admin', body: { preview_token: t } }));
    const forged = await resign(t, { inv: b.invoiceId });
    await expectError(snapshot, () => http('POST', cnPath(id, 'confirm'), { role: 'admin', body: { preview_token: forged } }), 409, 'conflict', 'preview changed; preview again');
  });
});

describe('(3) future issued-at check alone', () => {
  it('iat more than 60s in the future is refused; 30s ahead (clock skew) is accepted', async () => {
    const { invoiceId, draftId } = await invoice(), real = await tokenOf(voidPreview(invoiceId, draftId));
    const ahead = await resign(real, { iat: Date.now() + 120_000 });
    await expectError(snapshot, () => doVoid(draftId, vbody(ahead)), 409, 'conflict', 'preview expired; preview again');
    expect(await ok(doVoid(draftId, vbody(await resign(real, { iat: Date.now() + 30_000 }))))).toEqual({ invoice_id: invoiceId, draft_id: null });
  });
});

describe('token input length cap', () => {
  it('an over-length (1025 chars) well-formed token is refused with 400 before any signature verification; 1024 reaches verification (409)', async () => {
    const { draftId } = await invoice(), over = 'A'.repeat(600) + '.' + 'B'.repeat(424), at1024 = 'A'.repeat(600) + '.' + 'B'.repeat(423);
    expect(over.length).toBe(1025);expect(at1024.length).toBe(1024);
    await expectError(snapshot, () => doVoid(draftId, vbody(over)), 400, 'validation', 'invalid preview token');
    await expectError(snapshot, () => doVoid(draftId, vbody(at1024)), 409, 'conflict');
    await expectError(snapshot, () => doVoid(draftId, vbody('A'.repeat(7) + '.' + 'B'.repeat(7))), 400, 'validation', 'invalid preview token');
  });
});
