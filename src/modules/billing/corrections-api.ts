// Ahmed 29 Nov 2026: screens for overdue invoices, payment reversals and refunds. HTTP adapters only:
// gate C (owner/admin with the full finance grant set) → strict input → the existing services, which re-check everything.
import type { RouteHandler } from '../../contracts/module';
import { paymentReversedSql } from './queries';
import { CURRENCIES, type Currency } from '../../contracts/types';
import { addDays, cairoToday } from '../../shared/time';
import { financeCtx, financeReadCtx, noQuery, pathId, readShim } from './finance-auth';
import { readOverdueSettings } from './overdue-planner';
import { emitOverdueInvoices } from './overdue-service';
import { reversePayment, readPaymentReversal } from './payment-reversals';
import { cancelRefund, cancelRefundApproval, createRefundApproval, recordRefund, REFUND_ENABLE_KEY } from './refunds';
import { LIVE_FAMILY_SQL } from './queries';
import { invalid, readJson } from './validation';

const ALLOCATED = "(COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=a.payment_id)),0)+COALESCE((SELECT SUM(h.debt_reduction) FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed'),0)+COALESCE((SELECT SUM(a.amount) FROM credit_applications a WHERE a.invoice_id=i.id),0))";
const currencyOf = (v: unknown): Currency => (CURRENCIES as readonly string[]).includes(v as string) ? v as Currency : invalid('explicit supported currency required');

