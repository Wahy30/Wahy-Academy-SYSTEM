// قرار الأب ٧ ديسمبر ٢٠٢٦ (ب): `reconciliation_issues` هو مصدر العدّاد والقايمة.
// التحديث من مكانين: هوك `stageWrite` لكل كتابة من الـapp، و`recomputeAll` (إعادة حساب كاملة من الـ13 view)
// قبل أي قفل فترة + من الـcron + في آخر أي سكربت تعبئة/استيراد (الكتابة برّه الـtx مش بتعدّي على الهوك).
// اتجاه الخطر: جدول قديم = عدّاد صفر = إقفال فترة فيها بنود. عشان كده **بوّابة القفل بتقارن الجدول بالـviews وترفض**.
import { sha256 } from './validation';
import { ulid } from '../../shared/ulid';
import { issueScopeSql } from './ledger-issue-day';
export { AMOUNT_MISMATCH_CODES,isAmountMismatch,acceptanceCode } from '../../shared/reconciliation-codes';
export const RECON_VIEWS = ["ledger_legacy_issues", "ledger_credit_note_issues", "ledger_payment_reversal_issues", "ledger_payment_reversal_original_issues", "ledger_credit_application_issues", "ledger_credit_ledger_issues", "ledger_ad_spend_issues", "ledger_ad_spend_observation_issues", "ledger_expense_issues", "ledger_expense_payment_issues", "ledger_payroll_accrual_issues", "ledger_payroll_payment_issues", "refund_cancellation_issues"] as const;

/** نوع المصدر → الـviews اللي ممكن تحتويه (عشان التحديث الموضعي يبقى استعلامين مش تلتاشر). */
const VIEWS_FOR: Record<string, readonly string[]> = {
  invoice: ['ledger_legacy_issues'], payment: ['ledger_legacy_issues'], refund: ['ledger_legacy_issues'], allocation: ['ledger_legacy_issues'],
  credit_note: ['ledger_credit_note_issues'],
  payment_reversal: ['ledger_payment_reversal_issues', 'ledger_payment_reversal_original_issues'],
  credit_application: ['ledger_credit_application_issues'], credit_ledger: ['ledger_credit_ledger_issues'],
  ad_spend: ['ledger_ad_spend_issues'], ad_spend_observation: ['ledger_ad_spend_observation_issues'],
  expense: ['ledger_expense_issues'], expense_payment: ['ledger_expense_payment_issues'],
  payroll_accrual: ['ledger_payroll_accrual_issues'], payroll_payment: ['ledger_payroll_payment_issues'],
  refund_cancellation: ['refund_cancellation_issues'],
};
/** جدول الـtx → نوع المصدر. `journal_entries` مش هنا عن قصد: مصدره في صفّه نفسه ومش متاح وقت بناء الجمل،
 * والفاتورة/الدفعة اللي كتبته بتتحدّث في نفس المعاملة، و`recomputeAll` قبل القفل هو شبكة الأمان. */
