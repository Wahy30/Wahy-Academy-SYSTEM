// Invoice void / credit note routes CN-01..07 (docs/CLAUDE-CODE-API-REQUESTS.md §11 @ pilot/docs-api-requests-2). Pilot only, owner unconfirmed.
// Thin adapters over invoice-lifecycle.voidConfirmedInvoice and credit-notes.*: no new money logic, no generic journal posting.
// AC-CN-PREVIEW: preview_token is an HMAC-authenticated snapshot digest bound to actor, operation and IDs; at write time the
// snapshot is recomputed, must match exactly, and its DB facts are pinned with tx.assert inside the owning service's own batch.
import { ApiError } from '../../contracts/api';
import type { Tx } from '../../contracts/module';
import type { Currency } from '../../contracts/types';
import { cairoToday } from '../../shared/time';
import { b64url, fromB64url } from '../../shared/crypto';
import type { Ctx } from './service';
import { LIVE_FAMILY_SQL, ASSERT_INVOICE, invoiceRows, type InvoiceRow } from './queries';
import { conflict, invalid, isId, sha256 } from './validation';
import { correctionKey, correctionMapping, correctionAccount, type RoleLine } from './correction-common';
import { isPeriodLocked } from './ledger-posting';
import { guardReconciledInvoice } from './invoice-issuance';
import { draftRow, reason as voidReason, type DraftRow } from './invoice-drafts';
import { UNPAID, voidConfirmedInvoice } from './invoice-lifecycle';
import { MANAGED, REFUNDED, CREDITED, readCreditReasons, reason as creditReason, createCreditNote, readCreditNote, confirmCreditNote, cancelCreditNote } from './credit-notes';
import { body, notFound, readShim } from './finance-auth';

const TOKEN_TTL_MS = 10 * 60 * 1000; // pilot constant, owner unconfirmed
const MAX_PAGE = 100;
type Op = 'void' | 'credit';
interface Line { account_id: string; account_label: string | null; category_version_id: string | null; reverses_line_id: string | null; role: RoleLine['role'] | null; currency: Currency; debit: number; credit: number }
interface Preview { operation: Op; invoice_id: string; draft_id: string | null; currency: Currency; amount: number; reason_code: string; note_id: string | null; posting_date: string; debt_reduction: number | null; credit_amount: number | null; lines: Line[] }
interface Pin { sql: string; args: unknown[] }
interface Snap { preview: Preview; digest: string; pins: Pin[] }
const only = (v: Record<string, unknown>, keys: readonly string[]) => {
  if (Object.keys(v).some((k) => !keys.includes(k)) || keys.some((k) => !Object.prototype.hasOwnProperty.call(v, k))) return invalid('invalid correction request fields');
  return v;
};
const actorOf = (ctx: Ctx) => ctx.tx.actor;
const sourceActive = async (db: D1Database, code: string) => !!await db.prepare('SELECT 1 FROM financial_source_types WHERE code=?1 AND active=1').bind(code).first();
const accountLabel = async (db: D1Database, id: string) => (await db.prepare('SELECT label FROM ledger_accounts WHERE id=?1').bind(id).first<{ label: string }>())?.label ?? null;
const ORIGINAL_SQL = "SELECT id,currency,posting_date FROM journal_entries WHERE source_type='invoice' AND source_id=?1 AND posting_kind='issue' AND status='posted'";
/** Stricter than the void service (technical decision, owner unconfirmed): no live credit note or credit application on the invoice. */
const NO_CREDIT_DEPENDENCY = "SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM credit_notes n WHERE n.invoice_id=?1 AND NOT EXISTS(SELECT 1 FROM credit_note_history h WHERE h.note_id=n.id AND h.status='cancelled')) AND NOT EXISTS(SELECT 1 FROM credit_applications a WHERE a.invoice_id=?1)";
const PAYMENT_RECONCILED = 'SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM ledger_legacy_payment_issues WHERE source_id=?1)';
const unlockedPeriod = (day: string): Pin => ({ sql: 'SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM ledger_effective_period_locks WHERE period=?1)', args: [day.slice(0, 7)] });
const invoicePin = (i: InvoiceRow): Pin => ({ sql: ASSERT_INVOICE, args: [i.id, i.family_id, i.currency, i.total, i.status, i.allocated] });
async function liveInvoice(db: D1Database, id: string) {
  const i = (await invoiceRows(db, [id]))[0];
  if (!i || !await db.prepare(LIVE_FAMILY_SQL).bind(i.family_id).first()) return notFound('invoice unavailable');
  return i;
}
const managedDraft = async (db: D1Database, invoiceId: string) => (await db.prepare("SELECT h.draft_id FROM invoice_draft_history h WHERE h.invoice_id=?1 AND h.status='confirmed'").bind(invoiceId).first<{ draft_id: string }>())?.draft_id ?? null;
async function digestOf(preview: Preview, facts: unknown, actor: string) { return sha256(JSON.stringify(['finance-preview:v1', actor, preview, facts])); }

