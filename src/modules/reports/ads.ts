// المرحلة ٣ (CLAUDE.md §١٢): مؤشرات الإعلانات + مطابقة ميتا بالأكاديمية لكل حملة/مجموعة/إعلان.
// - الطريقة: **بتاريخ أول محادثة** (أول لمسة إعلان `ads_attribution.touch='first'` في الفترة) — دي اللي بنحكم بيها على الإعلانات (قاعدة التقارير ٢).
// - الصرف من ad_spend_daily لنفس الفترة (بتاريخ اليوم بتوقيت القاهرة). المصري بـ spend_charged (شامل VAT ومصاريف البنك) بسعر صرف اليوم (قاعدة ٤).
// - كل رقم جنبه مصدره: meta = اللي ميتا قالته، system = اللي حصل فعلًا (قاعدة ١). أقل من ٢٠ حالة ← small_sample (قاعدة ٣).
// - التحويل النهائي = أول دفعة (القاعدة الذهبية). ROAS أول شهر = إيراد أول دفعة من الأسر دي ÷ الصرف.
// - CAC = (الصرف + تكلفة المبيعات) ÷ الأسر المدفوعة. تكلفة المبيعات أوتوماتيك من مرتبات أقسام الاكتساب المؤكدة (salesCostByCurrency)،
//   الجنيه بسعر صرف آخر يوم في الشهر. أي شهر في الفترة من غير مرتبات مؤكدة ← unavailable.
import { DIRECTION_BOUNDS } from '../billing/exchange-rates';
import type { ApiErrorReason } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import { cashCorrectedExists, POSTED_NOW } from './cash-corrected';
import { ApiError, type Authorization } from '../../contracts/api';
import { effectiveScope } from '../../contracts/effective-grants';
import { STAGE_KEYS } from '../../contracts/types';
import { getUserRef } from '../core/queries';
import { addDays, CAIRO_TZ, isIsoDate, localDate, zonedToUtc } from '../../shared/time';
import { salesCostByCurrency } from './decision-route';

export type AdsLevel = 'campaign' | 'adset' | 'ad';
export const ADS_MAX_DAYS = 92;
const SMALL = 20;
// «مؤهل» = الكارت وصل لـ qualified أو أي مرحلة بيعية بعدها في أي وقت (من stage_history — مش المرحلة الحالية).
const QUALIFIED_OR_LATER = STAGE_KEYS.slice(STAGE_KEYS.indexOf('qualified')).filter((k) => k !== 'lost' && k !== 'disqualified');

type Metric = { value: number | null; source: 'meta' | 'system' | 'meta+system'; small_sample: boolean; reason: null | 'zero_denominator' | 'missing_exchange_rate' | 'sales_cost_missing' };
export interface AdsRow {
  ad_account: 'usd' | 'egp' | null; campaign_id: string | null; adset_id: string | null; ad_id: string | null; name: string | null;
  meta: { spend_native_minor: number; spend_currency: 'USD' | 'EGP' | null; spend_usd_minor: number | null; conversations: number; leads: number; impressions: number };
  system: { conversations: number; qualified: number; trials_booked: number; trials_attended: number; paid_families: number; first_payment_usd_minor: number | null };
  metrics: Record<'cost_per_conversation' | 'cpql' | 'cost_per_trial_booked' | 'cost_per_trial_attended' | 'cost_per_paid_family' | 'roas_first_month' | 'attendance_rate' | 'paid_conversion', Metric>;
  reconciliation: { conversations_gap: number; leads_vs_qualified_gap: number };
}

/** Usable rows for the two supported directions, up to the latest date any conversion in the report needs (maxDate, inclusive). toUsdMinor still picks the latest row at or before each transaction date, so nothing after maxDate can change a result. */
export async function loadAdsRates(db: D1Database, maxDate?: string): Promise<Rate[]> {
  const pairs = Object.keys(DIRECTION_BOUNDS);
  const sql = `SELECT id, from_currency, to_currency, effective_date, rate_scaled FROM exchange_rates WHERE status <> 'held' AND (from_currency || ':' || to_currency) IN (${pairs.map(() => '?').join(',')})${maxDate ? ` AND effective_date <= ?${pairs.length + 1}` : ''}`;
  return (await db.prepare(sql).bind(...pairs, ...(maxDate ? [maxDate] : [])).all<Rate>()).results;
}
/** Cairo accounting date of a stored UTC payment timestamp (not its first 10 characters). null when unparseable. */
export function paymentCairoDate(paidAt: string): string | null {
  const t = new Date(paidAt);
  return Number.isNaN(t.getTime()) ? null : localDate(t, CAIRO_TZ);
}
const fail = (m: string, reason: ApiErrorReason, field?: string): never => { throw new ApiError('validation', m, reason, field); };
type Rate = { id?: string; from_currency: string; to_currency: string; effective_date: string; rate_scaled: number };

