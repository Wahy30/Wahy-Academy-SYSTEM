// مرتبات العاملين (م230/F4): قايمة + تفاصيل + اعتماد + عكس + تسجيل صرف.
// البوابات من contracts/payroll-access مفتاح بمفتاح: قراءة PR (مالك/أدمن/محاسب)، اعتماد وعكس PS (مالك بس)،
// صرف PP (مالك وأدمن). المحاسب بيقرأ بس، والشاشة مبتعرضش له أي زرار إجراء خالص.
import { api, HttpError, type Me } from '../../../web/api';
import { permissionScope } from '../../../web/access';
import { payrollAllowed } from '../../../contracts/payroll-access';
import type { Currency } from '../../../contracts/types';
import { isIsoDate } from '../../../shared/time';
import { validId, validCurrency } from './client';
import { parseMinor } from './money';
import { PAYROLL_CONFLICTS, voidReasons, type VoidReason } from './payroll-client';

export const canReadStaffPayroll = (me: Me) => payrollAllowed('read', me.user.role, (p) => permissionScope(me, p));
export const canSettleStaffPayroll = (me: Me) => payrollAllowed('settle', me.user.role, (p) => permissionScope(me, p));
export const canPayStaffPayroll = (me: Me) => payrollAllowed('pay', me.user.role, (p) => permissionScope(me, p));

export type StaffPayrollStatus = 'draft' | 'confirmed' | 'cancelled' | 'voided';
export interface StaffPayrollRow { payroll_id: string; version: number; status: StaffPayrollStatus; staff_member_id: string; pay_type: string; member_label: string | null; department_code: string; department_label: string | null; category_code: string; currency: Currency; amount: number; period_start: string; period_end: string; reason_code: string | null; created_at: string }
export interface StaffPayrollPayment { payment_id: string; currency: Currency; amount: number; payment_date: string; created_at: string }
export interface StaffPayrollDetail extends StaffPayrollRow { paid_amount: number; outstanding: number; payments: StaffPayrollPayment[] }
export interface StaffPayrollPage { rows: StaffPayrollRow[]; next_cursor: string | null }

