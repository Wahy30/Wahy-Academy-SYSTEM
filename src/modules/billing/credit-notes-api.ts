// Ahmed 1 Dec 2026 (QA-I15, option A): refunds on a confirmed invoice go through a credit note and its credit lot.
// HTTP adapters only: gate C (owner/admin with the full finance grant set) → strict input → the existing services,
// which re-check everything (ledgerAuth, distinct confirmer, reconciled cash, ledger source, period locks).
import type { RouteHandler } from '../../contracts/module';
import { CURRENCIES, type Currency } from '../../contracts/types';
import { financeCtx, noQuery, notFound, pathId, readShim } from './finance-auth';
import { cancelCreditNote, confirmCreditNote, createCreditNote, creditReasonCodes, readCreditNote, readFamilyCredit } from './credit-notes';
import { applyCredit } from './credit-applications';
import { LIVE_FAMILY_SQL } from './queries';
import { invalid, readJson } from './validation';
import { isCreditNoteNumberRace } from './correction-common';
import { ApiError } from '../../contracts/api';

const SETTLED = "(COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id)),0)+COALESCE((SELECT SUM(h.debt_reduction) FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed'),0)+COALESCE((SELECT SUM(a.amount) FROM credit_applications a WHERE a.invoice_id=i.id),0))";
const NOTES = "SELECT n.id,n.reference,n.amount,n.currency,n.reason_code,n.created_at,n.created_by,h.status,h.debt_reduction,h.credit_amount FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id AND h.version=(SELECT MAX(x.version) FROM credit_note_history x WHERE x.note_id=n.id) WHERE n.invoice_id=?1 ORDER BY n.created_at,n.id LIMIT 50";
const empty = async (c: Parameters<RouteHandler>[0]) => { const v = await readJson(c.req.raw); if (v && typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length) return; return invalid('no body fields allowed'); };

/** One invoice's credit position: is it confirmed (managed), what is already credited, its notes, and the allowed reasons. */
export const invoiceCredit: RouteHandler = async (c) => {
  const ctx = readShim(await financeCtx(c, 'C')); noQuery(c); const id = pathId(c);
  const i = await ctx.db.prepare(`SELECT i.id,i.family_id,i.currency,i.total,i.status,i.reference,${SETTLED} AS settled,
      EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=i.id AND h.status='confirmed' AND NOT EXISTS(SELECT 1 FROM invoice_draft_history x WHERE x.draft_id=h.draft_id AND x.version=3)) AS managed
    FROM invoices i WHERE i.id=?1 AND i.deleted_at IS NULL AND EXISTS (${LIVE_FAMILY_SQL.replace('?1', 'i.family_id')})`).bind(id)
    .first<{ id: string; family_id: string; currency: Currency; total: number; status: string; reference: string | null; settled: number; managed: number }>();
  if (!i) return notFound('invoice unavailable');
  const notes = (await ctx.db.prepare(NOTES).bind(id).all<{ id: string; amount: number; status: string }>()).results;
  const credited = notes.filter((n) => n.status === 'confirmed').reduce((a, n) => a + n.amount, 0);
  return c.json({ invoice: { ...i, managed: i.managed === 1 }, credited, creditable: Math.max(i.total - credited, 0), notes, reasons: await creditReasonCodes(ctx.db) });
};
export const createCreditNoteRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'C'); noQuery(c); return c.json(await createCreditNote(ctx, await readJson(c.req.raw))); };
/** تطبيق رصيد الأسرة على فاتورة (صفحة الفاتورة، التصميم #18): نفس خدمة applyCredit بحراسها — قراءة الرصيد من اللوت وحد المتبقي. */
export const applyCreditRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'C'); noQuery(c); return c.json(await applyCredit(ctx, await readJson(c.req.raw))); };
// 0140: نفس نمط إعادة المحاولة بتاع إصدار الفاتورة عند تعارض الفهرس الفريد على رقم الإشعار.
export const confirmCreditNoteRoute: RouteHandler = async (c) => {
  noQuery(c); const id = pathId(c); await empty(c);
  for (let attempt = 0; ; attempt++) {
    const ctx = await financeCtx(c, 'CN');
    try { return c.json(await confirmCreditNote(ctx, id)); }
    catch (e) { if (!isCreditNoteNumberRace(e)) throw e; if (attempt < 2) { ctx.tx.resetAfterFailedCommit?.(); continue; } throw new ApiError('conflict', 'credit confirmation changed', 'record_changed'); }
  }
};
export const cancelCreditNoteRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'C'); noQuery(c); const id = pathId(c); await empty(c); return c.json(await cancelCreditNote(ctx, id)); };
/** Spendable credit lots of a family, each with the invoice of the credit note it came from (needed for a linked refund). */
// 7 ديسمبر 2026 (ميوس): GET /billing/credit-notes/:id — نفس عيلة عكس الدفعة: سجل بيتكتب ومفيش مسار يقراه.
export const readCreditNoteRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'IR'); noQuery(c); return c.json(await readCreditNote(ctx, pathId(c))); };

export const familyCredit: RouteHandler = async (c) => {
  const ctx = readShim(await financeCtx(c, 'C')), q = noQuery(c, ['currency']), id = pathId(c), cur = q.currency?.[0];
  if (!(CURRENCIES as readonly string[]).includes(cur as string)) return invalid('explicit supported currency required');
  const credit = await readFamilyCredit(ctx, { family_id: id, currency: cur });
  const ids = credit.lots.filter((l) => l.source_type === 'credit_note').map((l) => l.source_id);
  const invoiceOf = new Map((await ctx.db.prepare('SELECT n.id,n.invoice_id,i.reference AS reference FROM credit_notes n LEFT JOIN invoices i ON i.id=n.invoice_id WHERE n.id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(ids)).all<{ id: string; invoice_id: string; reference: string | null }>()).results.map((r) => [r.id, r]));
  const rids = credit.lots.filter((l) => l.source_type === 'payment_reversal').map((l) => l.source_id);
  const paymentOf = new Map((await ctx.db.prepare('SELECT id,payment_id FROM payment_reversals WHERE id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(rids)).all<{ id: string; payment_id: string }>()).results.map((r) => [r.id, r.payment_id]));
  // مرجع الفاتورة المخزن (0137): شاشة التصحيحات بتعرض نفس رقم باقي الشاشات بدل اقتطاع من المعرف.
  return c.json({ ...credit, lots: credit.lots.map((l) => { const ref = l.source_type === 'credit_note' ? invoiceOf.get(l.source_id)?.reference ?? null : null; if (l.source_type === 'credit_note' && invoiceOf.get(l.source_id)?.invoice_id && ref === null) console.error('posted invoice without stored reference', JSON.stringify({ invoice_id: invoiceOf.get(l.source_id)!.invoice_id })); return { ...l, invoice_id: l.source_type === 'credit_note' ? invoiceOf.get(l.source_id)?.invoice_id ?? null : null, reference: ref, payment_id: l.source_type === 'payment_reversal' ? paymentOf.get(l.source_id) ?? null : null }; }) });
};
