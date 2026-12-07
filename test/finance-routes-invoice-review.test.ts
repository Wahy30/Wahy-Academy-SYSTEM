// Finance routes pilot — review fixes for group A (I03/I04/I05/I07, 011 gaps, B01/I01/I02). Fictional fixtures only.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Authorization } from '../src/contracts/api';
import type { Permission } from '../src/contracts/permissions';
import { ulid } from '../src/shared/ulid';
import { DISCOUNT_CAP_KEY, OWNER_DISCOUNT_CAP_KEY } from '../src/modules/billing/invoice-drafts';
import { LIVE_FAMILY_SQL } from '../src/modules/billing/queries';
import { GATES, assertGate } from '../src/modules/billing/finance-auth';
import { cancelDraft } from '../src/modules/billing/finance-invoice';
import { createCard, resetFamilies } from './support/families-harness';
import { http, ok, expectError, run, snapshotOf, setSource, wipe, LEDGER_GUARDS, uuid, sctx, user } from './support/finance-routes';

const tables = ['invoice_drafts', 'invoice_draft_lines', 'invoice_draft_history', 'invoice_draft_requests', 'invoices', 'invoice_lines', 'invoice_issuances'];
const snapshot = snapshotOf(tables);
const at = new Date().toISOString();
async function cleanup() {
  await wipe([...LEDGER_GUARDS, 'billing_draft_requests_no_delete', 'billing_draft_history_no_delete', 'billing_draft_lines_no_delete', 'billing_draft_no_delete', 'billing_issuance_no_delete'],
    ['journal_lines', 'journal_entries', 'period_lock_actions', 'period_locks', 'invoice_draft_requests', 'invoice_draft_history', 'invoice_draft_lines', 'invoice_drafts', 'invoice_issuances', 'payment_allocations', 'invoice_lines', 'payments', 'invoices'],
    [env.DB.prepare('DELETE FROM settings WHERE key IN (?1,?2)').bind(DISCOUNT_CAP_KEY, OWNER_DISCOUNT_CAP_KEY)]);
  await setSource('invoice', false);
}
beforeEach(async () => { await cleanup(); await resetFamilies(); await setSource('invoice', true); });
afterEach(cleanup);
async function fixture() {
  const f = (await createCard('+12125550180')).family.id, t = ulid(), child = ulid(), sub = ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake Teacher','male',600,?2,?2)", t, at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)", child, f, at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-01-01','Africa/Cairo',?5,?5)", sub, child, f, t, at);
  const draft = (over: Record<string, unknown> = {}) => ({ family_id: f, period_start: '2026-01-01', period_end: '2026-02-01', due_date: '2026-01-05', currency: 'USD', discount: { mode: 'bps', value: 500 }, lines: [{ subscription_id: sub, currency: 'USD', amount: 1001, discount: { mode: 'amount', value: 100 } }], ...over });
  return { f, sub, draft };
}
const create = (body: unknown, role: 'owner' | 'admin' = 'admin') => http('POST', '/billing/invoice-drafts', { role, body });
const createOk = async (body: Record<string, unknown>, role: 'owner' | 'admin' = 'admin') => (await ok<{ draft_id: string }>(create({ ...body, idempotency_key: uuid() }, role))).draft_id;
const p = (id: string, action = '') => '/billing/invoice-drafts/' + id + (action ? '/' + action : '');
const n = async (sql: string, ...a: unknown[]) => (await env.DB.prepare(sql).bind(...a).first<{ n: number }>())!.n;
/** Read-side stub: the given SELECT sees `row` while the real DB (and the commit batch) sees the truth — simulates a race. */
function raceDb(sql: string, row: unknown): D1Database {
  return new Proxy(env.DB, { get(t, k) {
    if (k === 'prepare') return (q: string) => q === sql ? { bind: () => ({ first: async () => row }) } : t.prepare(q);
    const v = Reflect.get(t, k); return typeof v === 'function' ? v.bind(t) : v;
  } });
}