/** Open or partial invoices past due + grace (Cairo day), oldest first, bounded. Read only. */
export const overdueList: RouteHandler = async (c) => {
  const ctx = await financeCtx(c, 'C'), q = noQuery(c, ['currency']), currency = currencyOf(q.currency?.[0]);
  const grace = (await readOverdueSettings(ctx.db))['finance.overdue_grace_days'], cutoff = addDays(cairoToday(ctx.now), -grace);
  const { results } = await ctx.db.prepare(`SELECT i.id,i.family_id,i.reference,i.due_date,i.total,i.currency,i.status,${ALLOCATED} AS allocated,
      EXISTS(SELECT 1 FROM events e WHERE e.name='invoice.overdue' AND json_extract(e.payload_json,'$.invoiceId')=i.id) AS marked
    FROM invoices i WHERE i.currency=?1 AND i.due_date<?2 AND i.deleted_at IS NULL AND i.status IN ('open','partial')
      AND EXISTS (${LIVE_FAMILY_SQL.replace('?1', 'i.family_id')}) ORDER BY i.due_date,i.id LIMIT 200`).bind(currency, cutoff)
    .all<{ id: string; family_id: string; reference: string | null; due_date: string; total: number; currency: Currency; status: string; allocated: number; marked: number }>();
  // م214: العدد والمتبقي من تجميع SQL على المجموعة كلها (مش على أول ٢٠٠ صف). truncated لو الصفوف المعروضة أقل من الإجمالي.
  const agg = await ctx.db.prepare(`SELECT COUNT(*) AS n,COALESCE(SUM(i.total-${ALLOCATED}),0) AS bal,COALESCE(SUM(CASE WHEN i.total-${ALLOCATED}<0 THEN 1 ELSE 0 END),0) AS bad
    FROM invoices i WHERE i.currency=?1 AND i.due_date<?2 AND i.deleted_at IS NULL AND i.status IN ('open','partial') AND EXISTS (${LIVE_FAMILY_SQL.replace('?1', 'i.family_id')})`).bind(currency, cutoff).first<{ n: number; bal: number; bad: number }>();
  const okAgg = !!agg && Number.isSafeInteger(agg.n) && Number.isSafeInteger(agg.bal) && agg.bad === 0;
  const summary = { count: agg?.n ?? results.length, balance: okAgg ? agg.bal : null, truncated: !!agg && agg.n > results.length };
  // المرجع من العمود بس (رِلي المنسق 7:35 م): فاتورة مرحّلة مرجعها null = خطأ داتا يتسجّل بوضوح، مفيش رقم مخترع من المعرف.
  return c.json({ currency, grace_days: grace, cutoff, summary, invoices: results.map((r) => { if (r.reference === null) console.error('posted invoice without stored reference', JSON.stringify({ invoice_id: r.id })); return { ...r, balance: r.total - r.allocated, marked: r.marked === 1 }; }) });
};
/** Records invoice.overdue for the next bounded batch (the tasks module opens the follow-up). */
export const overdueEmit: RouteHandler = async (c) => {
  const ctx = await financeCtx(c, 'C'); noQuery(c);
  const v = await readJson(c.req.raw) as Record<string, unknown>;
  if (!v || typeof v !== 'object' || Object.keys(v).some((k) => k !== 'currency')) return invalid('invalid overdue fields');
  return c.json(await emitOverdueInvoices(ctx, currencyOf(v.currency)));
};
/** Live allocations of one payment, so the screens can build an exact refund split. */
async function allocationsPayload(ctx: Awaited<ReturnType<typeof financeReadCtx>>, id: string) {
  const p = await ctx.db.prepare(`SELECT p.id,p.family_id,p.amount,p.currency,p.paid_at,p.kind,
      ${paymentReversedSql('p.id')} AS reversed,
      COALESCE((SELECT SUM(amount) FROM refunds WHERE payment_id=p.id AND (NOT EXISTS(SELECT 1 FROM refund_cancellation_receipts c WHERE c.refund_id=refunds.id) OR (refunds.credit_lot_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM credit_lot_restores z WHERE z.refund_id=refunds.id)))),0) AS refunded
    FROM payments p WHERE p.id=?1 AND p.deleted_at IS NULL AND EXISTS (${LIVE_FAMILY_SQL.replace('?1', 'p.family_id')})`).bind(id)
    .first<{ id: string; family_id: string; amount: number; currency: Currency; paid_at: string; kind: string; reversed: number; refunded: number }>();
  if (!p) return null;
  // credit_blocked: الفاتورة عليها إشعار دائن مؤكد أو رصيد مطبّق ← عكس الدفعة مرفوض من الخادم، والزر بيتعطّل بنفس السبب (قرار 4:56 ص).
  const { results } = await ctx.db.prepare(`SELECT a.id,a.invoice_id,a.amount,i.reference AS invoice_reference,i.status AS invoice_status,i.total-(${ALLOCATED}) AS invoice_balance,(EXISTS(SELECT 1 FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed') OR EXISTS(SELECT 1 FROM credit_applications c WHERE c.invoice_id=i.id)) AS credit_blocked FROM payment_allocations a JOIN invoices i ON i.id=a.invoice_id WHERE a.payment_id=?1 AND a.deleted_at IS NULL ORDER BY a.id LIMIT 50`).bind(id).all<{ id: string; invoice_id: string; amount: number; invoice_reference: string | null; invoice_status: string; invoice_balance: number; credit_blocked: number }>();
  for (const r of results) if (r.invoice_reference === null) console.error('posted invoice without stored reference', JSON.stringify({ invoice_id: r.invoice_id }));
  return { payment: { ...p, reversed: p.reversed === 1 }, allocations: results };
}
// قراءة تخصيص دفعة (قرار ٩ ديسمبر ٢٠٢٦، عيب QA R-32): بوابة قراءة (IR = أي دور عنده billing.read بنطاق all)
// مش بوابة الكتابة C. الشاشات اللي بتقراها: التصحيحات (عكس/مرتجع)، صفحة الفاتورة، وقايمة المدفوعات —
// والمحاسب بيشوف الثلاثة. الكتابة نفسها (reversePayment / recordRefund) لسه بتفحص Gate C جواها.
export const paymentAllocations: RouteHandler = async (c) => {
  const ctx = await financeReadCtx(c, 'IR'); noQuery(c);
  const payload = await allocationsPayload(ctx, pathId(c));
  if (!payload) return c.json({ error: { code: 'not_found', message: 'payment unavailable' } }, 404);
  return c.json(payload);
};
// بند 9 (قرار أحمد 4 Dec 2026): خانة عكس الدفعة تقبل رقم الدفعة المقروء PAY/YYYY/NNNNN — الرقم فيه «/» فمينفعش
// يبقى جزء من المسار، فبنقراه من query على مسار مستقل بنفس الصلاحية ونفس الشكل.
export const paymentAllocationsByReference: RouteHandler = async (c) => {
  const ctx = await financeReadCtx(c, 'IR');
  const q = noQuery(c, ['reference']);
  const ref = q['reference']?.[0] ?? '';
  if (!/^(PAY|RPAY)\/\d{4}\/\d{5}$/.test(ref)) return invalid('invalid payment reference');
  const hit = await ctx.db.prepare('SELECT id FROM payments WHERE reference=?1 AND deleted_at IS NULL').bind(ref).first<{ id: string }>();
  if (!hit) return c.json({ error: { code: 'not_found', message: 'payment unavailable' } }, 404);
  const payload = await allocationsPayload(ctx, hit.id);
  if (!payload) return c.json({ error: { code: 'not_found', message: 'payment unavailable' } }, 404);
  return c.json(payload);
};
export const reversePaymentRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'C'); noQuery(c); return c.json(await reversePayment(ctx, await readJson(c.req.raw))); };
/** GET /billing/payment-reversals/:id — قراءة عكس دفعة بالمعرّف. بوابة قراءة (IR): المالك والإدارة والمحاسب.
 *  القراءة مش كتابة: المحاسب بيفتح صفحة الفاتورة وسجلها، فلازم يقدر يقرا العكس اللي ظهر هناك. */
