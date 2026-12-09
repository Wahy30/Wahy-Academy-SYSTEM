// كشف حساب الأسرة (طلب أحمد 5 ديسمبر 8:30 ص، المجموعة 1): شاشة كاملة فيها الفواتير والدفعات
// والإشعارات الدائنة والمرتجعات والرصيد لكل عملة. قراءة بس، من نفس جداول المحاسبة الموجودة.
import { paymentNotReversedSql, paymentReversedSql } from './queries';
import { REASON_TEXT } from '../../shared/reason-text';
import { ApiError } from '../../contracts/api';
import { LOTS_SQL } from './invoice-page';
import type { Currency } from '../../contracts/types';
import { isUlid } from '../../shared/ulid';
import { FAMILY_AND_MERGED_SQL, familyNameStates } from '../families/queries';
import { requireScope, type Ctx } from './service';

// نفس تعريفات التسوية المستخدمة في قايمة الفواتير (queries.ts): الكاش = تخصيصات مش معكوسة،
// والمُسوّى = كاش + تخفيض دين إشعار دائن مؤكد + رصيد دائن مطبّق.
const CASH = `COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id=i.id AND a.deleted_at IS NULL AND ${paymentNotReversedSql('a.payment_id')}),0)`;
// قرار 7 ديسمبر 2026 (عيب 00239): الإشعار الدائن والرصيد المطبّق منفصلين — مفيش عمود واحد بيسمّي الاتنين «إشعار».
const CREDIT_NOTE = "COALESCE((SELECT SUM(h.debt_reduction) FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id WHERE n.invoice_id=i.id AND h.status='confirmed'),0)";
const CREDIT_APPLIED = "COALESCE((SELECT SUM(a.amount) FROM credit_applications a WHERE a.invoice_id=i.id),0)";
const CREDIT = '(' + CREDIT_NOTE + '+' + CREDIT_APPLIED + ')';
const ALLOCATED = '(' + CASH + '+' + CREDIT + ')';

export interface StatementInvoice {
  id: string; reference: string | null; period_start: string; period_end: string; due_date: string;
  // تاريخ الترحيل = قيد الإصدار المرحّل. الفاتورة بتتحسب في الشهر ده، والفترة حاجة تانية (قرار 5 ديسمبر).
  posted_on: string | null;
  currency: Currency; total: number; status: string; cash: number; credit: number; credit_note_amount?: number; credit_applied_amount?: number; allocated: number; remaining: number;
}
export interface StatementPayment {
  id: string; reference: string | null; paid_at: string; amount: number; currency: Currency; kind: string; reversed: boolean;
  // تاريخ المستند = تاريخ الترحيل المحاسبي (MIN posting_date للقيد المرحّل للحركة)
  posted_on: string | null;
}
export interface StatementCreditNote {
  id: string; reference: string | null; invoice_reference: string | null; created_at: string;
  amount: number; currency: Currency; status: string; debt_reduction: number; credit_amount: number;
  posted_on: string | null;
}
export interface StatementRefund {
  id: string; payment_reference: string | null; created_at: string; amount: number; currency: Currency; reason_code: string;
  posted_on: string | null;
}
// عكس الدفعة حركة مستقلة (قرار أحمد 5 ديسمبر): التخصيصات بتاعت الدفعة المعكوسة مستثناة أصلًا من CASH،
// فالعكس بيتعرض كسطر حركة ومابيتخصمش تاني من المتبقي.
export interface StatementReversal {
  id: string; payment_reference: string | null; created_at: string; amount: number; currency: Currency;
  mode: string; reason_code: string; reversal_reason: string | null;
  posted_on: string | null;
}
// ٠٢٠٧ (٩ ديسمبر ٢٠٢٦، قرار المالك): سطر اشتراك في الكشف — الباقة · الفترة · الرقم.
// كل صف هنا اشتراك واحد (صف واحد في subscriptions)، فالرقم بيحدد الاشتراك بلا لبس.
export interface StatementSubscription {
  id: string; reference: string | null; package_key: string | null; status: string;
  start_date: string; end_date: string | null;
}
export interface StatementTotal {
  // الحساب مقفول: invoiced − paid − credited = remaining بالظبط.
  // المرتجعات (refunds) برة المعادلة: بترجع فلوس للأسرة ومابتغيّرش المتبقي على الفاتورة، وبتتعرض في كارت لوحده.
  // العكس (reversals) كمان برة المعادلة: تخصيصاته متستثناة من paid، فخصمه تاني كان هيخصم المبلغ مرتين.
  // over_allocated = مجموع السالب (فاتورة مخصص لها أكتر من إجماليها). مش بيتخصم من remaining عشان الرقم
  // اللي على الأسرة يفضل صح، وبيتعرض كسطر استثناء لوحده (قرار أحمد 5 ديسمبر: السالب يبان، ميتقصّش).
  currency: Currency; invoiced: number; paid: number; credited: number; remaining: number; refunds: number; reversals: number; over_allocated: number;
}
// سطر استثناء: بيانات متناقضة لازم تبان للمستخدم بدل ما تتقصّ لصفر. المبلغ موجب هنا (قيمة الزيادة).
export interface StatementException {
  code: 'over_allocated_invoice'; invoice_id: string; reference: string | null; amount: number; currency: Currency;
}
export interface FamilyStatement {
  family: { id: string; name: string | null; state: string };
  exceptions: StatementException[];
  invoices: StatementInvoice[];
  payments: StatementPayment[];
  credit_notes: StatementCreditNote[];
  refunds: StatementRefund[];
  reversals: StatementReversal[];
  /** اشتراكات الأسرة كسطور مستقلة (الباقة · الفترة · الرقم) — قراءة بس، مالهاش علاقة بفلتر التواريخ. */
  subscriptions: StatementSubscription[];
  totals: StatementTotal[];
  /** أرصدة الأسرة الدائنة (دائن متاح/محجوز) لكل عملة لوحدها — إضافة بس. */
  balances?: FamilyBalance[];
  /** المدى اللي الكشف اتعرض بيه (تاريخ الترحيل). null = مفيش فلتر. */
  range?: { from: string | null; to: string | null };
  truncated: boolean;
}