const TABLE_SOURCE: Record<string, string> = {
  invoices: 'invoice', payments: 'payment', refunds: 'refund', payment_allocations: 'allocation',
  credit_notes: 'credit_note', credit_applications: 'credit_application', credit_ledger: 'credit_ledger',
  payment_reversals: 'payment_reversal', refund_cancellation_receipts: 'refund_cancellation',
  expenses: 'expense', expense_history: 'expense', expense_payments: 'expense_payment',
  ad_spend_postings: 'ad_spend', ad_spend_observations: 'ad_spend_observation',
  payroll_history: 'payroll_accrual', payroll_payments: 'payroll_payment',
};
const COLS = 'issue_key,source_type,source_id,issue,issue_day,period_key,family_id,currency,amount,status,accepted,version,refreshed_at';
const ROW = `i.source_type||'|'||COALESCE(i.source_id,'')||'|'||i.issue, i.source_type, COALESCE(i.source_id,''), i.issue,
       (COALESCE(CASE i.source_type WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id) WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id) WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id) WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1) WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id) WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id) WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id) WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1) WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id) WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id) WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id) WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id) WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id) WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id) WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id) ELSE NULL END,(SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))), substr((COALESCE(CASE i.source_type WHEN 'invoice' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM invoices x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id) WHEN 'payment' THEN (SELECT date(x.paid_at,printf('%+d minutes',o.offset_minutes)) FROM payments x JOIN ledger_cairo_utc_offsets_v1 o ON x.paid_at>=o.start_utc AND x.paid_at<o.end_utc WHERE x.id=i.source_id) WHEN 'refund' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refunds x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id) WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1) WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id) WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id) WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id) WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1) WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id) WHEN 'credit_note' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_notes x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id) WHEN 'credit_application' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_applications x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id) WHEN 'payment_reversal' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_reversal_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id) WHEN 'refund_cancellation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM refund_cancellation_receipts x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.refund_id=i.source_id) WHEN 'credit_ledger' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM credit_ledger x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id) WHEN 'allocation' THEN (SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM payment_allocations x JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.id=i.source_id) ELSE NULL END,(SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))),1,7), (CASE i.source_type WHEN 'invoice' THEN (SELECT x.family_id FROM invoices x WHERE x.id=i.source_id) WHEN 'payment' THEN (SELECT x.family_id FROM payments x WHERE x.id=i.source_id) WHEN 'refund' THEN (SELECT p.family_id FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=i.source_id) ELSE NULL END), (CASE i.source_type WHEN 'invoice' THEN (SELECT x.currency FROM invoices x WHERE x.id=i.source_id) WHEN 'payment' THEN (SELECT x.currency FROM payments x WHERE x.id=i.source_id) WHEN 'refund' THEN (SELECT x.currency FROM refunds x WHERE x.id=i.source_id) WHEN 'expense' THEN (SELECT x.currency FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1) ELSE NULL END), (CASE i.source_type WHEN 'invoice' THEN (SELECT x.total FROM invoices x WHERE x.id=i.source_id) WHEN 'payment' THEN (SELECT x.amount FROM payments x WHERE x.id=i.source_id) WHEN 'refund' THEN (SELECT x.amount FROM refunds x WHERE x.id=i.source_id) WHEN 'expense' THEN (SELECT x.amount FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1) ELSE NULL END), (CASE i.source_type WHEN 'invoice' THEN (SELECT x.status FROM invoices x WHERE x.id=i.source_id) WHEN 'expense' THEN (SELECT x.status FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1) ELSE NULL END), 0, 1, strftime('%Y-%m-%dT%H:%M:%fZ','now')`;
const SELECT_ROW = (view: string, where: string) => `INSERT OR IGNORE INTO reconciliation_issues (${COLS}) SELECT ${ROW} FROM ${view} i WHERE ${where}`;

/** فترة ترحيل القيد (قرار ٧ ديسمبر ٢٠٢٦): MIN(posting_date) وإلا تاريخ المستند — fail-closed زي الحارس.
 *  العمود بيتحسب هنا للصفوف الجديدة، والمايجريشن 0189 عبّى القديمة. */
const POSTING_PERIOD_SQL = `UPDATE reconciliation_issues SET posting_period_key = COALESCE(
  substr((SELECT MIN(j.posting_date) FROM journal_entries j
    WHERE j.source_type=reconciliation_issues.source_type AND j.source_id=reconciliation_issues.source_id),1,7),
  period_key) WHERE posting_period_key IS NULL`;

export interface DirtyTarget { table: string; id: string }

