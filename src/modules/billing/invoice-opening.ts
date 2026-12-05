// الافتتاحي لكل فاتورة قبل تاريخ الانتقال (قرار أحمد 5 ديسمبر 2026): المتبقي على الفاتورة في 2026-12-01،
// مدين 1040 «مدينو الرسوم الدراسية (الأسر)» / دائن 3010 «رأس المال الافتتاحي». مديونية اتسددت قبل الانتقال مش مديونية.
// منع التكرار في الداتابيز: invoice_opening_balances مفتاحها الأساسي invoice_id، والقيد بيتسجل في نفس الـtransaction.
import type { Currency } from '../../contracts/types';
import { invalid, conflict, isId } from './validation';
import type { Ctx } from './service';
import { fields, ledgerAuth, guardActor, ledgerConflict } from './ledger-common';
import { stageJournal } from './ledger-posting';
import { OPENING_DATE } from './ledger-treasury';

const line = (account_id: string, currency: Currency, debit: number, credit: number) =>
  ({ account_id, category_version_id: null, currency, debit, credit, reverses_line_id: null });

/** المتبقي في تاريخ الانتقال: الإجمالي − تخصيصات دفعاتها اترحّلت قبله − تخفيضات إشعارات دائنة مرحّلة قبله − رصيد مطبّق مرحّل قبله. */
const REMAINING_AT_OPENING = `SELECT i.id,i.family_id,i.currency,
  i.total
  - COALESCE((SELECT SUM(a.amount) FROM payment_allocations a JOIN payments p ON p.id=a.payment_id
      WHERE a.invoice_id=i.id AND a.deleted_at IS NULL
        AND (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type='payment' AND j.source_id=p.id AND j.status='posted') < ?1),0)
  - COALESCE((SELECT SUM(h.debt_reduction) FROM credit_notes n
      JOIN credit_note_history h ON h.note_id=n.id AND h.version=(SELECT MAX(x.version) FROM credit_note_history x WHERE x.note_id=n.id)
      WHERE n.invoice_id=i.id AND h.status='confirmed'
        AND (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_id=n.id AND j.status='posted') < ?1),0)
  - COALESCE((SELECT SUM(ca.amount) FROM credit_applications ca
      WHERE ca.invoice_id=i.id
        AND (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_id=ca.id AND j.status='posted') < ?1),0)
  AS remaining
FROM invoices i
WHERE i.deleted_at IS NULL AND i.status <> 'void'
  AND (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type='invoice' AND j.source_id=i.id AND j.posting_kind='issue' AND j.status='posted') < ?1`;

/** سجل الافتتاحيات المسجلة — قراءة للمالك والمحاسب. */
export async function listInvoiceOpeningBalances(ctx: Ctx) {
  await ledgerAuth(ctx);
  const rows = (await ctx.db.prepare(
    'SELECT invoice_id,family_id,currency,amount,journal_id,posting_date,created_at,created_by FROM invoice_opening_balances ORDER BY created_at DESC LIMIT 200',
  ).all()).results;
  return { opening_date: OPENING_DATE, rows };
}

/** يسجّل افتتاحي فاتورة واحدة. تكرار النداء بيرجّع نفس القيد (replay) مش قيد جديد. */
export async function postInvoiceOpeningBalance(ctx: Ctx, input: unknown) {
  const args = await ledgerAuth(ctx, true); // المالك بس
  const v = fields(input, ['invoice_id']);
  if (!isId(v.invoice_id)) return invalid('invoice_id must be a ULID');
  const invoiceId = v.invoice_id as string;
  const done = await ctx.db.prepare('SELECT amount,currency,journal_id FROM invoice_opening_balances WHERE invoice_id=?1')
    .bind(invoiceId).first<{ amount: number; currency: Currency; journal_id: string }>();
  if (done) return { journal_id: done.journal_id || null, amount: done.amount, currency: done.currency, already: true };
  if (!await ctx.db.prepare('SELECT 1 FROM financial_source_types WHERE code=?1 AND active=1').bind('opening_balance').first())
    return conflict('الرصيد الافتتاحي متوقف من مصادر اليومية.', 'ledger_source_switched_off');
  const row = await ctx.db.prepare(REMAINING_AT_OPENING + ' AND i.id=?2').bind(OPENING_DATE, invoiceId)
    .first<{ id: string; family_id: string; currency: Currency; remaining: number }>();
  if (!row) return conflict('الفاتورة مش موجودة، أو لسه بتتصدر في تاريخ الانتقال أو بعده. راجع رقم الفاتورة وتاريخها وجرّب تاني.', 'invalid_state');
  const amount = row.remaining;
  if (!Number.isSafeInteger(amount) || amount < 0) return conflict('المتبقي على الفاتورة في تاريخ الانتقال مش رقم صالح.', 'invalid_state');
  guardActor(ctx, args);
  const at = ctx.now.toISOString(), actor = ctx.tx.actor;
  const record = () => ctx.tx.run(
    'INSERT INTO invoice_opening_balances(invoice_id,family_id,currency,amount,journal_id,posting_date,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)',
    [invoiceId, row.family_id, row.currency, amount, '', OPENING_DATE, at, actor],
    { entity: 'invoice_opening_balances', entityId: invoiceId, action: 'create', after: { amount, currency: row.currency } },
  );
  // فاتورة اتسددت بالكامل قبل الانتقال: مفيش قيد، بس بنسجلها عشان منحاولش تاني.
  if (amount === 0) { record(); await ctx.tx.commit(); return { journal_id: null, amount: 0, currency: row.currency, already: false }; }
  const r = await stageJournal(ctx, {
    source_type: 'opening_balance', source_id: invoiceId, posting_kind: 'opening', posting_date: OPENING_DATE,
    currency: row.currency, reversal_of: null,
    lines: [line('la_receivable', row.currency, amount, 0), line('la_opening_equity', row.currency, 0, amount)],
  });
  // القيد والصف في نفس الـcommit: لو الصف اتمنع (تكرار) القيد كله بيرجع.
  ctx.tx.run(
    'INSERT INTO invoice_opening_balances(invoice_id,family_id,currency,amount,journal_id,posting_date,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)',
    [invoiceId, row.family_id, row.currency, amount, r.journal_id, OPENING_DATE, at, actor],
    { entity: 'invoice_opening_balances', entityId: invoiceId, action: 'create', after: { amount, currency: row.currency, journal_id: r.journal_id } },
  );
  try { await ctx.tx.commit(); } catch (e) {
    if (!ledgerConflict(e)) throw e;
    const winner = await ctx.db.prepare('SELECT amount,currency,journal_id FROM invoice_opening_balances WHERE invoice_id=?1').bind(invoiceId)
      .first<{ amount: number; currency: Currency; journal_id: string }>();
    if (winner) return { journal_id: winner.journal_id || null, amount: winner.amount, currency: winner.currency, already: true };
    return conflict('الافتتاحي اتسجل من طلب تاني في نفس اللحظة.', 'record_changed');
  }
  return { journal_id: r.journal_id, amount, currency: row.currency, already: false };
}