export const paymentReversalRoute: RouteHandler = async (c) => { const ctx = await financeReadCtx(c, 'IR'); noQuery(c); return c.json(await readPaymentReversal(ctx, pathId(c))); };
/** Refunds need two people: an owner/admin approves exact facts for another owner/admin, who then records it with the same one-time code. */
export const refundSetup: RouteHandler = async (c) => {
  const ctx = readShim(await financeCtx(c, 'C')); noQuery(c);
  const p = ctx.auth.principal as { userId: string };
  const enabled = !!await ctx.db.prepare("SELECT 1 FROM settings WHERE key=?1 AND deleted_at IS NULL AND value_json='true'").bind(REFUND_ENABLE_KEY).first();
  const people = (await ctx.db.prepare("SELECT id,name,role FROM users WHERE active=1 AND deleted_at IS NULL AND role IN ('owner','admin') AND id<>?1 ORDER BY name LIMIT 20").bind(p.userId).all<{ id: string; name: string; role: string }>()).results;
  const mine = (await ctx.db.prepare(`SELECT a.id,a.payment_id,a.amount,a.currency,a.reason_code,a.created_at,u.name AS approved_by
      FROM refund_approvals a LEFT JOIN users u ON 'user:'||u.id=a.created_by
      WHERE a.requester_actor=?1 AND NOT EXISTS(SELECT 1 FROM refunds r WHERE r.approval_id=a.id) AND NOT EXISTS(SELECT 1 FROM refund_approval_cancellations x WHERE x.approval_id=a.id) ORDER BY a.created_at DESC LIMIT 20`).bind('user:' + p.userId).all()).results;
  return c.json({ enabled, requesters: people, pending: mine });
};
export const createRefundApprovalRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'C'); noQuery(c); return c.json(await createRefundApproval(ctx, await readJson(c.req.raw))); };
export const cancelRefundApprovalRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'C'); noQuery(c); const b = (await readJson(c.req.raw)) as Record<string, unknown>; return c.json(await cancelRefundApproval(ctx, { ...b, approval_id: c.req.param('id') })); };
export const recordRefundRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'C'); noQuery(c); return c.json(await recordRefund(ctx, await readJson(c.req.raw))); };
// QA-I18: إلغاء مرتجع مسجل — المالك فقط (الخدمة بتقفل)، قيد عكسي مش مسح.
export const cancelRefundRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'C'); noQuery(c); const b = (await readJson(c.req.raw)) as Record<string, unknown>; return c.json(await cancelRefund(ctx, { ...b, refund_id: c.req.param('id') })); };