/** جمل تحديث بنود مصدر واحد — بتتحط جوه نفس الـbatch بتاع المعاملة. */
export function refreshStatements(db: D1Database, sourceType: string, sourceId: string): D1PreparedStatement[] {
  const views = VIEWS_FOR[sourceType] ?? RECON_VIEWS;
  const out = [db.prepare('DELETE FROM reconciliation_issues WHERE source_type=?1 AND source_id=?2').bind(sourceType, sourceId)];
  for (const view of views) out.push(db.prepare(SELECT_ROW(view, 'i.source_id=?1')).bind(sourceId));
  out.push(db.prepare(POSTING_PERIOD_SQL));
  return out;
}
/** من الـdirty set اللي جمعها `TxImpl` (جدول + معرّف الصف) لأزواج (نوع المصدر، معرّف المصدر). */
export function dirtySources(dirty: readonly DirtyTarget[]): { sourceType: string; sourceId: string }[] {
  const seen = new Set<string>();
  const out: { sourceType: string; sourceId: string }[] = [];
  for (const d of dirty) {
    const sourceType = TABLE_SOURCE[d.table];
    if (!sourceType || !d.id) continue;
    const key = sourceType + '|' + d.id;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ sourceType, sourceId: d.id });
  }
  return out;
}
/** الهوك اللي بيتنادى من `TxImpl.commit` — بيرجّع جمل جاهزة تتحط في نفس الـbatch. */
export function prepareIssueRefresh(db: D1Database, dirty: readonly DirtyTarget[], now: Date = new Date()): D1PreparedStatement[] {
  const out: D1PreparedStatement[] = [];
  const sources = dirtySources(dirty);
  for (const s of sources) out.push(...refreshStatements(db, s.sourceType, s.sourceId));
  // عدّاد التغيير: بيتزوّد مرة واحدة في المعاملة لو أي جدول مصدر اتلمس — حتى لو مفيش عمود وقت اتحرك.
  // وأي كتابة على جدول دليل (deferral/قفل فترة) بتزوّده كمان: البند بيتغيّر والمستند ما اتلمسش،
  // فمن غير الزيادة دي الجدول المشتق بيفضل «محدّث» والعدّاد بيفضل غلط (عيب الستيدج ٧ ديسمبر ٢٠٢٦).
  if (sources.length > 0 || dirty.some((d) => EVIDENCE_TABLES.has(d.table))) out.push(bumpChangeSeq(db, now));
  return out;
}
/** زيادة العدّاد جوه نفس الـbatch بتاع المعاملة: مفيش كتابة على مصدر من غير ما العدّاد يتحرك. */
function bumpChangeSeq(db: D1Database, now: Date): D1PreparedStatement {
  const at = now.toISOString();
  return db.prepare(`INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,'1',?3,?3)
    ON CONFLICT(key) DO UPDATE SET value_json=CAST(CAST(settings.value_json AS INTEGER)+1 AS TEXT), updated_at=excluded.updated_at`)
    .bind(ulid(), CHANGE_SEQ_KEY, at);
}
/** إعادة حساب كاملة من الـ13 view. بتتنادى قبل أي قفل فترة، ومن الـcron، وفي آخر أي سكربت كتابة برّه الـtx. */
export function recomputeStatements(db: D1Database): D1PreparedStatement[] {
  const out = [db.prepare('DELETE FROM reconciliation_issues')];
  for (const view of RECON_VIEWS) out.push(db.prepare(SELECT_ROW(view, '1')));
  out.push(db.prepare(POSTING_PERIOD_SQL));
  // قرار الأب ٧ ديسمبر ٢٠٢٦: القبول لكل **كود دقيق** (0193) — قبول تاريخ مش بيغطي فرق مبلغ على نفس المستند.
  // الصف في 0184 مرساة للتدقيق بس، والحقيقة في جدول الأكواد.
  out.push(db.prepare(`UPDATE reconciliation_issues SET accepted=1 WHERE EXISTS(SELECT 1 FROM ledger_reconciliation_acceptance_codes c
    JOIN ledger_reconciliation_acceptances a ON a.id=c.acceptance_id
    WHERE a.source_type=reconciliation_issues.source_type AND a.source_id=reconciliation_issues.source_id AND c.code=reconciliation_issues.issue)`));
  return out;
}
export async function recomputeAll(db: D1Database): Promise<void> {
  await db.batch(recomputeStatements(db));
}
/**
 * فلتر الفترة الواحد: العدّاد والقايمة والحارس بيستخدموه بالحرف — «العدّاد والقايمة من مصدر واحد بفلتر واحد».
 * البند اللي تاريخه مش معروف (period_key فاضي) بيفضل يمنع — fail-closed زي الـviews.
 */