const LIMIT = 200;
/** رصيد الأسرة الدائن المتاح — نفس استعلام أرصدة صفحة الفاتورة بالحرف (LOTS_SQL) لكل عملة على حدة،
 *  عشان الرقم اللي في الكشف هو نفسه اللي في كارت رصيد الأسرة على الفاتورة. مفيش جمع بين عملتين. */
export interface FamilyBalance { currency: string; balance: number | null; reserved: number | null; available: number | null }

const DAY = /^\d{4}-\d{2}-\d{2}$/;
// تاريخ حقيقي مش بس شكل: 2026-13-01 بيمرق الـregex، فلازم نرجع نفس اليوم من التقويم.
const isDay = (value: string) => { if (!DAY.test(value)) return false; const d = new Date(value + 'T00:00:00Z'); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value; };
/** تاريخ الترحيل لأي حركة: أول posting_date لقيد مرحّل على نفس الـid (الفواتير ليها قيد الإصدار بالظبط). */
const POSTED_ON = (alias: string) => "(SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_id=" + alias + ".id AND j.status='posted')";

export interface StatementRange { from: string | null; to: string | null }

export async function readFamilyStatement(ctx: Ctx, familyId: string, range: StatementRange = { from: null, to: null }): Promise<FamilyStatement> {
  // WAHY-QA-009 (٩ ديسمبر ٢٠٢٦): الكشف كان بيرجّع ٢٠٠ لأي أسرة لحساب دوره مبيعات، بينما إخوته
  // (/billing/invoices و/billing/payments و/billing/payment-requests) بيرجّعوا ٤٠٣ لنفس الحساب — الحاجز كان في الواجهة بس.
  // الحارس هنا هو حارس الإخوات بالحرف (نفس الدالة ونفس الصلاحية): مفيش صلاحية جديدة ومفيش منطق نطاق مخترع للكشف.
  requireScope(ctx.auth, 'billing.read');
  if (!isUlid(familyId)) throw new ApiError('validation', 'family id must be a ULID', 'field_invalid_format', 'family_id');
  for (const [key, value] of [['from', range.from], ['to', range.to]] as const) {
    if (value !== null && !isDay(value)) throw new ApiError('validation', 'date must be YYYY-MM-DD', 'field_invalid_format', key);
  }
  if (range.from && range.to && range.from > range.to) throw new ApiError('validation', 'from is after to', 'field_invalid_format', 'from');
  const active = !!(range.from || range.to);
  // الفلترة على تاريخ الترحيل مش على تاريخ السداد (قرار أحمد): السطر اللي لسه مش مرحّل مالهاش تاريخ يدخل بيه، فبيختفي وقت الفلتر.
  const between = (expr: string) => {
    if (!active) return '1=1';
    const parts = [expr + ' IS NOT NULL'];
    if (range.from) parts.push(expr + " >= '" + range.from + "'");
    if (range.to) parts.push(expr + " <= '" + range.to + "'");
    return parts.join(' AND ');
  };
  const names = await familyNameStates(ctx.db, [familyId]);
  const fam = names.get(familyId);
  // مجهّلة أو محذوفة ← مش متاحة (نفس قاعدة باقي شاشات الفلوس)؛ مفيش أسرة بالمعرّف ده ← not_found.
  if (!fam || fam.state === 'erased') throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');

  const args = [familyId];
  const invoices = (await ctx.db.prepare(
    `SELECT * FROM (SELECT i.id,i.reference,i.period_start,i.period_end,i.due_date,i.currency,i.total,i.status,
      (SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type='invoice' AND j.source_id=i.id AND j.posting_kind='issue' AND j.status='posted') AS posted_on,
      ${CASH} AS cash,${CREDIT_NOTE} AS credit_note_amount,${CREDIT_APPLIED} AS credit_applied_amount,${CREDIT} AS credit,${ALLOCATED} AS allocated
     FROM invoices i
     WHERE i.family_id IN ${FAMILY_AND_MERGED_SQL} AND i.deleted_at IS NULL
     ORDER BY COALESCE(posted_on,'') DESC, i.period_start DESC, i.id DESC LIMIT ${LIMIT + 1}) WHERE ${between('posted_on')}`,
  ).bind(...args).all<Omit<StatementInvoice, 'remaining'>>()).results;

  const payments = (await ctx.db.prepare(
    `SELECT * FROM (SELECT p.id,p.reference,p.paid_at,p.amount,p.currency,p.kind,${POSTED_ON('p')} AS posted_on,
       ${paymentReversedSql('p.id')} AS reversed
     FROM payments p WHERE p.family_id IN ${FAMILY_AND_MERGED_SQL} AND p.kind='payment' AND p.deleted_at IS NULL
     ORDER BY p.paid_at DESC, p.id DESC LIMIT ${LIMIT + 1}) WHERE ${between('posted_on')}`,
  ).bind(...args).all<Omit<StatementPayment, 'reversed'> & { reversed: number }>()).results;

  const notes = (await ctx.db.prepare(
    `SELECT * FROM (SELECT n.id,n.invoice_id,i.reference AS invoice_reference,h.created_at,n.amount,n.currency,h.status,h.debt_reduction,h.credit_amount,${POSTED_ON('n')} AS posted_on
     FROM credit_notes n
     JOIN credit_note_history h ON h.note_id=n.id AND h.version=(SELECT MAX(x.version) FROM credit_note_history x WHERE x.note_id=n.id)
     JOIN invoices i ON i.id=n.invoice_id
     WHERE i.family_id IN ${FAMILY_AND_MERGED_SQL} AND i.deleted_at IS NULL
     ORDER BY h.created_at DESC, n.id DESC LIMIT ${LIMIT + 1}) WHERE ${between('posted_on')}`,
  ).bind(...args).all<StatementCreditNote & { invoice_id: string }>()).results;

  const refunds = (await ctx.db.prepare(
    `SELECT * FROM (SELECT r.id,p.reference AS payment_reference,r.created_at,r.amount,r.currency,r.reason_code,${POSTED_ON('r')} AS posted_on
     FROM refunds r JOIN payments p ON p.id=r.payment_id
     WHERE p.family_id IN ${FAMILY_AND_MERGED_SQL} AND p.deleted_at IS NULL
     ORDER BY r.created_at DESC, r.id DESC LIMIT ${LIMIT + 1}) WHERE ${between('posted_on')}`,
  ).bind(...args).all<StatementRefund>()).results;

  // العكس المؤكد بس (اللي له إيصال) — نفس شرط ALLOCATED، فالسطور دي بتفسر الفرق في عمود المدفوع.
  const reversals = (await ctx.db.prepare(
    `SELECT * FROM (SELECT v.id,p.reference AS payment_reference,v.created_at,v.amount,v.currency,v.mode,v.reason_code,v.reversal_reason,${POSTED_ON('v')} AS posted_on
     FROM payment_reversals v
     JOIN payment_reversal_receipts s ON s.id=v.id
     JOIN payments p ON p.id=v.payment_id
     WHERE p.family_id IN ${FAMILY_AND_MERGED_SQL} AND p.deleted_at IS NULL
     ORDER BY v.created_at DESC, v.id DESC LIMIT ${LIMIT + 1}) WHERE ${between('posted_on')}`,
  ).bind(...args).all<StatementReversal>()).results;

  // عيب فلوس (5 ديسمبر): الإجماليات كانت بتتحسب من أول 200 صف معروض، فأي أسرة عدّت 200 فاتورة كان
  // «إجمالي المفوتر» و«المتبقي» بيطلعوا أقل من الحقيقة. دلوقتي الإجماليات من استعلام SUM مستقل على كل الأسرة،
  // والـLIMIT للعرض بس. نفس تعريفات CASH/CREDIT/ALLOCATED بالحرف — مفيش تعريف تاني للمحصّل.
  const aggInvoices = (await ctx.db.prepare(
    `SELECT i.currency AS currency, SUM(i.total) AS invoiced, SUM(${CASH}) AS paid, SUM(${CREDIT}) AS credited,
       SUM(CASE WHEN i.total-(${ALLOCATED}) < 0 THEN 0 ELSE i.total-(${ALLOCATED}) END) AS remaining,
       SUM(CASE WHEN i.total-(${ALLOCATED}) < 0 THEN (${ALLOCATED})-i.total ELSE 0 END) AS over_allocated
     FROM invoices i
     WHERE i.family_id IN ${FAMILY_AND_MERGED_SQL} AND i.deleted_at IS NULL AND i.status <> 'void'
       AND ${between("(SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type='invoice' AND j.source_id=i.id AND j.posting_kind='issue' AND j.status='posted')")}
     GROUP BY i.currency`,
  ).bind(...args).all<{ currency: Currency; invoiced: number; paid: number; credited: number; remaining: number; over_allocated: number }>()).results;
  const aggRefunds = (await ctx.db.prepare(
    `SELECT r.currency AS currency, SUM(r.amount) AS total FROM refunds r JOIN payments p ON p.id=r.payment_id
     WHERE p.family_id IN ${FAMILY_AND_MERGED_SQL} AND p.deleted_at IS NULL AND ${between(POSTED_ON('r'))} GROUP BY r.currency`,
  ).bind(...args).all<{ currency: Currency; total: number }>()).results;
  const aggReversals = (await ctx.db.prepare(
    `SELECT v.currency AS currency, SUM(v.amount) AS total FROM payment_reversals v
     JOIN payment_reversal_receipts s ON s.id=v.id JOIN payments p ON p.id=v.payment_id
     WHERE p.family_id IN ${FAMILY_AND_MERGED_SQL} AND p.deleted_at IS NULL AND ${between(POSTED_ON('v'))} GROUP BY v.currency`,
  ).bind(...args).all<{ currency: Currency; total: number }>()).results;
  // الاشتراكات مش حركة مالية، فمش متفلترة بتاريخ الترحيل: الأسرة بتشوف كل اشتراكاتها ورقم كل واحد.
  const subscriptions = (await ctx.db.prepare(
    `SELECT s.id AS id, s.reference AS reference, p.key AS package_key, s.status AS status, s.start_date AS start_date, s.end_date AS end_date
     FROM subscriptions s LEFT JOIN packages p ON p.id = s.package_id
     WHERE s.family_id IN ${FAMILY_AND_MERGED_SQL} AND s.deleted_at IS NULL
     ORDER BY s.start_date DESC, s.id DESC LIMIT ${LIMIT + 1}`,
  ).bind(...args).all<StatementSubscription>()).results;
  const emptyTotal = (currency: Currency): StatementTotal => ({ currency, invoiced: 0, paid: 0, credited: 0, remaining: 0, refunds: 0, reversals: 0, over_allocated: 0 });
  const totalsMap = new Map<Currency, StatementTotal>();
  for (const a of aggInvoices) totalsMap.set(a.currency, { currency: a.currency, invoiced: a.invoiced, paid: a.paid, credited: a.credited, remaining: a.remaining, refunds: 0, reversals: 0, over_allocated: a.over_allocated });
  for (const r of aggRefunds) { const t = totalsMap.get(r.currency) ?? emptyTotal(r.currency); t.refunds = r.total; totalsMap.set(r.currency, t); }
  for (const v of aggReversals) { const t = totalsMap.get(v.currency) ?? emptyTotal(v.currency); t.reversals = v.total; totalsMap.set(v.currency, t); }
  const totals = [...totalsMap.values()].filter((t) => t.invoiced || t.paid || t.credited || t.remaining || t.refunds || t.reversals || t.over_allocated);
  const truncated = invoices.length > LIMIT || payments.length > LIMIT || notes.length > LIMIT || refunds.length > LIMIT || reversals.length > LIMIT || subscriptions.length > LIMIT;
  const invoiceRows: StatementInvoice[] = invoices.slice(0, LIMIT).map((r) => ({
    ...r,
    // مفيش Math.max: السالب معناه تخصيص أكتر من الإجمالي (عيب بيانات) وبيظهر زي ما هو + سطر استثناء تحت.
    remaining: r.status === 'void' ? 0 : r.total - r.allocated,
  }));

  const paymentRows: StatementPayment[] = payments.slice(0, LIMIT).map((p) => ({ ...p, reversed: p.reversed === 1 }));
  const balances: FamilyBalance[] = [];
  for (const currency of ['USD', 'EGP'] as const) {
    const lots = (await ctx.db.prepare(LOTS_SQL).bind(familyId, currency).all<{ balance: number; reserved: number }>()).results;
    if (lots.length === 0) continue;
    // بيانات غير صالحة = «غير متاح» (null)، مش أصفار — نفس قاعدة صفحة الفاتورة.
    // نفس فحص صفحة الفاتورة: 201 لوت معناها إن السقف اتعدّى، فالمجموع ناقص ← «غير متاح» مش رقم غلط.
    const safe = lots.length <= 200 && lots.every((l) => Number.isSafeInteger(l.balance) && Number.isSafeInteger(l.reserved) && l.balance >= 0 && l.reserved >= 0 && l.reserved <= l.balance);
    const balance = safe ? lots.reduce((t, l) => t + l.balance, 0) : null;
    const reserved = safe ? lots.reduce((t, l) => t + l.reserved, 0) : null;
    balances.push({ currency, balance, reserved, available: balance !== null && reserved !== null ? balance - reserved : null });
  }
  const exceptions = statementExceptions(invoiceRows);
  return {
    family: { id: familyId, name: fam.name, state: fam.state },
    exceptions,
    invoices: invoiceRows,
    payments: paymentRows,
    credit_notes: notes.slice(0, LIMIT),
    refunds: refunds.slice(0, LIMIT),
    reversals: reversals.slice(0, LIMIT),
    subscriptions: subscriptions.slice(0, LIMIT),
    totals,
    balances,
    range: { from: range.from, to: range.to },
    truncated,
  };
}

