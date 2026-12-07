// Ledger reports and month close (master plan M2-M4). Read screens for owner/admin; close and reopen are owner only.
import { api, HttpError, type Me } from '../../../web/api';
import { permissionScope } from '../../../web/access';
export type ReportKind = 'trial_balance' | 'income_statement' | 'cash_movements' | 'balances';
export type Cur = 'USD' | 'EGP';
export interface LedgerLine { line_id: string; journal_id: string; source_type: string; posting_date: string; debit: number; credit: number; account_code: string }
export interface ReportRow { key: string; account_code: string | null; account_number?: string | null; account_label?: string | null; account_type: string | null; category_code: string | null; category_label?: string | null; source_type: string | null; debit: number; credit: number; revenue: number; expense: number; net_income: number; cash_in: number; cash_out: number; cash_net: number; normal_balance: number; line_count: number; lines: LedgerLine[]; lines_truncated: boolean; journal_ids: string[] }
export interface Report { kind: ReportKind; currency: Cur; period_start: string | null; period_end: string; total: Record<string, number>; line_count: number; row_count: number; rows: ReportRow[]; next_cursor: string | null }
export interface JournalDetail { journal: { id: string; source_type: string; source_id: string; posting_kind: string; posting_date: string; currency: Cur }; lines: LedgerLine[]; total: { debit: number; credit: number }; source: { source_type: string; available: boolean } }
export interface LedgerIssue { source_type: string; source_id: string; issue: string; document_ref: string | null; document_day?: string | null; journal_posting_date?: string | null }
/** البند المقبول بيختفي من قايمة المعلّق وبيفضل ظاهر هنا بمين ومتى والسبب (قرار المنسق ٧ ديسمبر ٢٠٢٦). */
export interface AcceptedIssue extends LedgerIssue { reason: string; created_by: string; created_at: string; actor_name: string; correction_json?: string | null }
export interface Checklist { period: string; version: number; locked: boolean; frozen?: boolean; recomputed_at?: string | null; issue_count: number; issue_count_at_close: number | null; period_issue_count: number; draft_journal_count: number; period_draft_journal_count: number; ready: boolean; global_ready: boolean; can_close: boolean; can_reopen: boolean; issues: LedgerIssue[]; accepted_issues: AcceptedIssue[]; accepted_truncated: boolean; orphan_acceptances: number; next_cursor: LedgerIssue | null }
// QA المحاسب 5 ديسمبر: قراءة الحالة والعدّادات بالصلاحية (billing.read + billing.recordPayment + billing.periodClose)، والإقفال والفتح لسه للمالك (canChangePeriodLock).
export const canReadLedgerReports = (me: Me) => permissionScope(me, 'billing.read') === 'all' && permissionScope(me, 'billing.recordPayment') === 'all';
export const canChangePeriodLock = (me: Me) => me.user.role === 'owner' && canReadLedgerReports(me);
// قبول بند مطابقة بنفس بوابة السيرفر: owner أو admin (ledgerAuth) — المحاسب بيشوف الشاشة ومش بيقبل.
export const canAcceptIssue = (me: Me) => ['owner', 'admin'].includes(me.user.role) && canReadLedgerReports(me);
// قراءة الشاشات دي للمالك والمحاسب بس (نفس شرط الراوت في access.ts) — قفل الفترة مالوش علاقة بالقراءة.
export const canReadLedgerScreen = (me: Me) => ['owner', 'accountant'].includes(me.user.role) && canReadLedgerReports(me);
const bad = () => new HttpError(500, 'internal');
const int = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
export async function loadReport(me: Me, p: { kind: ReportKind; currency: Cur; start: string | null; end: string; after: string | null }, signal: AbortSignal): Promise<Report> {
  if (!canReadLedgerReports(me)) throw new HttpError(403, 'forbidden');
  const q = new URLSearchParams({ kind: p.kind, currency: p.currency, period_end: p.end, limit: '50' });
  if (p.kind !== 'balances' && p.start) q.set('period_start', p.start);
  if (p.after) q.set('after', p.after);
  const r = await api<Report>('GET', '/billing/ledger/reports?' + q.toString(), undefined, signal);
  if (!r || !Array.isArray(r.rows) || !int(r.line_count) || !int(r.row_count) || !r.total || r.rows.some((x) => !int(x.debit) || !int(x.credit) || !Array.isArray(x.lines))) throw bad();
  return r;
}
export async function loadJournal(me: Me, id: string, signal: AbortSignal): Promise<JournalDetail> {
  if (!canReadLedgerReports(me)) throw new HttpError(403, 'forbidden');
  const r = await api<JournalDetail>('GET', '/billing/ledger/journals/' + encodeURIComponent(id), undefined, signal);
  if (!r || !r.journal || !Array.isArray(r.lines)) throw bad();
  return r;
}
export async function loadChecklist(me: Me, period: string, signal: AbortSignal): Promise<Checklist> {
  if (!canReadLedgerReports(me)) throw new HttpError(403, 'forbidden');
  const r = await api<Checklist>('GET', '/billing/ledger/periods/' + encodeURIComponent(period) + '/checklist?limit=20', undefined, signal);
  if (!r || typeof r.locked !== 'boolean' || typeof r.ready !== 'boolean' || typeof r.global_ready !== 'boolean' || !int(r.version) || !int(r.issue_count) || !Array.isArray(r.issues) || !Array.isArray(r.accepted_issues)
    || r.issues.some((i) => !i || typeof i.source_type !== 'string' || typeof i.source_id !== 'string' || typeof i.issue !== 'string')) throw bad();
  if (r.accepted_issues.some((a) => !a || typeof a.source_type !== 'string' || typeof a.source_id !== 'string' || typeof a.issue !== 'string'
    || typeof a.reason !== 'string' || typeof a.created_by !== 'string' || typeof a.created_at !== 'string')) throw bad();
  return r;
}
export function changeLock(me: Me, c: Checklist, action: 'close' | 'reopen', reason: string) {
  if (!canChangePeriodLock(me)) throw new HttpError(403, 'forbidden');
  return api('POST', '/billing/ledger/periods/' + encodeURIComponent(c.period) + '/lock', action === 'reopen' ? { action, expected_version: c.version, expected_locked: c.locked, reason } : { action, expected_version: c.version, expected_locked: c.locked });
}
/** إعادة حساب البنود: فعل صريح بصلاحية، الفترات المفتوحة بس، وبيرجّع الفرق (قرار الأب ٧ ديسمبر ٢٠٢٦). */
export function recomputeIssues(me: Me) {
  if (!canAcceptIssue(me)) throw new HttpError(403, 'forbidden');
  return api<{ before: number; after: number; added: string[]; removed: string[]; at: string }>('POST', '/billing/ledger/reconciliation/recompute', {});
}
/** قرار المنسق ٧ ديسمبر ٢٠٢٦: تسوية موثّقة لبند مالوش طريق تنزيل. السبب إلزامي وبيفضل مسجّل باسم صاحبه للأبد. */
export function acceptIssue(me: Me, i: LedgerIssue, reason: string) {
  if (!canAcceptIssue(me)) throw new HttpError(403, 'forbidden');
  return api<{ acceptance_id: string }>('POST', '/billing/ledger/accept-issue', { source_type: i.source_type, source_id: i.source_id, issue: i.issue, reason });
}