/** مرجع المستند المقروء لصف البند (INV/… أو PAY/… أو RINV/…) — نفس التعبير لقايمة الفروق وللبنود المقبولة. */
export const DOCUMENT_REF_SQL = `CASE source_type
  WHEN 'invoice' THEN (SELECT reference FROM invoices WHERE id=source_id)
  WHEN 'payment' THEN (SELECT reference FROM payments WHERE id=source_id)
  WHEN 'credit_note' THEN (SELECT reference FROM credit_notes WHERE id=source_id)
  WHEN 'allocation' THEN (SELECT p.reference FROM payment_allocations a JOIN payments p ON p.id=a.payment_id WHERE a.id=source_id)
  WHEN 'refund' THEN (SELECT p.reference FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.id=source_id)
  WHEN 'payment_reversal' THEN (SELECT p.reference FROM payment_reversals v JOIN payments p ON p.id=v.payment_id WHERE v.id=source_id)
  WHEN 'refund_cancellation' THEN (SELECT p.reference FROM refund_cancellation_receipts x JOIN refunds r ON r.id=x.refund_id JOIN payments p ON p.id=r.payment_id WHERE x.refund_id=source_id)
  ELSE NULL END`;
export const periodScopeSql = (param: string) => `(period_key=${param} OR posting_period_key=${param} OR period_key IS NULL)`;
export const PERIOD_SCOPE_SQL = periodScopeSql('?1');
export const PERIOD_FILTER_SQL = 'accepted=0 AND '+PERIOD_SCOPE_SQL;
/** عدد الجدول لفترة: البند اللي تاريخه مش معروف (period_key فاضي) بيفضل يمنع — fail-closed زي الـviews. */
export async function tablePeriodCount(db: D1Database, period: string): Promise<number> {
  // قرار ٧ ديسمبر ٢٠٢٦: البند بيمنع **الفترتين** — فترة مستنده وفترة ترحيل قيده — بنفس شرط الحارس.
  const r = await db.prepare('SELECT COUNT(*) AS c FROM reconciliation_issues WHERE '+PERIOD_FILTER_SQL).bind(period).first<{ c: number }>();
  if (!r || !Number.isSafeInteger(r.c) || r.c < 0) throw new Error('reconciliation table count unavailable');
  return r.c;
}

/** بصمة المصدر (سؤال الأب ٩:١٠): كل جدول بتقرا منه الـ13 view + سجل القبول، (عدد الصفوف، آخر وقت) لكل واحد.
 *  كل الجداول دي فيها عمود وقت — مفيش ولا جدول من غير عمود وقت.
 *  البصمة بتكتشف الإضافة والحذف وأي تعديل بيحرّك عمود الوقت. تعديل مبيحرّكش عمود الوقت
 *  (زي حالة صف قديم) مش بيبان هنا — وده اللي بوّابة الإقفال بتغطّيه: إعادة حساب كاملة + مقارنة بالـviews. */
