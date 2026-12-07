// قرار الأب ٧ ديسمبر ٢٠٢٦ (ب): `reconciliation_issues` هو مصدر العدّاد والقايمة.
// التحديث من مكانين: هوك `stageWrite` لكل كتابة من الـapp، و`recomputeAll` (إعادة حساب كاملة من الـ13 view)
// قبل أي قفل فترة + من الـcron + في آخر أي سكربت تعبئة/استيراد (الكتابة برّه الـtx مش بتعدّي على الهوك).
// اتجاه الخطر: جدول قديم = عدّاد صفر = إقفال فترة فيها بنود. عشان كده **بوّابة القفل بتقارن الجدول بالـviews وترفض**.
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

export interface DirtyTarget { table: string; id: string }

/** جمل تحديث بنود مصدر واحد — بتتحط جوه نفس الـbatch بتاع المعاملة. */
export function refreshStatements(db: D1Database, sourceType: string, sourceId: string): D1PreparedStatement[] {
  const views = VIEWS_FOR[sourceType] ?? RECON_VIEWS;
  const out = [db.prepare('DELETE FROM reconciliation_issues WHERE source_type=?1 AND source_id=?2').bind(sourceType, sourceId)];
  for (const view of views) out.push(db.prepare(SELECT_ROW(view, 'i.source_id=?1')).bind(sourceId));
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
export function prepareIssueRefresh(db: D1Database, dirty: readonly DirtyTarget[]): D1PreparedStatement[] {
  const out: D1PreparedStatement[] = [];
  for (const s of dirtySources(dirty)) out.push(...refreshStatements(db, s.sourceType, s.sourceId));
  return out;
}
/** إعادة حساب كاملة من الـ13 view. بتتنادى قبل أي قفل فترة، ومن الـcron، وفي آخر أي سكربت كتابة برّه الـtx. */
export function recomputeStatements(db: D1Database): D1PreparedStatement[] {
  const out = [db.prepare('DELETE FROM reconciliation_issues')];
  for (const view of RECON_VIEWS) out.push(db.prepare(SELECT_ROW(view, '1')));
  out.push(db.prepare("UPDATE reconciliation_issues SET accepted=1 WHERE EXISTS(SELECT 1 FROM ledger_reconciliation_acceptances a WHERE a.source_type=reconciliation_issues.source_type AND a.source_id=reconciliation_issues.source_id AND a.issue=reconciliation_issues.issue)"));
  return out;
}
export async function recomputeAll(db: D1Database): Promise<void> {
  await db.batch(recomputeStatements(db));
}
/** عدد الجدول لفترة: البند اللي تاريخه مش معروف (period_key فاضي) بيفضل يمنع — fail-closed زي الـviews. */
export async function tablePeriodCount(db: D1Database, period: string): Promise<number> {
  const r = await db.prepare('SELECT COUNT(*) AS c FROM reconciliation_issues WHERE accepted=0 AND (period_key=?1 OR period_key IS NULL)').bind(period).first<{ c: number }>();
  if (!r || !Number.isSafeInteger(r.c) || r.c < 0) throw new Error('reconciliation table count unavailable');
  return r.c;
}
