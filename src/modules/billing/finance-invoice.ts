// Sales invoice routes INV-01..06 (docs/CLAUDE-CODE-API-REQUESTS.md §3). Pilot only, owner unconfirmed; fictional data in tests.
// Thin adapters over invoice-drafts/invoice-lifecycle: no SQL money logic here, no issueInvoice, no generic journal posting.
import { ApiError } from '../../contracts/api';
import type { Ctx } from './service';
import { LIVE_FAMILY_SQL } from './queries';
import { conflict, sha256 } from './validation';
import { correctionKey } from './correction-common';
import { ledgerAuth, guardActor } from './ledger-common';
import { draftRow, draftLines, discountPolicy, normalizeDraft, stageDraft, commitDraft, reviseInvoiceDraft, cancelInvoiceDraft, type DraftFacts, type DraftRow } from './invoice-drafts';
import { confirmInvoiceDraft } from './invoice-lifecycle';
import { body, bindId, notFound, readShim } from './finance-auth';

const actorArgs = (ctx: Ctx) => { const p = ctx.auth.principal; if (p.kind !== 'user') throw new ApiError('forbidden', 'ledger administration required'); return [p.userId, p.role]; };
export async function invoicePolicy(ctx: Ctx) {
  const p = await discountPolicy(readShim(ctx), actorArgs(ctx));
  return { actor_role: p.actor_role, cap_bps: p.cap_bps, standard_cap_bps: p.standard_cap_bps };
}
/** Scoped missing = 404 without revealing whether a non-live family's draft exists. */
async function liveDraft(ctx: Ctx, id: string): Promise<DraftRow> {
  const d = await draftRow(ctx.db, id);
  if (!d || !await ctx.db.prepare(LIVE_FAMILY_SQL).bind(d.family_id).first()) return notFound('draft unavailable');
  return d;
}
export async function readDraftView(ctx: Ctx, id: string) {
  const d = await liveDraft(ctx, id), lines = await draftLines(ctx.db, id);
  return {
    id: d.id, status: d.status, version: d.version, invoice_id: d.invoice_id ?? null, standard_cap_bps: d.standard_cap_bps ?? null, owner_override: d.owner_override ?? null,
    family_id: d.family_id, period_start: d.period_start, period_end: d.period_end, due_date: d.due_date, currency: d.currency,
    subtotal: d.subtotal, discount_mode: d.discount_mode, discount_value: d.discount_value, invoice_discount: d.invoice_discount, discount_total: d.discount_total, total: d.total, cap_bps: d.cap_bps,
    lines: lines.map((l) => ({ subscription_id: l.subscription_id, currency: l.currency, amount: l.amount, discount_mode: l.discount_mode, discount_value: l.discount_value, line_discount: l.line_discount, invoice_discount: l.invoice_discount })),
  };
}
const fingerprint = (f: DraftFacts) => sha256(JSON.stringify([f.family_id, f.period_start, f.period_end, f.due_date, f.currency, f.discount_mode, f.discount_value, f.lines.map((l) => [l.subscription_id, l.currency, l.amount, l.discount_mode, l.discount_value])]));
const requestByKey = (db: D1Database, key: string) => db.prepare('SELECT draft_id,request_hash,created_by FROM invoice_draft_requests WHERE key_hash=?1').bind(key).first<{ draft_id: string; request_hash: string; created_by: string }>();
async function replay(ctx: Ctx, key: string, hash: string) {
  const old = await requestByKey(ctx.db, key); if (!old) return null;
  if (old.request_hash !== hash || old.created_by !== ctx.tx.actor) return conflict('invoice draft replay differs');
  return { draft_id: old.draft_id };
}
/** INV-02 with a durable UUIDv4 request key (addendum 2): key hash + normalized facts hash + actor; draft/history/request row in one batch. */
export async function createDraftIdempotent(ctx: Ctx, input: unknown) {
  const { idempotency_key, ...draft } = body(input), key = await correctionKey('invoice_draft', idempotency_key);
  // Fingerprint independent of the live cap so a replay after a cap change still resolves to the original acknowledgement.
  const hash = await fingerprint(normalizeDraft(draft, 10000));
  const old = await replay(ctx, key, hash); if (old) return old;
  const actor = await ledgerAuth(ctx), policy = await discountPolicy(ctx, actor), facts = normalizeDraft(draft, policy.cap_bps);
  guardActor(ctx, actor);
  const r = await stageDraft(ctx, facts, policy);
  ctx.tx.run('INSERT INTO invoice_draft_requests(key_hash,draft_id,request_hash,created_by,created_at) VALUES(?1,?2,?3,?4,?5)', [key, r.draft_id, hash, ctx.tx.actor, ctx.now.toISOString()],
    { entity: 'invoice_draft_requests', entityId: r.draft_id, action: 'create', after: { draft_id: r.draft_id } });
  try { await commitDraft(ctx); } catch (e) {
    if (!(e instanceof ApiError && e.code === 'conflict')) throw e;
    const winner = await replay(ctx, key, hash); if (winner) { await ledgerAuth(ctx); return winner; }
    throw e;
  }
  return { draft_id: r.draft_id };
}
export async function reviseDraft(ctx: Ctx, id: string, input: unknown) {
  await liveDraft(ctx, id);
  return { draft_id: (await reviseInvoiceDraft(ctx, bindId(body(input), 'draft_id', id, false))).draft_id };
}
export async function cancelDraft(ctx: Ctx, id: string, input: unknown) {
  await liveDraft(ctx, id);
  return { draft_id: (await cancelInvoiceDraft(ctx, bindId(body(input), 'draft_id', id, false))).draft_id };
}
/** INV-06: confirmInvoiceDraft only. Admin may never confirm an owner-override draft (null metadata fails closed), even if the cap was raised. */
export async function confirmDraft(ctx: Ctx, id: string, input: unknown) {
  const v = bindId(body(input), 'draft_id', id, false), d = await liveDraft(ctx, id), role = actorArgs(ctx)[1];
  if (d.status === 'draft' && role !== 'owner' && d.owner_override !== 0) throw new ApiError('forbidden', 'owner override confirmation required');
  return { invoice_id: (await confirmInvoiceDraft(ctx, v)).invoice_id };
}