describe('I03/I04 family liveness on replay and cancel', () => {
  it('I03: same-key replay after the family stops being live = 404, no write', async () => {
    const { f, draft } = await fixture(), body = { ...draft(), idempotency_key: uuid() };
    await ok(create(body));await run('UPDATE families SET deleted_at=?2 WHERE id=?1', f, at);
    await expectError(snapshot, () => create(body), 404, 'not_found', 'draft unavailable');
  });
  it('I04: cancel re-checks the live family inside the batch (race after the read) = 409, nothing written', async () => {
    const { f, draft } = await fixture(), id = await createOk(draft());
    await run('UPDATE families SET deleted_at=?2 WHERE id=?1', f, at);
    const before = await snapshot(), ctx = { ...sctx(user('admin')), db: raceDb(LIVE_FAMILY_SQL, { 1: 1 }) };
    await expect(cancelDraft(ctx, id, { reason_code: 'duplicate' })).rejects.toMatchObject({ code: 'conflict' });
    expect(await snapshot()).toEqual(before);
  });
});

describe('I05 invoice_draft_requests guards', () => {
  it('UPDATE, DELETE and INSERT OR REPLACE of a request row all abort', async () => {
    const { draft } = await fixture();await createOk(draft());
    const r = await env.DB.prepare('SELECT * FROM invoice_draft_requests').first<Record<string, string>>();
    await expect(run("UPDATE invoice_draft_requests SET created_by='user:u_owner'")).rejects.toThrow(/billing_draft_immutable/);
    await expect(run('DELETE FROM invoice_draft_requests')).rejects.toThrow(/billing_draft_immutable/);
    await expect(run('INSERT OR REPLACE INTO invoice_draft_requests(key_hash,draft_id,request_hash,created_by,created_at) VALUES(?1,?2,?3,?4,?5)', r!.key_hash, r!.draft_id, 'f'.repeat(64), r!.created_by, r!.created_at)).rejects.toThrow(/billing_draft_conflict/);
    await expect(run('INSERT INTO invoice_draft_requests(key_hash,draft_id,request_hash,created_by,created_at) VALUES(?1,?2,?3,?4,?5)', 'a'.repeat(64), r!.draft_id, r!.request_hash, r!.created_by, r!.created_at)).rejects.toThrow(/billing_draft_conflict/);
    expect(await env.DB.prepare('SELECT * FROM invoice_draft_requests').first()).toEqual(r);
  });
});

describe('I07 atomic same-key race', () => {
  it('N parallel same-key creates leave exactly one draft, one line set, one history row, one request row', async () => {
    const { draft } = await fixture(), body = { ...draft(), idempotency_key: uuid() };
    const rs = await Promise.all(Array.from({ length: 6 }, () => create(body)));
    const ids = new Set(await Promise.all(rs.map(async (r) => (await r.json<{ draft_id: string }>()).draft_id)));
    expect(rs.every((r) => r.status === 200)).toBe(true);expect(ids.size).toBe(1);
    expect(await n('SELECT COUNT(*) AS n FROM invoice_drafts')).toBe(1);
    expect(await n('SELECT COUNT(*) AS n FROM invoice_draft_lines')).toBe(1);
    expect(await n('SELECT COUNT(*) AS n FROM invoice_draft_history')).toBe(1);
    expect(await n('SELECT COUNT(*) AS n FROM invoice_draft_requests')).toBe(1);
  });
});

describe('011 gap (b) replay facts', () => {
  it('same key with a changed line amount, or a changed currency, = 409 replay differs', async () => {
    const { draft } = await fixture(), key = uuid(), base = draft();await ok(create({ ...base, idempotency_key: key }));
    await expectError(snapshot, () => create({ ...base, lines: [{ ...base.lines[0]!, amount: 1002 }], idempotency_key: key }), 409, 'conflict', 'invoice draft replay differs');
    await expectError(snapshot, () => create({ ...base, currency: 'EGP', lines: [{ ...base.lines[0]!, currency: 'EGP' }], idempotency_key: key }), 409, 'conflict', 'invoice draft replay differs');
  });
});

