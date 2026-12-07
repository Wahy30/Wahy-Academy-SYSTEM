// قرار أحمد ٧ ديسمبر ٢٠٢٦: فيتو الإقفال على فترة الشهر المطلوب بس. بند في ٢٠٢٥ أو مسودة قديمة
// مينفعش يمنع إقفال ٢٠٢٦. العدّاد العام (issue_count في الـchecklist) بيفضل رقم صحة دفاتر للعرض، مش فيتو.
// تنسيب البند لشهره: تاريخ ترحيل القيد لو ليه قيد (أي حالة)، وإلا تاريخ المستند المحاسبي
// (تاريخ الفاتورة/الدفعة/المرتجع/المصروف/فترة المرتب). البند اللي تاريخه مش معروف بيفضل يمنع (fail-closed).
import type { Ctx } from './service';
import { conflict } from './validation';
import { RECONCILIATION_VIEWS } from './ledger-reconciliation';

// الأوقات المخزّنة UTC؛ اليوم المحاسبي هو يوم القاهرة من جدول تعويضات UTC الرسمي، مش تخمين +2/+3.
const cairoDayOfCreatedAt = (table: string, idColumn = 'id') => `(SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM ${table} x
  JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.${idColumn}=i.source_id)`;
const cairoDayOfInstant = (sourceType: string) => `(SELECT date(x.instant,printf('%+d minutes',o.offset_minutes)) FROM ledger_legacy_documents x
  JOIN ledger_cairo_utc_offsets_v1 o ON x.instant>=o.start_utc AND x.instant<o.end_utc WHERE x.source_type='${sourceType}' AND x.source_id=i.source_id)`;

const DOCUMENT_DAY = `CASE i.source_type
  WHEN 'invoice' THEN ${cairoDayOfInstant('invoice')}
  WHEN 'payment' THEN ${cairoDayOfInstant('payment')}
  WHEN 'refund' THEN ${cairoDayOfInstant('refund')}
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN ${cairoDayOfCreatedAt('credit_notes')}
  WHEN 'credit_application' THEN ${cairoDayOfCreatedAt('credit_applications')}
  WHEN 'payment_reversal' THEN ${cairoDayOfCreatedAt('payment_reversal_receipts')}
  WHEN 'refund_cancellation' THEN ${cairoDayOfCreatedAt('refund_cancellation_receipts','refund_id')}
  WHEN 'credit_ledger' THEN ${cairoDayOfCreatedAt('credit_ledger')}
  WHEN 'allocation' THEN ${cairoDayOfCreatedAt('payment_allocations')}
  ELSE NULL END`;

// تاريخ البند نفسه: ترحيل القيد لو ليه قيد (أي حالة)، وإلا تاريخ المستند المحاسبي.
const issueDay = 'COALESCE((SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id),'+DOCUMENT_DAY+')';
// عدد واحد لكل view (من غير compound — D1 بيرفض UNION طويل): نفس البند، منسوب لفترته.
const countSql = (view: string) => `SELECT COUNT(*) AS c FROM ${view} i
  WHERE NOT EXISTS(SELECT 1 FROM ledger_reconciliation_acceptances a WHERE a.source_type=i.source_type AND a.source_id=i.source_id AND a.issue=i.issue)
  AND (${issueDay} IS NULL OR substr(${issueDay},1,7)=?1)`;

/** عدد بنود المطابقة اللي تمنع إقفال الفترة دي: اللي منسوبة للفترة + اللي تاريخها مش معروف (fail-closed). */
export async function periodIssueCount(ctx: Ctx, period: string): Promise<number> {
  // رحلة D1 واحدة للعدّادات الـ13 (زي الـchecklist). الكتابة المنافسة بتظهر في نفس اللقطة،
  // فالفيتو بيرفض من الفحص قبل الـcommit — والحارس في الداتابيز يفضل شبكة الأمان الأخيرة.
  const rows = await ctx.db.batch(RECONCILIATION_VIEWS.map((view) => ctx.db.prepare(countSql(view)).bind(period)));
  let sum = 0;
  for (const r of rows) {
    const row = (r.results?.[0] ?? null) as { c: number } | null;
    if (!row || !Number.isSafeInteger(row.c) || row.c < 0) throw conflict('period reconciliation count unavailable', 'invalid_state');
    sum += row.c;
    if (!Number.isSafeInteger(sum)) throw conflict('period reconciliation count exceeds safe integer', 'invalid_state');
  }
  return sum;
}

/** مسودات القيود اللي في فترة الشهر المطلوب بس (بترحيلها المحاسبي). */
export async function periodDraftJournalCount(ctx: Ctx, period: string): Promise<number> {
  const r = await ctx.db.prepare("SELECT COUNT(*) AS c FROM journal_entries WHERE status='draft' AND substr(posting_date,1,7)=?1").bind(period).first<{ c: number }>();
  if (!r || !Number.isSafeInteger(r.c) || r.c < 0) throw conflict('period draft journal count unavailable', 'invalid_state');
  return r.c;
}
