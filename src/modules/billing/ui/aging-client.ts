// تقرير أعمار الديون (بند م20): قراءة بحتة — مفيش أي كتابة، والأرقام جاية من نفس تعبير الباقي المستخدم في الدفاتر.
import { api, HttpError, type Me } from '../../../web/api';
import { permissionScope } from '../../../web/access';

export const AGING_BUCKETS = ['not_due', '0_30', '31_60', '61_90', 'over_90'] as const;
export type AgingBucket = typeof AGING_BUCKETS[number];
export type AgingCur = 'USD' | 'EGP';
export interface AgingRow { family_id: string; family_name: string | null; amounts: Record<AgingBucket, number>; total: number; invoices: number }
export interface AgingReport {
  currency: AgingCur; as_of: string; period_start: string | null; period_end: string | null;
  buckets: AgingBucket[]; rows: AgingRow[]; totals: Record<AgingBucket, number> & { total: number };
  invoice_count: number; truncated: boolean;
}
/** نفس شرط الراوت على السيرفر: المالك والمحاسب بس، وبصلاحية قراءة الفواتير كاملة. */
export const canReadAging = (me: Me) => ['owner', 'accountant'].includes(me.user.role) && permissionScope(me, 'billing.read') === 'all';
const bad = () => new HttpError(500, 'internal');
const int = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
export async function loadAging(me: Me, p: { currency: AgingCur; as_of: string; period_start: string; period_end: string }, signal: AbortSignal): Promise<AgingReport> {
  if (!canReadAging(me)) throw new HttpError(403, 'forbidden');
  const q = new URLSearchParams({ currency: p.currency, as_of: p.as_of });
  if (p.period_start) q.set('period_start', p.period_start);
  if (p.period_end) q.set('period_end', p.period_end);
  const r = await api<AgingReport>('GET', '/billing/aging?' + q.toString(), undefined, signal);
  // أي شكل مش متوقع ← «مش متاح» بدل جدول فاضي يبان كأنه مفيش مديونية.
  if (!r || !Array.isArray(r.rows) || !r.totals || !int(r.invoice_count) || typeof r.truncated !== 'boolean'
    || r.rows.some((x) => AGING_BUCKETS.some((b) => !int(x.amounts?.[b])) || !int(x.total) || !int(x.invoices))) throw bad();
  return r;
}