// ── Snapshots: same predicates as the owning services, read only (asserts go to a discard shim) ──
async function voidSnapshot(ctx: Ctx, invoiceId: string, draftId: string, reasonCode: unknown): Promise<Snap> {
  const shim = readShim(ctx), d = await draftRow(ctx.db, draftId);
  if (!d || !await ctx.db.prepare(LIVE_FAMILY_SQL).bind(d.family_id).first()) return notFound('draft unavailable');
  const why = voidReason(reasonCode);
  if (d.status !== 'confirmed' || d.invoice_id !== invoiceId) return conflict('invoice void unavailable');
  const i = await liveInvoice(ctx.db, invoiceId);
  if (!await ctx.db.prepare(UNPAID).bind(i.id, i.family_id).first()) return conflict('invoice has a linked payment or is unavailable');
  if (!await ctx.db.prepare(NO_CREDIT_DEPENDENCY).bind(i.id).first()) return conflict('invoice has a credit dependency');
  await guardReconciledInvoice(shim, i.id, true);
  const original = await ctx.db.prepare(ORIGINAL_SQL).bind(i.id).first<{ id: string; currency: Currency; posting_date: string }>();
  const day = cairoToday(ctx.now);
  if (!original || await isPeriodLocked(ctx.db, original.posting_date) || await isPeriodLocked(ctx.db, day)) return conflict('accounting period locked or original missing');
  if (!await sourceActive(ctx.db, 'journal_reversal')) return conflict('correction ledger source disabled');
  const raw = (await ctx.db.prepare('SELECT l.id,l.account_id,a.label,l.category_version_id,l.currency,l.debit,l.credit FROM journal_lines l LEFT JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=?1 ORDER BY l.id').bind(original.id).all<{ id: string; account_id: string; label: string | null; category_version_id: string | null; currency: Currency; debit: number; credit: number }>()).results;
  const lines: Line[] = raw.map((l) => ({ account_id: l.account_id, account_label: l.label ?? null, category_version_id: l.category_version_id, reverses_line_id: l.id, role: null, currency: l.currency, debit: l.credit, credit: l.debit }));
  const preview: Preview = { operation: 'void', invoice_id: i.id, draft_id: d.id, currency: i.currency, amount: i.total, reason_code: why, note_id: null, posting_date: day, debt_reduction: null, credit_amount: null, lines };
  const facts = { invoice: [i.status, i.total, i.allocated, i.family_id], draft: [d.status, d.version], original: [original.id, original.posting_date] };
  return { preview, digest: await digestOf(preview, facts, actorOf(ctx)), pins: [invoicePin(i), { sql: NO_CREDIT_DEPENDENCY, args: [i.id] }, unlockedPeriod(original.posting_date), unlockedPeriod(day)] };
}
async function creditSnapshot(ctx: Ctx, invoiceId: string, amount: number, cur: Currency, reasonCode: unknown, noteId: string | null): Promise<Snap> {
  const shim = readShim(ctx), i = await liveInvoice(ctx.db, invoiceId);
  if (!await ctx.db.prepare(MANAGED).bind(i.id).first() || !['open', 'partial', 'paid'].includes(i.status) || i.currency !== cur) return conflict('confirmed invoice unavailable');
  const why = await creditReason(shim, reasonCode);
  if (amount > i.total) return invalid('credit note exceeds invoice total');
  if (noteId !== null) {
    const n = await readCreditNote(ctx, noteId);
    if (n.invoice_id !== i.id || n.amount !== amount || n.currency !== cur || n.reason_code !== why || n.status !== 'draft') return conflict('credit note facts differ');
  }
  const prior = (await ctx.db.prepare(CREDITED).bind(i.id).first<{ amount: number }>())?.amount ?? 0;
  if (!Number.isSafeInteger(prior) || amount > i.total - prior || !Number.isSafeInteger(i.allocated) || i.allocated < 0 || i.allocated > i.total) return conflict('creditable balance exceeded');
  if (await ctx.db.prepare(REFUNDED).bind(i.id).first()) return conflict('invoice already refunded');
  await guardReconciledInvoice(shim, i.id, true);
  const debt = Math.min(amount, i.total - i.allocated), credit = amount - debt;
  if (credit > 0) {
    const ids = (await ctx.db.prepare('SELECT DISTINCT payment_id FROM payment_allocations WHERE invoice_id=?1 AND deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=payment_allocations.payment_id) LIMIT 21').bind(i.id).all<{ payment_id: string }>()).results;
    if (ids.length > 20) return conflict('credit payment reconciliation requires bounded review');
    for (const p of ids) if (!await ctx.db.prepare(PAYMENT_RECONCILED).bind(p.payment_id).first()) return conflict('payment must reconcile before credit');
  }
  const day = cairoToday(ctx.now);
  if (!await sourceActive(ctx.db, 'credit_note')) return conflict('correction ledger source disabled');
  if (await isPeriodLocked(ctx.db, day)) return conflict('correction accounting period locked');
  const roles: RoleLine[] = [{ role: 'returns', debit: amount, credit: 0 }, { role: 'receivable', debit: 0, credit: debt }, { role: 'family_credit', debit: 0, credit }];
  const lines: Line[] = [], pins: Pin[] = [invoicePin(i), unlockedPeriod(day), { sql: 'SELECT 1 WHERE (' + CREDITED.replace(' AS amount', '') + ')=?2', args: [i.id, prior] }];
  for (const r of roles.filter((x) => x.debit || x.credit)) {
    const a = await correctionAccount(ctx.db, r.role);if (!a) return conflict('correction accounting mapping unavailable');
    const m = correctionMapping(r.role), n = m.args.length;
    pins.push({ sql: 'SELECT 1 FROM (' + m.sql + ') WHERE account_id=?' + (n + 1) + ' AND category_version_id IS ?' + (n + 2), args: [...m.args, a.account_id, a.category_version_id] });
    lines.push({ account_id: a.account_id, account_label: await accountLabel(ctx.db, a.account_id), category_version_id: a.category_version_id, reverses_line_id: null, role: r.role, currency: cur, debit: r.debit, credit: r.credit });
  }
  const preview: Preview = { operation: 'credit', invoice_id: i.id, draft_id: await managedDraft(ctx.db, i.id), currency: cur, amount, reason_code: why, note_id: noteId, posting_date: day, debt_reduction: debt, credit_amount: credit, lines };
  const facts = { invoice: [i.status, i.total, i.allocated, i.family_id], prior };
  return { preview, digest: await digestOf(preview, facts, actorOf(ctx)), pins };
}