/** EGP → USD بأحدث سعر قبل/في التاريخ (أي اتجاه متسجل). null = مفيش سعر. */
export function toUsdMinor(minor: number, currency: string, date: string, rates: readonly Rate[]): number | null {
  if (currency === 'USD') return minor;
  if (currency !== 'EGP') return null;
  let best: Rate | null = null;
  // تدقيق ٣٠ M4/مراجعة جزء ٢٣ N1: صف خارج حدود اتجاهه (موروث ما قبل الحارس) ميدخلش في التقييم — مفيش سعر سليم يبقى unavailable مش رقم غلط.
  for (const r of rates) {
    const b = DIRECTION_BOUNDS[r.from_currency + ':' + r.to_currency];
    if (!b || !Number.isSafeInteger(r.rate_scaled) || r.rate_scaled < b[0] || r.rate_scaled > b[1]) continue; // تدقيق ٣٣ L2: اتجاه مجهول (من غير حدود) بيتخطى — fail closed
    if (r.effective_date <= date && (!best || r.effective_date > best.effective_date || (r.effective_date === best.effective_date && (r.id ?? '') > (best.id ?? '')))) best = r; // same day: latest-created id wins, same as ORDER BY effective_date DESC, id DESC elsewhere
  }
  if (!best) return null;
  const m = BigInt(minor), k = BigInt(best.rate_scaled), S = 1_000_000n;
  // تقريب لأقرب سنت.
  return best.from_currency === 'EGP' ? Number((2n * m * k + S) / (2n * S)) : Number((2n * m * S + k) / (2n * k));
}
const ratio = (n: number | null, d: number, source: Metric['source'], dn = d): Metric =>
  n === null ? { value: null, source, small_sample: dn < SMALL, reason: 'missing_exchange_rate' }
    : d === 0 ? { value: null, source, small_sample: true, reason: 'zero_denominator' }
    : { value: Math.round(n / d), source, small_sample: dn < SMALL, reason: null };
const rate = (n: number | null, d: number | null, source: Metric['source'], dn: number): Metric =>
  n === null || d === null ? { value: null, source, small_sample: dn < SMALL, reason: 'missing_exchange_rate' }
    : d === 0 ? { value: null, source, small_sample: true, reason: 'zero_denominator' }
    : { value: Math.round((n / d) * 10000) / 10000, source, small_sample: dn < SMALL, reason: null };

async function requireAdsReader(db: D1Database, auth: Authorization) {
  if (auth.permission !== 'reports.read' || auth.scope !== 'all') throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  const p = auth.principal;
  // الصرف الإعلاني وتقاريره (CLAUDE.md §١١): المالك والإدارة بس. التسويق ياخد سطح الأرقام الإعلانية فقط
  // /reports/marketing-ads (التقرير ده فيه CAC كامل وتكلفة مبيعات ← ممنوع على التسويق).
  // المبيعات «أرقام الفريق» بس ← ممنوع هنا.
  if (p.kind !== 'user' || !['owner', 'admin'].includes(p.role) || effectiveScope(p, 'adSpend.read') !== 'all') throw new ApiError('forbidden', REASON_TEXT.report_role_unavailable, 'report_role_unavailable');
  const u = await getUserRef(db, p.userId);
  if (!u?.active || u.role !== p.role) throw new ApiError('forbidden', REASON_TEXT.report_role_unavailable, 'report_role_unavailable');
}

const keyCols = (level: AdsLevel) => level === 'campaign' ? ['campaign_id'] : level === 'adset' ? ['campaign_id', 'adset_id'] : ['campaign_id', 'adset_id', 'ad_id'];

