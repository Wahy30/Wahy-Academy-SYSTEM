// الصرف الإعلاني (Phase G): قايمة المستندات وتفاصيلها وترحيلها وتأجيلها. البوابات من contracts/ad-spend-access
// مفتاح بمفتاح — قراءة للمالك والأدمن والمحاسب والتسويق، وكتابة/ترحيل للمالك بس.
import { api, HttpError, type Me } from '../../../web/api';
import { permissionScope } from '../../../web/access';
import { adSpendAllowed } from '../../../contracts/ad-spend-access';
import type { Currency } from '../../../contracts/types';
import { isIsoDate } from '../../../shared/time';
import { validId, validCurrency } from './client';
import { parseMinor } from './money';

export const canReadAdSpend = (me: Me) => adSpendAllowed('read', me.user.role, (p) => permissionScope(me, p));
export const canWriteAdSpend = (me: Me) => adSpendAllowed('write', me.user.role, (p) => permissionScope(me, p));

/** اسم الحساب الإعلاني بييجي من السيرفر (account_label) — الشاشة مبتعرفش أسماء منصات ولا بتبني خريطة. */
export interface AdSpendEntryRow { id: string; account_id: string; account_version: number; day: string; campaign_key: string; currency: Currency; amount: number; kind: 'base' | 'adjustment'; source: 'api' | 'manual'; reason_code: string | null; observed_at: string; journal_id: string | null; posting_date: string | null; posting_reason: string | null; account_label: string }
export interface AdSpendJournal { id: string; posting_date: string; currency: Currency; status: string }
export interface AdSpendEntryDetail extends AdSpendEntryRow { journal: AdSpendJournal | null; period_locked: boolean }
export interface AdSpendPage { rows: AdSpendEntryRow[]; next_cursor: string | null }
export interface AdSpendFilter { account_id?: string; from?: string; to?: string; posted?: '' | 'posted' | 'unposted' }
export interface AdSpendDeferReason { code: string; label: string }
export const AD_SPEND_PAGE_SIZES = [25, 50, 100] as const;