export const FINGERPRINT_TABLES: readonly { table: string; time: string }[] = [
  { table: 'invoices', time: 'COALESCE(updated_at,created_at)' },
  { table: 'payments', time: 'COALESCE(updated_at,created_at)' },
  { table: 'refunds', time: 'created_at' },
  { table: 'payment_allocations', time: 'COALESCE(updated_at,created_at)' },
  { table: 'credit_notes', time: 'created_at' },
  { table: 'credit_applications', time: 'created_at' },
  { table: 'credit_ledger', time: 'created_at' },
  { table: 'payment_reversals', time: 'created_at' },
  { table: 'payment_reversal_receipts', time: 'created_at' },
  { table: 'refund_cancellation_receipts', time: 'created_at' },
  { table: 'ad_spend_postings', time: 'COALESCE(created_at,posting_date)' },
  { table: 'ad_spend_observations', time: 'COALESCE(created_at,day)' },
  { table: 'expenses', time: 'created_at' },
  { table: 'expense_history', time: 'created_at' },
  { table: 'expense_payments', time: 'COALESCE(created_at,payment_date)' },
  { table: 'payroll_history', time: 'created_at' },
  { table: 'payroll_payments', time: 'COALESCE(created_at,payment_date)' },
  { table: 'journal_entries', time: 'COALESCE(updated_at,created_at,posting_date)' },
  { table: 'ledger_reconciliation_acceptances', time: 'created_at' },
  // قبول الكود الدقيق (0193) بيغيّر فيتو الإقفال، فلازم يحرّك البصمة زي صف القبول نفسه.
  { table: 'ledger_reconciliation_acceptance_codes', time: 'created_at' },
  // ٧ ديسمبر ٢٠٢٦ — عيب الستيدج: البصمة كانت بتقرا **جداول المستندات** بس، وأدلة الترحيل المؤجّل
  // وأفعال إقفال الفترة (اللي بتحدد إذا كان `posting_date_mismatch` بيظهر ولا لأ) مش فيها.
  // الـdeferrals اتكتبت ٠١:٣٧ UTC والبصمة ما اتحركتش، فـ`recomputeIfStale` قال «محدّث» والعدّاد فضل صفر
  // و`can_close` true وفي الداتا ٥ بنود. القاعدة: **أي جدول بيقراه view بند لازم يكون في البصمة**،
  // والتست `reconciliation-fingerprint-coverage` بيثبت إن مفيش جدول ناقص (أي فرق = أحمر).
  { table: 'invoice_posting_deferrals', time: 'created_at' },
  { table: 'payment_posting_deferrals', time: 'created_at' },
  { table: 'refund_posting_deferrals', time: 'created_at' },
  { table: 'period_lock_actions', time: 'created_at' },
  { table: 'period_locks', time: 'created_at' },
  { table: 'invoice_lines', time: 'COALESCE(updated_at,created_at)' },
  { table: 'invoice_drafts', time: 'COALESCE(updated_at,created_at)' },
  { table: 'invoice_draft_history', time: 'created_at' },
  { table: 'invoice_issuances', time: 'created_at' },
  { table: 'journal_lines', time: 'created_at' },
  { table: 'ledger_accounts', time: 'COALESCE(updated_at,created_at)' },
  { table: 'financial_categories', time: 'created_at' },
  { table: 'financial_category_history', time: 'created_at' },
  { table: 'credit_lot_restores', time: 'created_at' },
  { table: 'credit_note_history', time: 'created_at' },
  { table: 'refund_approvals', time: 'created_at' },
  { table: 'refund_cancellations', time: 'created_at' },
  { table: 'ad_spend_entries', time: 'created_at' },
  { table: 'payroll_documents', time: 'created_at' },
  { table: 'staff_payroll_history', time: 'created_at' },
  { table: 'staff_payroll_payments', time: 'created_at' },
  { table: 'audit_log', time: 'at' },
];
/** جداول الدليل (deferral/قفل فترة): الكتابة عليها بتغيّر بنود من غير ما أي جدول مستند يتلمس،
 *  والهوك بيستخدمها عشان يزوّد عدّاد التغيير — و`recomputeIfStale` بيعيد الحساب كامل بعدها. */
export const EVIDENCE_TABLES: ReadonlySet<string> = new Set([
  'invoice_posting_deferrals', 'payment_posting_deferrals', 'refund_posting_deferrals',
  'period_lock_actions', 'period_locks',
]);
const FINGERPRINT_KEY = 'ledger.reconciliation_fingerprint';
/** قرار الأب ٧ ديسمبر ٢٠٢٦: عدّاد تغيير متسلسل بيتزوّد بـ١ في **نفس معاملة** أي كتابة على جدول مصدر.
 *  البصمة الزمنية لوحدها مش بتشوف تعديل مبيحرّكش عمود الوقت (R3-03)، والعدّاد بيشوفه —
 *  والكتابات اللي برّه الـtx (فيكستشر/سكربت) لسه مغطّاة بالبصمة الزمنية. */
const CHANGE_SEQ_KEY = 'reconciliation.change_seq';