export async function adsReport(ctx: { db: D1Database; auth: Authorization }, q: Record<string, string[] | undefined>) {
  await requireAdsReader(ctx.db, ctx.auth);
  // قرار الرسائل ٧ ديسمبر ٢٠٢٦: الرسالة بتسمّي البارامتر الغلط والبديل المتاح، ومفيش نص إنجليزي.
  const extra = Object.keys(q).find((k) => !['from', 'to', 'level'].includes(k));
  if (extra) fail(`البارامتر «${extra}» مش مدعوم في التقرير ده. المتاح: from، to، level.`, 'query_param_unsupported');
  const repeated = ['from', 'to', 'level'].find((k) => (q[k]?.length ?? 0) > 1);
  if (repeated) fail(`البارامتر «${repeated}» لازم يتبعت مرة واحدة بس.`, 'query_param_unsupported');
  const from = q.from?.[0], to = q.to?.[0], level = (q.level?.[0] ?? 'campaign') as AdsLevel;
  if (!isIsoDate(from) || !isIsoDate(to)) fail(`البارامتر «${!isIsoDate(from) ? 'from' : 'to'}» لازم يكون تاريخ صحيح بالشكل YYYY-MM-DD بتوقيت القاهرة.`, 'field_invalid_format');
  const days = (Date.parse(to!) - Date.parse(from!)) / 86_400_000;
  if (days <= 0 || days > ADS_MAX_DAYS) fail('البارامترين «from» و«to» لازم يعرّفوا فترة موجبة، و«to» حصري، بأقصى 92 يوم.', 'value_out_of_range');
  if (!['campaign', 'adset', 'ad'].includes(level)) fail('البارامتر «level» لازم يكون campaign أو adset أو ad.', 'field_invalid_format', 'level');
  return adsReportData(ctx.db, from!, to!, level);
}

