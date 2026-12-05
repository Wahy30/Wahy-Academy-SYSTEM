// Manual teacher payroll PAY-01..08 (docs/CLAUDE-CODE-API-REQUESTS.md §6). Pilot only, owner unconfirmed.
// Adapters over payroll.ts / payroll-ledger.ts. The teacher-own list is a dedicated scoped query, never readPayroll/ledgerAuth.
import type { Ctx } from './service';
import { conflict, invalid, isId } from './validation';
import { isPeriodLocked } from './ledger-posting';
import { payrollState, createPayroll, revisePayroll, cancelPayroll } from './payroll';
import { confirmPayroll, recordPayrollPayment, PAYROLL_OVERLAP_SQL } from './payroll-ledger';
import { categoryRows } from './finance-expense';
import { body, bindId, notFound } from './finance-auth';
import { categoryLabel } from './account-labels';
import { resolveGrants } from '../core/role-permissions';

interface Row { payroll_id: string; version: number; status: 'draft' | 'confirmed' | 'cancelled' | 'voided'; teacher_id: string; category_code: string; period_start: string; period_end: string; amount: number; currency: string; posting_date: string | null; version_label: string | null; latest_label: string | null; paid: number; teacher_name?: string | null }
// قرار الأغلبية 6 ديسمبر 2026: المرتبات إجمالي فقط — اسم المدرس بيتقرأ من قاعدة البيانات بس لو المستخدم عنده payroll.names.read.
// الإخفاء على السيرفر مش في الواجهة (قاعدة المشروع: الـscope بيتفلتر في الـquery).
const NAMES_COL = `,
 (SELECT t.name FROM teachers t WHERE t.id=s.teacher_id) AS teacher_name`;
const rowSql = (names: boolean) => `SELECT s.payroll_id,s.version,s.status,s.teacher_id,s.category_code,s.period_start,s.period_end,s.amount,s.currency,s.posting_date,
 (SELECT k.label FROM financial_category_history k WHERE k.id=s.category_version_id) AS version_label,
 (SELECT h.label FROM financial_categories c JOIN financial_category_history h ON h.category_id=c.id WHERE c.code=s.category_code ORDER BY h.version DESC LIMIT 1) AS latest_label,
 (SELECT COALESCE(SUM(p.amount),0) FROM payroll_payments p WHERE p.payroll_id=s.payroll_id) AS paid${names ? NAMES_COL : ''}
 FROM payroll_state s`;