// ── preview_token: HMAC-SHA256 over the payload, key derived (HKDF) from the deployment secret; fail closed without it ──
interface TokenBody { v: 1; op: Op; a: string; inv: string; dr: string | null; nt: string | null; iat: number; d: string; dbt: number | null; cr: number | null }
const enc = (s: string) => new TextEncoder().encode(s);
async function tokenKey(secret: string | undefined) {
  if (!secret) throw new ApiError('internal', 'preview signing unavailable');
  const ikm = await crypto.subtle.importKey('raw', fromB64url(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: enc('wahy:finance-preview-token:v1') }, ikm, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign', 'verify']);
}
async function issueToken(secret: string | undefined, b: TokenBody) {
  const payload = b64url(enc(JSON.stringify(b)));
  return payload + '.' + b64url(new Uint8Array(await crypto.subtle.sign('HMAC', await tokenKey(secret), enc(payload))));
}
async function readToken(secret: string | undefined, token: unknown, now: Date, expect: Pick<TokenBody, 'op' | 'a' | 'inv' | 'dr' | 'nt'>): Promise<TokenBody> {
  if (typeof token !== 'string' || token.length < 16 || token.length > 1024 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) return invalid('invalid preview token');
  const [payload, sig] = token.split('.') as [string, string];
  let ok = false, b: TokenBody;
  try { ok = await crypto.subtle.verify('HMAC', await tokenKey(secret), fromB64url(sig), enc(payload)); b = JSON.parse(new TextDecoder().decode(fromB64url(payload))) as TokenBody; }
  catch (e) { if (e instanceof ApiError) throw e; return conflict('preview changed; preview again'); }
  if (!ok || b.v !== 1 || b.op !== expect.op || b.a !== expect.a || b.inv !== expect.inv || b.dr !== expect.dr || b.nt !== expect.nt) return conflict('preview changed; preview again');
  if (typeof b.iat !== 'number' || b.iat > now.getTime() + 60_000 || now.getTime() - b.iat > TOKEN_TTL_MS) return conflict('preview expired; preview again');
  return b;
}
const pin = (tx: Tx, pins: Pin[]) => { for (const p of pins) tx.assert(p.sql, p.args); };

// ── CN-01 ──
const REASON_LABELS: Record<string, string> = { correction: 'تصحيح', service_cancelled: 'إلغاء الخدمة', other: 'أخرى', duplicate: 'مكرر' };
export async function correctionInvoices(ctx: Ctx, q: Record<string, string[] | undefined>) {
  const raw = q.limit?.[0] ?? '25', limit = Number(raw), cursor = q.cursor?.[0] ?? null;
  if (!/^[1-9][0-9]{0,2}$/.test(raw) || limit > MAX_PAGE || (cursor !== null && !isId(cursor))) return invalid('invalid page parameters');
  const rows = (await ctx.db.prepare(`SELECT i.id,i.family_id,f.parent_name AS family_name,i.status,i.currency,i.total,i.period_start,i.period_end FROM invoices i JOIN families f ON f.id=i.family_id
    WHERE i.deleted_at IS NULL AND i.status IN ('open','partial','paid') AND EXISTS(${MANAGED.replace(/\?1/g, 'i.id')}) AND EXISTS(${LIVE_FAMILY_SQL.replace(/\?1/g, 'i.family_id')}) AND (?1 IS NULL OR i.id<?1)
    ORDER BY i.id DESC LIMIT ?2`).bind(cursor, limit + 1).all<{ id: string; family_id: string; family_name: string | null; status: string; currency: Currency; total: number; period_start: string; period_end: string }>()).results;
  const shown = rows.slice(0, limit), balances = new Map((await invoiceRows(ctx.db, shown.map((r) => r.id))).map((r) => [r.id, r]));
  let reasons: { code: string; label: string }[] | null = null;
  try { reasons = (await readCreditReasons(ctx.db)).codes.map((c) => ({ code: c, label: REASON_LABELS[c] ?? c })); } catch (e) { if (!(e instanceof ApiError)) throw e; }
  const day = cairoToday(ctx.now), todayOpen = !await isPeriodLocked(ctx.db, day), creditSource = await sourceActive(ctx.db, 'credit_note'), voidSource = await sourceActive(ctx.db, 'journal_reversal');
  const out = [];
  for (const r of shown) {
    const b = balances.get(r.id), prior = (await ctx.db.prepare(CREDITED).bind(r.id).first<{ amount: number }>())?.amount ?? null;
    const creditable = b && prior !== null && Number.isSafeInteger(prior) && prior >= 0 && prior <= b.total ? b.total - prior : null;
    const original = await ctx.db.prepare(ORIGINAL_SQL).bind(r.id).first<{ posting_date: string }>();
    const voidOk = r.status === 'open' && voidSource && todayOpen && !!original && !await isPeriodLocked(ctx.db, original.posting_date)
      && !!await ctx.db.prepare(UNPAID).bind(r.id, r.family_id).first() && !!await ctx.db.prepare(NO_CREDIT_DEPENDENCY).bind(r.id).first();
    const creditOk = creditable !== null && creditable > 0 && creditSource && todayOpen && reasons !== null && !await ctx.db.prepare(REFUNDED).bind(r.id).first();
    out.push({ id: r.id, family_id: r.family_id, family_name: r.family_name ?? null, status: r.status, currency: r.currency ?? null, total: Number.isSafeInteger(r.total) ? r.total : null, period_start: r.period_start, period_end: r.period_end,
      draft_id: await managedDraft(ctx.db, r.id), void_allowed: voidOk, credit_allowed: creditOk, creditable_amount: creditable });
  }
  return { rows: out, next_cursor: rows.length > limit ? shown[shown.length - 1]!.id : null, credit_reasons: reasons };
}

// ── CN-02 ──
function minorParam(v: string | undefined) { if (v === undefined || !/^[1-9][0-9]{0,15}$/.test(v) || !Number.isSafeInteger(Number(v))) return invalid('amount must be positive integer minor units'); return Number(v); }
function currencyParam(v: string | undefined): Currency { if (v !== 'USD' && v !== 'EGP') return invalid('explicit supported currency required'); return v; }
export async function preview(ctx: Ctx, secret: string | undefined, invoiceId: string, q: Record<string, string[] | undefined>) {
  const op = q.operation?.[0], one = (k: string) => q[k]?.[0];
  if (op === 'void') {
    if (Object.keys(q).some((k) => !['operation', 'amount', 'currency', 'reason_code', 'draft_id'].includes(k))) return invalid('invalid query parameters');
    const draftId = one('draft_id');if (!isId(draftId)) return invalid('draft_id required');
    const amount = minorParam(one('amount')), cur = currencyParam(one('currency')), s = await voidSnapshot(ctx, invoiceId, draftId, one('reason_code'));
    if (s.preview.amount !== amount || s.preview.currency !== cur) return conflict('void covers the full invoice amount only');
    return { ...s.preview, preview_token: await issueToken(secret, { v: 1, op, a: actorOf(ctx), inv: invoiceId, dr: draftId, nt: null, iat: ctx.now.getTime(), d: s.digest, dbt: null, cr: null }) };
  }
  if (op === 'credit') {
    if (Object.keys(q).some((k) => !['operation', 'amount', 'currency', 'reason_code', 'draft_id', 'credit_note_id'].includes(k))) return invalid('invalid query parameters');
    const noteId = one('credit_note_id') ?? null, draftId = one('draft_id') ?? null;
    if ((noteId !== null && !isId(noteId)) || (draftId !== null && !isId(draftId))) return invalid('invalid id parameter');
    const s = await creditSnapshot(ctx, invoiceId, minorParam(one('amount')), currencyParam(one('currency')), one('reason_code'), noteId);
    if (draftId !== null && draftId !== s.preview.draft_id) return conflict('draft does not match invoice');
    return { ...s.preview, preview_token: await issueToken(secret, { v: 1, op, a: actorOf(ctx), inv: invoiceId, dr: null, nt: noteId, iat: ctx.now.getTime(), d: s.digest, dbt: s.preview.debt_reduction, cr: s.preview.credit_amount }) };
  }
  return invalid('operation must be void or credit');
}

// ── CN-03 void with durable request row (migration 0064) appended to the service's own batch ──
const voidRequest = (db: D1Database, key: string) => db.prepare('SELECT draft_id,invoice_id,request_hash,created_by FROM invoice_draft_void_requests WHERE key_hash=?1').bind(key).first<{ draft_id: string; invoice_id: string; request_hash: string; created_by: string }>();
async function voidReplay(ctx: Ctx, key: string, hash: string) {
  const r = await voidRequest(ctx.db, key);if (!r) return null;
  if (r.request_hash !== hash || r.created_by !== ctx.tx.actor) return conflict('invoice void replay differs');
  return { invoice_id: r.invoice_id, draft_id: null };
}
/** Tx view whose commit() first appends one extra write: lets a request row join the service's batch without bypassing its fresh-Tx check. */
function withCommitWrite(tx: Tx, sql: string, args: unknown[], audit: Parameters<Tx['run']>[2]): Tx {
  let added = false;
  return new Proxy(tx, { get(t, k) {
    if (k === 'commit') return () => { if (!added) { added = true;t.run(sql, args, audit); } return t.commit(); };
    const v = Reflect.get(t, k, t); return typeof v === 'function' ? v.bind(t) : v;
  } });
}
async function liveDraftRow(ctx: Ctx, id: string): Promise<DraftRow> {
  const d = await draftRow(ctx.db, id);if (!d || !await ctx.db.prepare(LIVE_FAMILY_SQL).bind(d.family_id).first()) return notFound('draft unavailable');return d;
}
export async function voidInvoice(ctx: Ctx, secret: string | undefined, draftId: string, input: unknown) {
  const v = only(body(input), ['reason_code', 'preview_token', 'idempotency_key']), key = await correctionKey('invoice_void', v.idempotency_key), why = voidReason(v.reason_code);
  const hash = await sha256(JSON.stringify([draftId, why])), d = await liveDraftRow(ctx, draftId);
  const old = await voidReplay(ctx, key, hash);if (old) return old;
  if (d.status !== 'confirmed' || !d.invoice_id) return conflict('invoice void unavailable');
  const t = await readToken(secret, v.preview_token, ctx.now, { op: 'void', a: actorOf(ctx), inv: d.invoice_id, dr: draftId, nt: null });
  const s = await voidSnapshot(ctx, d.invoice_id, draftId, why);
  if (s.digest !== t.d) return conflict('preview changed; preview again');
  pin(ctx.tx, s.pins);
  const tx = withCommitWrite(ctx.tx, 'INSERT INTO invoice_draft_void_requests(key_hash,draft_id,invoice_id,request_hash,created_by,created_at) VALUES(?1,?2,?3,?4,?5,?6)', [key, draftId, d.invoice_id, hash, ctx.tx.actor, ctx.now.toISOString()],
    { entity: 'invoice_draft_void_requests', entityId: draftId, action: 'create', after: { draft_id: draftId, invoice_id: d.invoice_id } });
  try { const r = await voidConfirmedInvoice({ ...ctx, tx }, { draft_id: draftId, reason_code: why });return { invoice_id: r.invoice_id, draft_id: null }; }
  catch (e) { if (!(e instanceof ApiError && e.code === 'conflict')) throw e; const w = await voidReplay(ctx, key, hash);if (w) return w;throw e; }
}

// ── CN-04..07 ──
export async function createNote(ctx: Ctx, input: unknown) {
  const v = only(body(input), ['invoice_id', 'amount', 'currency', 'reason_code', 'idempotency_key']);
  if (!isId(v.invoice_id)) return invalid('invoice_id must be a ULID');
  await liveInvoice(ctx.db, v.invoice_id);
  return { credit_note_id: (await createCreditNote(ctx, v)).credit_note_id };
}
async function liveNote(ctx: Ctx, id: string) {
  const n = await ctx.db.prepare('SELECT invoice_id FROM credit_notes WHERE id=?1').bind(id).first<{ invoice_id: string }>();
  if (!n) return notFound('credit note unavailable');
  const i = await liveInvoice(ctx.db, n.invoice_id);
  return { note: await readCreditNote(ctx, id), invoice: i };
}
export async function readNote(ctx: Ctx, id: string) {
  const { note: n } = await liveNote(ctx, id);
  return { id: n.id, invoice_id: n.invoice_id, currency: n.currency, amount: n.amount, reason_code: n.reason_code, status: n.status, version: n.version, debt_reduction: n.debt_reduction, credit_amount: n.credit_amount, journal_id: n.journal_id ?? null };
}
export async function confirmNote(ctx: Ctx, secret: string | undefined, id: string, input: unknown) {
  const v = only(body(input), ['preview_token']), { note: n, invoice } = await liveNote(ctx, id);
  const t = await readToken(secret, v.preview_token, ctx.now, { op: 'credit', a: actorOf(ctx), inv: n.invoice_id, dr: null, nt: id });
  if (n.status === 'confirmed') {
    if (n.debt_reduction !== t.dbt || n.credit_amount !== t.cr) return conflict('confirmed split differs from the reviewed preview');
    return { credit_note_id: n.id, debt_reduction: n.debt_reduction, credit_amount: n.credit_amount, journal_id: n.journal_id };
  }
  const s = await creditSnapshot(ctx, n.invoice_id, n.amount, n.currency, n.reason_code, id);
  if (s.digest !== t.d) return conflict('preview changed; preview again');
  pin(ctx.tx, s.pins);ctx.tx.assert(LIVE_FAMILY_SQL, [invoice.family_id]);
  const r = await confirmCreditNote(ctx, id);
  return { credit_note_id: r.credit_note_id, debt_reduction: r.debt_reduction, credit_amount: r.credit_amount, journal_id: r.journal_id };
}
export async function cancelNote(ctx: Ctx, id: string, input: unknown) {
  only(body(input), []);
  const { invoice } = await liveNote(ctx, id);ctx.tx.assert(LIVE_FAMILY_SQL, [invoice.family_id]);
  return { credit_note_id: (await cancelCreditNote(ctx, id)).credit_note_id };
}