// الحساب نفسه من غير فحص صلاحيات: النداء الداخلي لسطح التسويق /reports/marketing-ads اللي بيفلتر الحقول بعد كده.
export async function adsReportData(db: D1Database, from: string, to: string, level: AdsLevel) {
  const ctx = { db };
  const fromUtc = zonedToUtc(from, '00:00', CAIRO_TZ).toISOString(), toUtc = zonedToUtc(to, '00:00', CAIRO_TZ).toISOString();
  const cols = keyCols(level);
  // الإسناد من respond.io ساعات بيجيب ad_id بس ← الحملة والمجموعة والحساب بيتكملوا من صفوف الصرف اللي فيها نفس الإعلان.
  const attrKey = ['ad_account', ...cols].map((c, i) => `COALESCE(NULLIF(a.${c}, ''), m.${c === 'ad_account' ? 'account' : c}) AS k${i}`).join(', ');
  const nameCol = level === 'campaign' ? 'campaign_name' : level === 'adset' ? 'adset_name' : 'ad_name';

  // ===== السيستم: الأسر اللي أول لمسة إعلان ليها في الفترة (بالكارت النهائي بعد الدمج) =====
  const system = (await ctx.db.prepare(
    `WITH RECURSIVE family_roots(id, family_id) AS (
       SELECT id, id FROM families WHERE merged_into_id IS NULL AND deleted_at IS NULL
       UNION SELECT f.id, r.family_id FROM families f JOIN family_roots r ON f.merged_into_id = r.id),
     ranked AS (
       SELECT r.family_id, ${attrKey}, a.${nameCol} AS name, a.clicked_at,
         ROW_NUMBER() OVER (PARTITION BY r.family_id ORDER BY a.clicked_at, a.id) AS rn
       FROM ads_attribution a JOIN family_roots r ON r.id = a.family_id
       LEFT JOIN (SELECT ad_id, MIN(account) AS account, MIN(campaign_id) AS campaign_id, MIN(adset_id) AS adset_id FROM ad_spend_daily
                  WHERE ad_id <> '' AND deleted_at IS NULL GROUP BY ad_id) m ON m.ad_id = a.ad_id
       WHERE a.touch = 'first' AND a.deleted_at IS NULL),
     cohort AS (SELECT * FROM ranked WHERE rn = 1 AND clicked_at >= ?1 AND clicked_at < ?2),
     facts AS (
       SELECT c.*,
         EXISTS (SELECT 1 FROM stage_history h JOIN family_roots r ON r.id = h.family_id WHERE r.family_id = c.family_id AND h.to_stage_key IN (SELECT value FROM json_each(?3))) AS qualified,
         EXISTS (SELECT 1 FROM trials t JOIN family_roots r ON r.id = t.family_id WHERE r.family_id = c.family_id AND t.deleted_at IS NULL) AS booked,
         EXISTS (SELECT 1 FROM trials t JOIN family_roots r ON r.id = t.family_id WHERE r.family_id = c.family_id AND t.deleted_at IS NULL AND t.status = 'attended') AS attended,
         (SELECT p.amount || '|' || p.currency || '|' || p.paid_at FROM payments p JOIN family_roots r ON r.id = p.family_id
            WHERE r.family_id = c.family_id AND p.kind = 'payment' AND p.deleted_at IS NULL AND NOT ${cashCorrectedExists(POSTED_NOW)} ORDER BY p.paid_at, p.id LIMIT 1) AS first_payment
       FROM cohort c)
     SELECT ${cols.map((_, i) => `k${i + 1}`).join(', ')}, k0, MAX(name) AS name, COUNT(*) AS conversations, SUM(qualified) AS qualified, SUM(booked) AS booked, SUM(attended) AS attended,
       COUNT(first_payment) AS paid, json_group_array(first_payment) AS payments
     FROM facts GROUP BY k0, ${cols.map((_, i) => `k${i + 1}`).join(', ')}`,
  ).bind(fromUtc, toUtc, JSON.stringify(QUALIFIED_OR_LATER)).all<Record<string, unknown>>()).results;

  // ===== ميتا: الصرف والمحادثات والـ leads اللي ميتا قالتها لنفس الفترة =====
  const spend = (await ctx.db.prepare(
    `SELECT account AS k0, ${cols.map((c, i) => `NULLIF(${c}, '') AS k${i + 1}`).join(', ')}, date, currency,
       SUM(CASE WHEN account = 'egp' THEN COALESCE(spend_charged, spend) ELSE spend END) AS spend, SUM(conversations) AS conversations, SUM(leads) AS leads, SUM(impressions) AS impressions
     FROM ad_spend_daily WHERE deleted_at IS NULL AND date >= ?1 AND date < ?2
     GROUP BY account, ${cols.map((_, i) => `k${i + 1}`).join(', ')}, date, currency`,
  ).bind(from, to).all<Record<string, unknown>>()).results;
  // Codex re-review on PR #25: held rates (jump over 3%, awaiting owner) are never usable, same as ledger conversions.
  // Bound the rate load by the latest date any conversion below needs: spend dates, first-payment (Cairo) dates, and the month-end sales-cost date of the last report month.
  let maxDate = addDays(addDays(to!, -1).slice(0, 7) + '-01', 40).slice(0, 7) + '-01'; maxDate = addDays(maxDate, -1);
  for (const s of spend) if (String(s.date) > maxDate) maxDate = String(s.date);
  for (const s of system) for (const p of JSON.parse(String(s.payments)) as (string | null)[]) { const d = p ? paymentCairoDate(p.split('|')[2] ?? '') : null; if (d && d > maxDate) maxDate = d; }
  const rates = await loadAdsRates(ctx.db, maxDate);

  const key = (r: Record<string, unknown>) => JSON.stringify([r.k0 ?? null, ...cols.map((_, i) => r['k' + (i + 1)] ?? null)]);
  const rows = new Map<string, AdsRow & { _usd: number | null; _rev: number | null }>();
  const blank = (r: Record<string, unknown>): AdsRow & { _usd: number | null; _rev: number | null } => ({
    ad_account: (r.k0 as 'usd' | 'egp' | null) ?? null, campaign_id: (r.k1 as string) ?? null, adset_id: level === 'campaign' ? null : (r.k2 as string) ?? null,
    ad_id: level === 'ad' ? (r.k3 as string) ?? null : null, name: null,
    meta: { spend_native_minor: 0, spend_currency: r.k0 === 'usd' ? 'USD' : r.k0 === 'egp' ? 'EGP' : null, spend_usd_minor: 0, conversations: 0, leads: 0, impressions: 0 },
    system: { conversations: 0, qualified: 0, trials_booked: 0, trials_attended: 0, paid_families: 0, first_payment_usd_minor: 0 },
    metrics: {} as AdsRow['metrics'], reconciliation: { conversations_gap: 0, leads_vs_qualified_gap: 0 }, _usd: 0, _rev: 0,
  });
  for (const s of spend) {
    const k = key(s); const row = rows.get(k) ?? blank(s); rows.set(k, row);
    const minor = Number(s.spend);
    row.meta.spend_native_minor += minor; row.meta.conversations += Number(s.conversations); row.meta.leads += Number(s.leads); row.meta.impressions += Number(s.impressions);
    const usd = toUsdMinor(minor, String(s.currency), String(s.date), rates);
    row._usd = row._usd === null || usd === null ? null : row._usd + usd;
  }
  for (const s of system) {
    const k = key(s); const row = rows.get(k) ?? blank(s); rows.set(k, row);
    row.name = (s.name as string) ?? null;
    row.system.conversations = Number(s.conversations); row.system.qualified = Number(s.qualified); row.system.trials_booked = Number(s.booked);
    row.system.trials_attended = Number(s.attended); row.system.paid_families = Number(s.paid);
    for (const p of JSON.parse(String(s.payments)) as (string | null)[]) {
      if (!p) continue;
      const [amount, currency, paidAt] = p.split('|') as [string, string, string];
      const date = paymentCairoDate(paidAt);
      const usd = date === null ? null : toUsdMinor(Number(amount), currency, date, rates);
      row._rev = row._rev === null || usd === null ? null : row._rev + usd;
    }
  }
  const finish = (row: AdsRow & { _usd: number | null; _rev: number | null }): AdsRow => {
    const { _usd, _rev, ...r } = row;
    r.meta.spend_usd_minor = _usd; r.system.first_payment_usd_minor = _rev;
    const sy = r.system;
    r.metrics = {
      cost_per_conversation: ratio(_usd, sy.conversations, 'meta+system'),
      cpql: ratio(_usd, sy.qualified, 'meta+system'),
      cost_per_trial_booked: ratio(_usd, sy.trials_booked, 'meta+system'),
      cost_per_trial_attended: ratio(_usd, sy.trials_attended, 'meta+system'),
      cost_per_paid_family: ratio(_usd, sy.paid_families, 'meta+system'),
      roas_first_month: rate(_rev, _usd, 'meta+system', sy.paid_families),
      attendance_rate: rate(sy.trials_attended, sy.trials_booked, 'system', sy.trials_booked),
      paid_conversion: rate(sy.paid_families, sy.conversations, 'system', sy.conversations),
    };
    r.reconciliation = { conversations_gap: sy.conversations - r.meta.conversations, leads_vs_qualified_gap: sy.qualified - r.meta.leads };
    return r;
  };
  const list = [...rows.values()].map(finish).sort((a, b) => (b.meta.spend_usd_minor ?? 0) - (a.meta.spend_usd_minor ?? 0) || b.system.conversations - a.system.conversations);

  // ===== الإجمالي + CAC =====
  const tot = blank({ k0: null });
  for (const r of list) {
    tot._usd = tot._usd === null || r.meta.spend_usd_minor === null ? null : tot._usd + r.meta.spend_usd_minor;
    tot._rev = tot._rev === null || r.system.first_payment_usd_minor === null ? null : tot._rev + r.system.first_payment_usd_minor;
    for (const k of ['conversations', 'leads', 'impressions'] as const) tot.meta[k] += r.meta[k];
    for (const k of ['conversations', 'qualified', 'trials_booked', 'trials_attended', 'paid_families'] as const) tot.system[k] += r.system[k];
  }
  const total = finish(tot);
  const months = new Set<string>(); for (let d = from!; d < to!; d = addDays(d, 1)) months.add(d.slice(0, 7));
  let salesCost: number | null = 0;
  let salesReason: Metric['reason'] = null;
  for (const m of months) {
    const v = await salesCostByCurrency(ctx.db, m);
    if (v === null) { salesCost = null; salesReason = 'sales_cost_missing'; break; }
    const monthEnd = addDays(m + '-01', 40).slice(0, 7) + '-01';
    for (const [cur, amount] of Object.entries(v)) {
      const usd = toUsdMinor(amount!, cur, addDays(monthEnd, -1), rates);
      if (usd === null) { salesCost = null; salesReason = 'missing_exchange_rate'; break; }
      salesCost = salesCost === null ? null : salesCost + usd;
    }
    if (salesCost === null) break;
  }
  const cac: Metric = salesCost === null ? { value: null, source: 'meta+system', small_sample: total.system.paid_families < SMALL, reason: salesReason }
    : ratio(total.meta.spend_usd_minor === null ? null : total.meta.spend_usd_minor + salesCost, total.system.paid_families, 'meta+system');
  return {
    period: { from, to, to_exclusive: true, timezone: CAIRO_TZ }, level, basis: 'first_conversation' as const, currency: 'USD' as const,
    spend_basis: { usd: 'spend', egp: 'spend_charged (VAT + bank fees), converted at the latest EGP/USD rate on or before each day' },
    rows: list, total: { ...total, metrics: { ...total.metrics, cac } }, sales_cost_usd_minor: salesCost,
  };
}