describe('011 gap (a) financeCtx single-layer checks (assertGate)', () => {
  const auth = (role: 'owner' | 'admin' | 'sales', permission: Permission = 'billing.recordPayment', scope: Authorization['scope'] = 'all'): Authorization => ({ principal: user(role), permission, scope });
  const all = () => 'all';
  it('passes when every layer is satisfied (control)', () => { expect(assertGate(GATES.I, auth('admin'), all)).toMatchObject({ role: 'admin' }); });
  it('uses the effective grant map for both invoice gate permissions', () => {
    const principal = { ...user('admin'), grants: { 'billing.read': 'all', 'billing.recordPayment': 'all' } } as const;
    expect(assertGate(GATES.I, { ...auth('admin'), principal })).toBe(principal);
  });
  it('role layer alone: a non-owner/admin role with every grant is denied', () => { expect(() => assertGate(GATES.I, auth('sales'), all)).toThrow('ledger administration required'); });
  it('scope-all layer alone: scope own is denied', () => { expect(() => assertGate(GATES.I, auth('admin', 'billing.recordPayment', 'own'), all)).toThrow('ledger administration required'); });
  it('grants loop alone: missing billing.read (one grant) is denied', () => { expect(() => assertGate(GATES.I, auth('admin'), (_r, g) => g === 'billing.read' ? null : 'all')).toThrow('ledger administration required'); });
  it('route-key layer alone: a route keyed on another permission is denied', () => { expect(() => assertGate(GATES.I, auth('admin', 'billing.read'), all)).toThrow('ledger administration required'); });
  it('service principal is denied', () => { expect(() => assertGate(GATES.I, { principal: { kind: 'service', tokenId: 't', scopes: ['billing.recordPayment'] }, permission: 'billing.recordPayment', scope: 'all' }, all)).toThrow(); });
});

describe('B01/I02 owner-override draft: admin 403 on revise and cancel; owner allowed', () => {
  it('admin revise/cancel 403 with no write; owner revise and cancel succeed', async () => {
    const { draft } = await fixture(), id = await createOk(draft({ discount: { mode: 'bps', value: 3000 } }), 'owner');
    const rev = { reason_code: 'correction', draft: draft({ discount: { mode: 'bps', value: 3000 }, due_date: '2026-01-09' }) };
    await expectError(snapshot, () => http('POST', p(id, 'revise'), { role: 'admin', body: rev }), 403, 'forbidden', 'owner override confirmation required');
    await expectError(snapshot, () => http('POST', p(id, 'cancel'), { role: 'admin', body: { reason_code: 'duplicate' } }), 403, 'forbidden', 'owner override confirmation required');
    const next = (await ok<{ draft_id: string }>(http('POST', p(id, 'revise'), { role: 'owner', body: rev }))).draft_id;
    expect(await ok(http('POST', p(next, 'cancel'), { role: 'owner', body: { reason_code: 'duplicate' } }))).toEqual({ draft_id: next });
  });
  it('null owner_override metadata fails closed for admin', async () => {
    const { draft } = await fixture(), id = await createOk(draft());
    const trg = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='invoice_drafts' AND sql LIKE '%BEFORE UPDATE%'").all<{ name: string }>();
    const defs = await Promise.all(trg.results.map((t) => env.DB.prepare("SELECT sql FROM sqlite_master WHERE name=?1").bind(t.name).first<{ sql: string }>()));
    for (const t of trg.results) await run('DROP TRIGGER ' + t.name);
    await run('UPDATE invoice_drafts SET owner_override=NULL WHERE id=?1', id);
    for (const d of defs) await run(d!.sql);
    await expectError(snapshot, () => http('POST', p(id, 'cancel'), { role: 'admin', body: { reason_code: 'duplicate' } }), 403, 'forbidden');
    await expectError(snapshot, () => http('POST', p(id, 'confirm'), { role: 'admin', body: {} }), 403, 'forbidden');
  });
});

describe('I01 confirm order: actor cap first (400), then owner override (403)', () => {
  it('override draft over the admin cap = 400; within the admin cap = 403; never an invoice', async () => {
    const { draft } = await fixture(), id = await createOk(draft({ discount: { mode: 'bps', value: 3000 } }), 'owner');
    await expectError(snapshot, () => http('POST', p(id, 'confirm'), { role: 'admin', body: {} }), 400, 'validation', 'invoice discount cap exceeded');
    await run('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)', ulid(), DISCOUNT_CAP_KEY, '5000', at);
    await expectError(snapshot, () => http('POST', p(id, 'confirm'), { role: 'admin', body: {} }), 403, 'forbidden', 'owner override confirmation required');
    expect(await n('SELECT COUNT(*) AS n FROM invoices')).toBe(0);
  });
  it('non-override admin draft whose cap was lowered = 400 (cap) not 403', async () => {
    const { draft } = await fixture(), id = await createOk(draft());
    await run('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)', ulid(), DISCOUNT_CAP_KEY, '100', at);
    await expectError(snapshot, () => http('POST', p(id, 'confirm'), { role: 'admin', body: {} }), 400, 'validation', 'invoice discount cap exceeded');
  });
});