async function seesNames(ctx: Ctx): Promise<boolean> {
  const p = ctx.auth.principal;
  if (p.kind !== 'user') return false;
  return (await resolveGrants(ctx.db, p.role))['payroll.names.read'] === 'all';
}
function project(r: Row, names = false) {
  const confirmed = r.status === 'confirmed';
  if (!Number.isSafeInteger(r.paid) || r.paid < 0 || r.paid > r.amount || (!confirmed && r.paid !== 0)) return conflict('payroll balance invalid');
  return { payroll_id: r.payroll_id, version: r.version, status: r.status, teacher_id: r.teacher_id, category_code: r.category_code, category_label: categoryLabel(r.category_code, r.version_label ?? r.latest_label),
    period_start: r.period_start, period_end: r.period_end, amount: r.amount, currency: r.currency, posting_date: r.status === 'confirmed' || r.status === 'voided' ? r.posting_date : null,
    paid_amount: confirmed ? r.paid : null, outstanding: confirmed ? r.amount - r.paid : null,
    ...(names ? { teacher_name: r.teacher_name ?? null } : {}) };
}
function pageArgs(q: Record<string, string[] | undefined>) {
  const raw = q.limit?.[0] ?? '25', limit = Number(raw), cursor = q.cursor?.[0] ?? null;
  if (!/^[1-9][0-9]{0,2}$/.test(raw) || limit > 100) return invalid('invalid page size');
  if (cursor !== null && !isId(cursor)) return invalid('invalid cursor');
  return { limit, cursor };
}
async function page(db: D1Database, q: Record<string, string[] | undefined>, teacherId: string | null, names: boolean) {
  const { limit, cursor } = pageArgs(q);
  // Own scope is applied in the WHERE before pagination and projection; the caller can never supply a teacher_id.
  const where = teacherId === null ? ' WHERE (?1 IS NULL OR s.payroll_id<?1)' : " WHERE (?1 IS NULL OR s.payroll_id<?1) AND s.teacher_id=?3 AND s.status IN ('confirmed','voided')";
  const stmt = db.prepare(rowSql(names) + where + ' ORDER BY s.payroll_id DESC LIMIT ?2');
  const rows = (await (teacherId === null ? stmt.bind(cursor, limit + 1) : stmt.bind(cursor, limit + 1, teacherId)).all<Row>()).results;
  const shown = rows.slice(0, limit).map((r) => project(r, names));
  return { rows: shown, next_cursor: rows.length > limit ? shown[shown.length - 1]!.payroll_id : null };
}
export const listPayroll = async (ctx: Ctx, q: Record<string, string[] | undefined>) => page(ctx.db, q, null, await seesNames(ctx));
/** المدرس بيشوف استحقاقاته هو — الاسم اسمه، فبيتبعت دايمًا. */
export const listOwnPayroll = (db: D1Database, teacherId: string, q: Record<string, string[] | undefined>) => page(db, q, teacherId, true);
export async function payrollCategories(ctx: Ctx) { return { rows: await categoryRows(ctx) }; }
/** ConfirmBlock: same lock helper and the same canonical overlap constant as confirmPayroll; lock takes precedence. Non-draft = null. */
async function confirmationBlock(ctx: Ctx, r: Row) {
  if (r.status !== 'draft') return null;
  if (await isPeriodLocked(ctx.db, r.period_end)) return { kind: 'closed_period' as const };
  const hit = await ctx.db.prepare(PAYROLL_OVERLAP_SQL.replace('SELECT 1 FROM', 'SELECT h.period_start,h.period_end FROM') + ' ORDER BY h.period_start,h.payroll_id LIMIT 1')
    .bind(r.teacher_id, r.payroll_id, r.period_end, r.period_start).first<{ period_start: string; period_end: string }>();
  return hit ? { kind: 'overlap' as const, period_start: hit.period_start, period_end: hit.period_end } : null;
}
async function rowById(db: D1Database, id: string, names: boolean) { const r = await db.prepare(rowSql(names) + ' WHERE s.payroll_id=?1').bind(id).first<Row>(); if (!r) return notFound('payroll unavailable'); return r; }
export async function readPayrollDetail(ctx: Ctx, id: string) { const names = await seesNames(ctx); const r = await rowById(ctx.db, id, names); return { row: project(r, names), confirmation_block: await confirmationBlock(ctx, r) }; }
function only(v: Record<string, unknown>, keys: readonly string[]) {
  if (Object.keys(v).some((k) => !keys.includes(k)) || keys.some((k) => !Object.prototype.hasOwnProperty.call(v, k))) return invalid('invalid payroll request fields');
  return v;
}
/** AC-G09 strict new rule on these routes: period_end > period_start (the direct service still accepts equality; flagged in RESULT.md). */
function strictPeriod(f: unknown) {
  const v = f && typeof f === 'object' && !Array.isArray(f) ? f as Record<string, unknown> : null;
  if (v && typeof v.period_start === 'string' && typeof v.period_end === 'string' && v.period_end <= v.period_start) return invalid('payroll period must end after it starts');
}
export async function createPayrollRoute(ctx: Ctx, input: unknown) {
  const v = only(body(input), ['payroll', 'idempotency_key']);strictPeriod(v.payroll);
  const r = await createPayroll(ctx, v);return { payroll_id: r.payroll_id, version: r.version };
}
export async function revisePayrollRoute(ctx: Ctx, id: string, input: unknown) {
  const v = only(bindId(body(input), 'payroll_id', id, true), ['payroll_id', 'expected_version', 'payroll']);strictPeriod(v.payroll);await rowById(ctx.db, id, false);
  const r = await revisePayroll(ctx, v);return { payroll_id: r.payroll_id, version: r.version };
}
export async function confirmPayrollRoute(ctx: Ctx, id: string, input: unknown) {
  const v = only(bindId(body(input), 'payroll_id', id, true), ['payroll_id', 'expected_version', 'deferral_reason']);
  if (v.deferral_reason !== null) return invalid('deferral not permitted on this route');
  const e = await payrollState(ctx.db, id);if (!e) return notFound('payroll unavailable');
  if (e.status === 'draft') strictPeriod(e);
  const r = await confirmPayroll(ctx, v);return { payroll_id: r.payroll_id, version: r.version, journal_id: r.journal_id };
}
export async function cancelPayrollRoute(ctx: Ctx, id: string, input: unknown) {
  const v = only(bindId(body(input), 'payroll_id', id, true), ['payroll_id', 'expected_version', 'reason_code']);await rowById(ctx.db, id, false);
  const r = await cancelPayroll(ctx, v);return { payroll_id: r.payroll_id, version: r.version };
}
/** Slice D (Ahmed, 29 Nov 2026): the administration records each salary payment by hand; the system never transfers money. */
export async function payPayrollRoute(ctx: Ctx, id: string, input: unknown) {
  const v = only(bindId(body(input), 'payroll_id', id, true), ['payroll_id', 'currency', 'amount', 'payment_date', 'idempotency_key']);await rowById(ctx.db, id, false);
  const r = await recordPayrollPayment(ctx, v);return { payroll_payment_id: r.payroll_payment_id };
}