const bad = () => new HttpError(500, 'internal'), invalid = () => new HttpError(400, 'validation'), denied = () => new HttpError(403, 'forbidden');
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const nonneg = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const statuses: StaffPayrollStatus[] = ['draft', 'confirmed', 'cancelled', 'voided'];
const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 200;
const day = (v: unknown): v is string => typeof v === 'string' && isIsoDate(v);
function row(v: unknown): StaffPayrollRow {
  if (!object(v) || !validId(v.payroll_id) || !validId(v.staff_member_id) || !nonneg(v.version) || v.version < 1 || typeof v.status !== 'string' || !statuses.includes(v.status as StaffPayrollStatus) || !text(v.pay_type) || !text(v.department_code) || !text(v.category_code) || !validCurrency(v.currency) || !nonneg(v.amount) || !day(v.period_start) || !day(v.period_end) || !(v.reason_code === null || typeof v.reason_code === 'string') || !(v.department_label === null || typeof v.department_label === 'string') || typeof v.created_at !== 'string') throw bad();
  return { payroll_id: v.payroll_id, version: v.version, status: v.status as StaffPayrollStatus, staff_member_id: v.staff_member_id, pay_type: v.pay_type, member_label: typeof v.member_label === 'string' ? v.member_label : null, department_code: v.department_code, department_label: v.department_label as string | null, category_code: v.category_code, currency: v.currency, amount: v.amount, period_start: v.period_start, period_end: v.period_end, reason_code: v.reason_code as string | null, created_at: v.created_at };
}
function page(v: unknown): StaffPayrollPage {
  if (!object(v) || !Array.isArray(v.payrolls) || v.payrolls.length > 100 || !(v.next_cursor === null || validId(v.next_cursor))) throw bad();
  const rows = v.payrolls.map(row);
  if (new Set(rows.map((r) => r.payroll_id)).size !== rows.length) throw bad();
  return { rows, next_cursor: v.next_cursor as string | null };
}
function payment(v: unknown): StaffPayrollPayment {
  if (!object(v) || !validId(v.payment_id) || !validCurrency(v.currency) || !nonneg(v.amount) || !day(v.payment_date) || typeof v.created_at !== 'string') throw bad();
  return { payment_id: v.payment_id, currency: v.currency, amount: v.amount, payment_date: v.payment_date, created_at: v.created_at };
}
function detail(v: unknown): StaffPayrollDetail {
  const base = row(v);
  if (!object(v) || !nonneg(v.paid_amount) || !nonneg(v.outstanding) || !Array.isArray(v.payments) || v.payments.length > 500) throw bad();
  return { ...base, paid_amount: v.paid_amount, outstanding: v.outstanding, payments: v.payments.map(payment) };
}
// رسايل التعارض بتيجي من السيرفر كأكواد؛ اللي مالوش نص هنا بياخد الرسالة العامة.
const STAFF_CONFLICTS: Readonly<Record<string, string>> = {
  ...PAYROLL_CONFLICTS,
  'staff payroll draft changed': 'اتغيّرت بيانات الاستحقاق. حمّل البيانات تاني قبل المحاولة.',
  'staff payroll period locked': 'الفترة المحاسبية مقفولة، فمفيش اعتماد. كلّم المالك لو لازم يتعمد.',
  'staff payroll period locked or unavailable': 'مش قادر أعكس الاعتماد: الفترة مقفولة أو اليوم قبل تاريخ الترحيل.',
  'staff payroll date is in the future': 'تاريخ نهاية الفترة في المستقبل، فمينفعش يتعمد.',
  'paid staff payroll cannot be voided': 'مينفعش أعكس اعتماد استحقاق عليه صرف مسجّل. اعكس الصرف الأول.',
  'staff payroll unavailable': 'الاستحقاق مش موجود أو مش متاح.',
  'staff payroll payment changed': 'اتغيّرت بيانات الصرف. حمّل البيانات تاني.',
  'staff payroll confirmation changed': 'اتغيّرت حالة الاستحقاق. حمّل البيانات تاني.',
  'staff payroll void changed': 'اتغيّرت حالة العكس. حمّل البيانات تاني.',
};
const RECORD_CONFLICT = 'معرفتش أكمّل العملية بسبب تعارض في السجل. حمّل البيانات تاني وحاول.';
async function call<T>(method: string, path: string, body: unknown, signal: AbortSignal, read: (v: unknown) => T): Promise<T> {
  try { return read(await api<unknown>(method, path, body, signal, STAFF_CONFLICTS)); }
  catch (e) {
    if (e instanceof HttpError && e.status === 403) throw denied();
    if (e instanceof HttpError && e.status === 404) throw new HttpError(404, 'not_found');
    if (e instanceof HttpError && e.status === 409) throw new HttpError(409, 'conflict', undefined, e.safeConflictMessage ?? RECORD_CONFLICT);
    throw e;
  }
}
const at = (id: string) => '/billing/staff-payroll/' + encodeURIComponent(id);
export async function listStaffPayroll(me: Me, signal: AbortSignal, cursor?: string): Promise<StaffPayrollPage> {
  if (!canReadStaffPayroll(me)) throw denied();
  const q = new URLSearchParams({ limit: '25' });
  if (cursor) { if (!validId(cursor)) throw invalid(); q.set('cursor', cursor); }
  return call('GET', '/billing/staff-payroll?' + q, undefined, signal, page);
}
export async function staffPayrollDetail(me: Me, id: string, signal: AbortSignal): Promise<StaffPayrollDetail> {
  if (!canReadStaffPayroll(me) || !validId(id)) throw denied();
  return call('GET', at(id), undefined, signal, detail);
}
function ack(v: unknown, id: string, version: number) {
  if (!object(v) || v.payroll_id !== id || !nonneg(v.version) || v.version !== version || !validId(v.journal_id)) throw bad();
  return { payroll_id: id, version, journal_id: v.journal_id };
}
export async function confirmStaffPayroll(me: Me, r: StaffPayrollRow, signal: AbortSignal) {
  if (!canSettleStaffPayroll(me)) throw denied();
  if (r.status !== 'draft' || !validId(r.payroll_id)) throw invalid();
  return ack(await call('POST', at(r.payroll_id) + '/confirm', { payroll_id: r.payroll_id, expected_version: r.version }, signal, (v) => v), r.payroll_id, r.version + 1);
}
export async function voidStaffPayroll(me: Me, r: StaffPayrollRow, reason: VoidReason, signal: AbortSignal) {
  if (!canSettleStaffPayroll(me)) throw denied();
  if (r.status !== 'confirmed' || !voidReasons.some(([key]) => key === reason)) throw invalid();
  return ack(await call('POST', at(r.payroll_id) + '/void', { payroll_id: r.payroll_id, expected_version: r.version, reason_code: reason }, signal, (v) => v), r.payroll_id, r.version + 1);
}
export async function payStaffPayroll(me: Me, d: StaffPayrollDetail, input: { amount: string; payment_date: string }, signal: AbortSignal) {
  if (!canPayStaffPayroll(me)) throw denied();
  const amount = parseMinor(input.amount);
  if (d.status !== 'confirmed' || !day(input.payment_date) || amount === null || amount <= 0 || amount > d.outstanding) throw invalid();
  const v = await call('POST', at(d.payroll_id) + '/payments', { payroll_id: d.payroll_id, currency: d.currency, amount, payment_date: input.payment_date, idempotency_key: crypto.randomUUID() }, signal, (x) => x);
  if (!object(v) || !validId(v.staff_payroll_payment_id)) throw bad();
  return { payment_id: v.staff_payroll_payment_id as string };
}