/** بصمة واحدة في استعلام واحد: عدّاد + آخر وقت لكل جدول. */
export async function computeFingerprint(db: D1Database): Promise<string> {
  const cols = FINGERPRINT_TABLES.map((t, i) =>
    `(SELECT COUNT(*) FROM ${t.table}) AS c${i},(SELECT COALESCE(MAX(${t.time}),'') FROM ${t.table}) AS t${i}`).join(',');
  // العدّاد جزء من نفس الاستعلام: بصمة واحدة، رحلة واحدة.
  const row = await db.prepare(`SELECT ${cols},(SELECT COALESCE(value_json,'0') FROM settings WHERE key='${CHANGE_SEQ_KEY}') AS seq`).first<Record<string, unknown>>();
  if (!row) throw new Error('reconciliation fingerprint unavailable');
  const parts: string[] = [];
  for (let i = 0; i < FINGERPRINT_TABLES.length; i++) {
    const c = row['c' + i], t = row['t' + i];
    if (typeof c !== 'number' || !Number.isSafeInteger(c) || c < 0 || typeof t !== 'string') throw new Error('reconciliation fingerprint unavailable');
    parts.push(`${FINGERPRINT_TABLES[i]!.table}:${c}:${t}`);
  }
  // تعريف الـ13 view نفسه جزء من البصمة: ميجريشن بيغيّر view (زي 0186) لازم يعيد الحساب
  // حتى لو جداول المصدر ما اتلمستش.
  const viewSql = await db.prepare(`SELECT group_concat(name||'='||sql,'|') AS s FROM
    (SELECT name,sql FROM sqlite_master WHERE type='view' AND name IN (${RECON_VIEWS.map((_, i) => '?' + (i + 1)).join(',')}) ORDER BY name)`)
    .bind(...RECON_VIEWS).first<{ s: string | null }>();
  parts.push('views:' + (viewSql?.s ?? ''));
  parts.push('seq:' + String(row['seq'] ?? '0'));
  return sha256(parts.join('|'));
}
/** عدد صفوف الجدول المشتق — جزء من قرار «محدّث ولا قديم» (شوف `recomputeIfStale`). */
export async function derivedRowCount(db: D1Database): Promise<number> {
  const r = await db.prepare('SELECT COUNT(*) AS c FROM reconciliation_issues').first<{ c: number }>();
  if (!r || !Number.isSafeInteger(r.c) || r.c < 0) throw new Error('reconciliation table count unavailable');
  return r.c;
}
export interface StoredFingerprint { fingerprint: string; rows: number | null }
/** البصمة المحفوظة + عدد صفوف الجدول وقت الحفظ. `rows` فاضي = صف قديم أو قراءة فاسدة = نعتبرها قديمة. */
export async function readFingerprintState(db: D1Database): Promise<StoredFingerprint | null> {
  const r = await db.prepare('SELECT value_json FROM settings WHERE key=?1 AND deleted_at IS NULL').bind(FINGERPRINT_KEY).first<{ value_json: string }>();
  if (!r) return null;
  try {
    const v = JSON.parse(r.value_json) as { fingerprint?: unknown; rows?: unknown };
    if (typeof v?.fingerprint !== 'string') return null;
    const rows = typeof v.rows === 'number' && Number.isSafeInteger(v.rows) && v.rows >= 0 ? v.rows : null;
    return { fingerprint: v.fingerprint, rows };
  } catch { return null; }
}
export async function readFingerprint(db: D1Database): Promise<string | null> {
  return (await readFingerprintState(db))?.fingerprint ?? null;
}
/** البصمة بتتحفظ **بعد** إعادة حساب ناجحة بس — عشان ما نقولش «الجدول محدّث» وهو مش محدّث. */
export async function saveFingerprint(db: D1Database, fingerprint: string, now: Date = new Date(), rows: number | null = null): Promise<void> {
  const at = now.toISOString();
  await db.prepare(`INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)
    ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at`)
    .bind(ulid(), FINGERPRINT_KEY, JSON.stringify({ fingerprint, at, rows }), at).run();
}
/** الـcron كل ٥ دقايق: لو البصمة اتغيّرت من آخر إعادة حساب ناجحة، نعيد الحساب كامل ونحفظ البصمة الجديدة. */
export async function recomputeIfStale(db: D1Database, now: Date = new Date()): Promise<{ recomputed: boolean; fingerprint: string }> {
  const fingerprint = await computeFingerprint(db);
  const stored = await readFingerprintState(db);
  const rows = await derivedRowCount(db);
  // قرار ٧ ديسمبر ٢٠٢٦ (بعد عيب الستيدج): الجدول المشتق **نفسه** جزء من القرار.
  // 0192 و0193 كل واحد بينتهي بـ`DELETE FROM reconciliation_issues`، و`computeFingerprint` مش بتقرا
  // الجدول ده خالص. فإعادة حساب تحصل بين الميجريشنين (أو بعد 0192 وقبل 0193) بتحفظ بصمة مطابقة،
  // والمسح بعدها مش بيبان: العدّاد بيرجع صفر و`can_close` true من غير أي تغيير في الداتا.
  // ضمانة: العدد المحفوظ لازم يطابق عدد الصفوف دلوقتي، وإلا نعيد الحساب كامل.
  if (stored && stored.fingerprint === fingerprint && stored.rows === rows) return { recomputed: false, fingerprint };
  await recomputeAll(db);
  await saveFingerprint(db, fingerprint, now, await derivedRowCount(db));
  return { recomputed: true, fingerprint };
}
/** هوك الـcron: الفشل بيتسجل في `hooks.failed` وبينبّه زي أي هوك تاني. */
export async function reconciliationRefresh({ env }: { env: { DB: D1Database } }): Promise<void> {
  await recomputeIfStale(env.DB);
}
export interface IssueSetRow { key: string; day: string | null }
/** بنود الـ13 view بيومها — نفس تعبير `ledger-issue-day.ts` اللي العدّاد والقايمة بيستخدموه. */
export async function viewIssueSet(db: D1Database): Promise<IssueSetRow[]> {
  const res = await db.batch(RECON_VIEWS.map((view) => db.prepare(
    `SELECT source_type||'|'||source_id||'|'||issue AS key, issue_day AS day FROM (${issueScopeSql(view)}) s`)));
  const out: IssueSetRow[] = [];
  for (const r of res) for (const row of (r.results ?? []) as IssueSetRow[]) out.push({ key: row.key, day: row.day ?? null });
  return out;
}
export async function tableIssueSet(db: D1Database): Promise<(IssueSetRow & { accepted: number })[]> {
  const r = await db.prepare('SELECT issue_key AS key, issue_day AS day, accepted FROM reconciliation_issues').all<IssueSetRow & { accepted: number }>();
  return ((r.results ?? []) as (IssueSetRow & { accepted: number })[]).map((row) => ({ key: row.key, day: row.day ?? null, accepted: row.accepted }));
}
export interface VerifyResult { ok: boolean; table: number; views: number; missing: string[]; extra: string[] }
/** بوّابة الإقفال: إعادة حساب كاملة متزامنة، وبعدها مقارنة الجدول بالـviews بند بند.
 *  أي فرق = رفض الإقفال، والبصمة **مش** بتتحفظ (الجدول مايتقالش عليه محدّث). */