// سطور الاستثناء من صفوف الفواتير: كل فاتورة مخصص لها أكتر من إجماليها (remaining سالب) بتطلع سطر بالمبلغ الموجب.
export function statementExceptions(rows: StatementInvoice[]): StatementException[] {
  return rows.filter((i) => i.remaining < 0).map((i) => ({ code: 'over_allocated_invoice' as const, invoice_id: i.id, reference: i.reference, amount: -i.remaining, currency: i.currency }));
}
/** الإجماليات لكل عملة لوحدها — مفيش جمع بين USD وEGP (قرار أحمد 1 ديسمبر، ق6). */
export function totalsOf(invoices: StatementInvoice[], refunds: StatementRefund[], reversals: StatementReversal[]): StatementTotal[] {
  const out = new Map<Currency, StatementTotal>();
  const get = (c: Currency): StatementTotal => { const found = out.get(c); if (found) return found; const fresh: StatementTotal = { currency: c, invoiced: 0, paid: 0, credited: 0, remaining: 0, refunds: 0, reversals: 0, over_allocated: 0 }; out.set(c, fresh); return fresh; };
  for (const i of invoices) {
    if (i.status === 'void') continue;
    // كل الأرقام من نفس صف الفاتورة: المحصّل = كاش + رصيد مطبّق، والمتبقي = الإجمالي − المحصّل.
    // فالمعادلة على الشاشة مقفولة: المفوتر − المحصّل − المخصوم = المتبقي.
    const t = get(i.currency);
    t.invoiced += i.total; t.paid += i.cash; t.credited += i.credit;
    // السالب مبيتخصمش من المتبقي (كان بيخفّض دين حقيقي على الأسرة)؛ بيتجمع في over_allocated ويتعرض كاستثناء.
    if (i.remaining < 0) t.over_allocated += -i.remaining; else t.remaining += i.remaining;
  }
  // المرتجعات كارت لوحده ومش مطروحة من المحصّل، عشان الأرقام تتجمع لنفس المتبقي.
  for (const r of refunds) get(r.currency).refunds += r.amount;
  // العكس حركة مستقلة: بيتجمع في عموده وبس، ومش مطروح من paid ولا من remaining.
  for (const v of reversals) get(v.currency).reversals += v.amount;
  return [...out.values()].filter((t) => t.invoiced || t.paid || t.credited || t.remaining || t.refunds || t.reversals || t.over_allocated);
}