const bad = () => new HttpError(500, 'internal'), denied = () => new HttpError(403, 'forbidden');
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const int = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
function row(v: unknown): AdSpendEntryRow {
  if (!object(v) || !validId(v.id) || !validId(v.account_id) || !int(v.account_version) || typeof v.day !== 'string' || !isIsoDate(v.day) || typeof v.campaign_key !== 'string' || !validCurrency(v.currency) || !int(v.amount) || (v.kind !== 'base' && v.kind !== 'adjustment') || (v.source !== 'api' && v.source !== 'manual') || !(v.reason_code === null || typeof v.reason_code === 'string') || typeof v.observed_at !== 'string' || !(v.journal_id === null || validId(v.journal_id)) || !(v.posting_date === null || typeof v.posting_date === 'string') || !(v.posting_reason === null || typeof v.posting_reason === 'string') || typeof v.account_label !== 'string' || !v.account_label.trim()) throw bad();
  return { id: v.id, account_id: v.account_id, account_version: v.account_version, day: v.day, campaign_key: v.campaign_key, currency: v.currency, amount: v.amount, kind: v.kind, source: v.source, reason_code: v.reason_code as string | null, observed_at: v.observed_at, journal_id: v.journal_id as string | null, posting_date: v.posting_date as string | null, posting_reason: v.posting_reason as string | null, account_label: v.account_label };
}
export async function listAdSpendEntries(me: Me, filter: AdSpendFilter, opts: { limit: number; cursor?: string }, signal: AbortSignal): Promise<AdSpendPage> {
  if (!canReadAdSpend(me)) throw denied();
  if (!(AD_SPEND_PAGE_SIZES as readonly number[]).includes(opts.limit)) throw bad();
  const q = new URLSearchParams({ limit: String(opts.limit) });
  if (filter.account_id) { if (!validId(filter.account_id)) throw bad(); q.set('account_id', filter.account_id); }
  if (filter.from) q.set('from', filter.from);
  if (filter.to) q.set('to', filter.to);
  if (filter.posted) q.set('posted', filter.posted);
  if (opts.cursor) { if (!validId(opts.cursor)) throw bad(); q.set('cursor', opts.cursor); }
  const v = await api<unknown>('GET', '/billing/ad-spend/entries?' + q, undefined, signal);
  if (!object(v) || !Array.isArray(v.entries) || v.entries.length > 100 || !(v.next_cursor === null || validId(v.next_cursor))) throw bad();
  return { rows: v.entries.map(row), next_cursor: v.next_cursor as string | null };
}
/** مستند واحد + القيد اللي اترحّل عليه (لو اترحّل). */
export async function readAdSpendEntry(me: Me, id: string, signal: AbortSignal): Promise<AdSpendEntryDetail> {
  if (!canReadAdSpend(me) || !validId(id)) throw denied();
  const v = await api<unknown>('GET', '/billing/ad-spend/entries/' + encodeURIComponent(id), undefined, signal);
  const base = row(v);
  const raw = object(v) ? v.journal : null;
  const locked = object(v) ? v.period_locked : undefined;
  if (typeof locked !== 'boolean') throw bad();
  if (raw === null || raw === undefined) return { ...base, journal: null, period_locked: locked };
  if (!object(raw) || !validId(raw.id) || typeof raw.posting_date !== 'string' || !isIsoDate(raw.posting_date) || !validCurrency(raw.currency) || typeof raw.status !== 'string') throw bad();
  return { ...base, journal: { id: raw.id, posting_date: raw.posting_date, currency: raw.currency, status: raw.status }, period_locked: locked };
}
/** أسباب التأجيل: القايمة من السيرفر (GET /billing/ad-spend/defer-reasons) — مفيش قايمة مكتوبة بإيد هنا. */
export async function adSpendDeferReasons(me: Me, signal: AbortSignal): Promise<AdSpendDeferReason[]> {
  if (!canReadAdSpend(me)) throw denied();
  const v = await api<unknown>('GET', '/billing/ad-spend/defer-reasons', undefined, signal);
  if (!object(v) || !Array.isArray(v.reasons) || v.reasons.length === 0) throw bad();
  const out = v.reasons.map((r) => {
    if (!object(r) || typeof r.code !== 'string' || !/^[a-z0-9_]{1,64}$/.test(r.code) || typeof r.label !== 'string' || !r.label.trim()) throw bad();
    return { code: r.code, label: r.label };
  });
  if (new Set(out.map((r) => r.code)).size !== out.length) throw bad();
  return out;
}
async function write(path: string, body: unknown, signal: AbortSignal) {
  try { return await api<unknown>('POST', path, body, signal); }
  catch (e) { if (e instanceof HttpError && e.status === 403) throw denied(); throw e; }
}
const at = (id: string) => '/billing/ad-spend/entries/' + encodeURIComponent(id);
export async function postAdSpendEntry(me: Me, id: string, signal: AbortSignal) {
  if (!canWriteAdSpend(me) || !validId(id)) throw denied();
  const v = await write(at(id) + '/post', {}, signal);
  if (!object(v) || !(v.journal_id === null || validId(v.journal_id))) throw bad();
  return { journal_id: v.journal_id as string | null, inserted: v.inserted === true };
}
export async function deferAdSpendEntry(me: Me, id: string, reason: string, signal: AbortSignal) {
  if (!canWriteAdSpend(me) || !validId(id)) throw denied();
  if (!/^[a-z0-9_]{1,64}$/.test(reason)) throw bad();
  const v = await write(at(id) + '/defer', { reason_code: reason }, signal);
  if (!object(v) || !validId(v.journal_id)) throw bad();
  return { journal_id: v.journal_id };
}
export { parseMinor };