export async function recomputeAndVerify(db: D1Database, now: Date = new Date()): Promise<VerifyResult> {
  await recomputeAll(db);
  const tableRows = await tableIssueSet(db);
  const viewRows = await viewIssueSet(db);
  const t = new Set(tableRows.map((r) => r.key)), v = new Set(viewRows.map((r) => r.key));
  const missing = [...v].filter((k) => !t.has(k)), extra = [...t].filter((k) => !v.has(k));
  const ok = missing.length === 0 && extra.length === 0 && tableRows.length === viewRows.length;
  if (ok) await saveFingerprint(db, await computeFingerprint(db), now, tableRows.length);
  return { ok, table: tableRows.length, views: viewRows.length, missing, extra };
}
export interface PeriodEquivalence { period: string; table: number; views: number }
/** تكافؤ العدّاد لكل فترة: نفس الفلتر على الجدول وعلى الـviews، والمقبول مستبعَد في الاتنين. */
export async function periodEquivalence(db: D1Database, periods: readonly string[]): Promise<PeriodEquivalence[]> {
  const tableRows = await tableIssueSet(db);
  const viewRows = await viewIssueSet(db);
  const acc = await db.prepare('SELECT source_type||\'|\'||COALESCE(source_id,\'\')||\'|\'||issue AS key FROM ledger_reconciliation_acceptances').all<{ key: string }>();
  const accepted = new Set(((acc.results ?? []) as { key: string }[]).map((r) => r.key));
  const inPeriod = (day: string | null, period: string) => day === null || day.slice(0, 7) === period;
  return periods.map((period) => ({
    period,
    table: tableRows.filter((r) => r.accepted === 0 && inPeriod(r.day, period)).length,
    views: viewRows.filter((r) => !accepted.has(r.key) && inPeriod(r.day, period)).length,
  }));
}
