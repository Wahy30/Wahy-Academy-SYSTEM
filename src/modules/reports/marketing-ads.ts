// Marketing sees AD-ONLY metrics per campaign and fixed Cairo month at k
// (settings reports.small_sample_k, code floor 10): cost per conversation, cost per qualified lead, cost per trial,
// cost per paying family (ads only — never labelled CAC), first-month ROAS rounded to 1 decimal, and monthly hours
// added per dollar (total row only). Full CAC, LTV and payback stay owner/admin (accountant when that role exists);
// marketing gets 403 there, and this response carries no sales cost, salary, commission, margin or LTV field at all.
// Any group under k shows small_sample with no number; a total that would expose a single hidden campaign is
// suppressed too. Fixed monthly cohorts only (no free date pickers). Like full CAC today, a closed month with
// incomplete spend day coverage makes the ad-only numbers unavailable; an open month reports counts only.
import { CAIRO_TZ, zonedToUtc } from '../../shared/time';
import { hoursReport, HoursReportLimitError } from '../subscriptions/queries';
import { adsReportData } from './ads';
import { requireReportsReader } from './marketing-revenue';
import { monthParam, type Ctx } from './service';
import { monthDayCoverage } from './spend-coverage';
import { smallSampleK } from './small-sample';

const COUNT_KEYS = ['conversations', 'qualified', 'trials_booked', 'trials_attended', 'paid_families'] as const;
type CountKey = (typeof COUNT_KEYS)[number];
type Count = { value: number | null; small_sample: boolean };
type Reason = null | 'zero_denominator' | 'missing_exchange_rate' | 'missing_source' | 'incomplete_period' | 'source_limit_exceeded';
type Metric = { value: number | null; small_sample: boolean; reason: Reason };

const countOut = (n: number, hide: boolean): Count => hide ? { value: null, small_sample: true } : { value: n, small_sample: false };

function costMetric(spendUsd: number | null, c: Count, ok: boolean, closed: boolean): Metric {
  if (c.small_sample) return { value: null, small_sample: true, reason: null };
  if (!closed) return { value: null, small_sample: false, reason: 'incomplete_period' };
  if (!ok) return { value: null, small_sample: false, reason: 'missing_source' };
  if (spendUsd === null) return { value: null, small_sample: false, reason: 'missing_exchange_rate' };
  if (c.value === 0) return { value: null, small_sample: false, reason: 'zero_denominator' };
  return { value: Math.round(spendUsd / c.value!), small_sample: false, reason: null };
}
function roasMetric(revenueUsd: number | null, spendUsd: number | null, paid: Count, ok: boolean, closed: boolean): Metric {
  if (paid.small_sample) return { value: null, small_sample: true, reason: null };
  if (!closed) return { value: null, small_sample: false, reason: 'incomplete_period' };
  if (!ok) return { value: null, small_sample: false, reason: 'missing_source' };
  if (revenueUsd === null || spendUsd === null) return { value: null, small_sample: false, reason: 'missing_exchange_rate' };
  if (spendUsd === 0) return { value: null, small_sample: false, reason: 'zero_denominator' };
  // ROAS على خانة عشرية واحدة (حكم المراجعة).
  return { value: Math.round((revenueUsd / spendUsd) * 10) / 10, small_sample: false, reason: null };
}

interface RowView {
  campaign_id: string | null; name: string | null;
  spend: { native_minor: number; currency: 'USD' | 'EGP' | null; usd_minor: number | null };
  counts: Record<CountKey, Count>;
  metrics: {
    cost_per_conversation: Metric; cost_per_qualified_lead: Metric; cost_per_trial_booked: Metric; cost_per_trial_attended: Metric;
    cost_per_paying_family_ads_only: Metric; roas_first_month: Metric;
  };
}

export async function marketingAds(ctx: Ctx, q: Record<string, string[] | undefined>, now = new Date()) {
  await requireReportsReader(ctx);
  const month = monthParam(q), y = Number(month.slice(0, 4)), m = Number(month.slice(5));
  const from = month + '-01', to = m === 12 ? (y + 1) + '-01-01' : y + '-' + String(m + 1).padStart(2, '0') + '-01';
  const closed = zonedToUtc(to, '00:00', CAIRO_TZ).toISOString() <= now.toISOString();
  const k = await smallSampleK(ctx.db);
  const data = await adsReportData(ctx.db, from, to, 'campaign');
  // تغطية أيام الصرف لكل حساب، زي الـ CAC الكامل بالظبط: شهر مقفول من غير تغطية كاملة ← الأرقام الإعلانية غير متاحة.
  let coverageOk = true;
  if (closed) {
    const [usd, egp] = await Promise.all([monthDayCoverage(ctx.db, 'usd', month, now), monthDayCoverage(ctx.db, 'egp', month, now)]);
    coverageOk = usd.day_coverage_complete && egp.day_coverage_complete;
  }
  // صفوف فاضية تمامًا (صرف ومحادثات وانطباعات صفر ومفيش سيستم) مابتحملش معلومة وتتحذف — بتظهر من صفوف تغطية الأيام.
  const raw = data.rows.filter((r) => !(r.meta.spend_native_minor === 0 && r.meta.conversations === 0 && r.meta.leads === 0 && r.meta.impressions === 0 && r.system.conversations === 0 && r.system.paid_families === 0)).map((r) => ({
    campaign_id: r.campaign_id, name: r.name,
    spend: { native_minor: r.meta.spend_native_minor, currency: r.meta.spend_currency, usd_minor: r.meta.spend_usd_minor },
    counts: {
      conversations: r.system.conversations, qualified: r.system.qualified, trials_booked: r.system.trials_booked,
      trials_attended: r.system.trials_attended, paid_families: r.system.paid_families,
    } as Record<CountKey, number>,
    revenue_usd_minor: r.system.first_payment_usd_minor,
  }));
  // لكل مقياس: لو بالظبط حملة واحدة مخفية، الإجمالي بيتخفي كمان عشان ميكشفهاش بالطرح (زي سطح الإيراد).
  const hidden: Record<CountKey, number> = { conversations: 0, qualified: 0, trials_booked: 0, trials_attended: 0, paid_families: 0 };
  for (const r of raw) for (const key of COUNT_KEYS) if (r.counts[key] < k) hidden[key]++;
  const view = (r: (typeof raw)[number], totalHidden: Record<CountKey, boolean>): RowView => {
    const counts = Object.fromEntries(COUNT_KEYS.map((key) => [key, countOut(r.counts[key], r.counts[key] < k || totalHidden[key])])) as Record<CountKey, Count>;
    return {
      campaign_id: r.campaign_id, name: r.name, spend: r.spend, counts,
      metrics: {
        cost_per_conversation: costMetric(r.spend.usd_minor, counts.conversations, coverageOk, closed),
        cost_per_qualified_lead: costMetric(r.spend.usd_minor, counts.qualified, coverageOk, closed),
        cost_per_trial_booked: costMetric(r.spend.usd_minor, counts.trials_booked, coverageOk, closed),
        cost_per_trial_attended: costMetric(r.spend.usd_minor, counts.trials_attended, coverageOk, closed),
        cost_per_paying_family_ads_only: costMetric(r.spend.usd_minor, counts.paid_families, coverageOk, closed),
        roas_first_month: roasMetric(r.revenue_usd_minor, r.spend.usd_minor, counts.paid_families, coverageOk, closed),
      },
    };
  };
  const noHide: Record<CountKey, boolean> = { conversations: false, qualified: false, trials_booked: false, trials_attended: false, paid_families: false };
  const rows = raw.map((r) => view(r, noHide));
  const t = data.total;
  const totalRaw = {
    campaign_id: null, name: null,
    spend: { native_minor: t.meta.spend_native_minor, currency: t.meta.spend_currency, usd_minor: t.meta.spend_usd_minor },
    counts: {
      conversations: t.system.conversations, qualified: t.system.qualified, trials_booked: t.system.trials_booked,
      trials_attended: t.system.trials_attended, paid_families: t.system.paid_families,
    } as Record<CountKey, number>,
    revenue_usd_minor: t.system.first_payment_usd_minor,
  };
  const totalHide = Object.fromEntries(COUNT_KEYS.map((key) => [key, hidden[key] === 1])) as Record<CountKey, boolean>;
  const total = view(totalRaw, totalHide);
  // الساعات المضافة في الشهر لكل دولار صرف إعلاني (صف الإجمالي بس — مابتتوزعش على الحملات).
  let hours: Metric = { value: null, small_sample: false, reason: 'missing_source' };
  if (!closed) hours = { value: null, small_sample: false, reason: 'incomplete_period' };
  else if (coverageOk && total.spend.usd_minor !== null) {
    if (total.spend.usd_minor === 0) hours = { value: null, small_sample: false, reason: 'zero_denominator' };
    else {
      try {
        const h = await hoursReport(ctx.db, month, 1000);
        // القاعدة نفسها زي باقي الأرقام: لو الأسر اللي زادت ساعاتها أقل من k، النسبة ممكن تفضح ساعات أسرة واحدة جنب الصرف المنشور.
        const [y2, m2] = month.split('-').map(Number), ms = month + '-01', mnext = m2 === 12 ? `${y2! + 1}-01-01` : `${y2}-${String(m2! + 1).padStart(2, '0')}-01`;
        const contributing = (await ctx.db.prepare(
          `SELECT COUNT(DISTINCT c.family_id) AS n FROM subscriptions s JOIN children c ON c.id = s.child_id JOIN packages p ON p.id = s.package_id
           LEFT JOIN subscriptions o ON o.id = s.replaces_subscription_id LEFT JOIN packages op ON op.id = o.package_id
           WHERE s.deleted_at IS NULL AND s.start_date >= ?1 AND s.start_date < ?2
             AND (s.replaces_subscription_id IS NULL OR p.lesson_minutes * p.lessons_per_week > op.lesson_minutes * op.lessons_per_week)`,
        ).bind(ms, mnext).first<{ n: number }>())?.n ?? 0;
        if (h.added_hours > 0 && contributing < k) hours = { value: null, small_sample: true, reason: null };
        else hours = { value: Math.round((h.added_hours / (total.spend.usd_minor / 100)) * 100) / 100, small_sample: false, reason: null };
      } catch (e) {
        if (!(e instanceof HoursReportLimitError)) throw e;
        hours = { value: null, small_sample: false, reason: 'source_limit_exceeded' };
      }
    }
  }
  return {
    month, timezone: CAIRO_TZ, level: 'campaign' as const, basis: 'first_conversation' as const, currency: 'USD' as const, k, closed,
    spend_basis: 'EGP spend is spend_charged (VAT + bank fees) converted at the latest EGP/USD rate on or before each day; revenue is first payments in USD terms. Spend comes only from synced Meta campaign spend (ad_spend_daily); manual account-level spend entries are not included in this report',
    rows, total: { ...total, metrics: { ...total.metrics, hours_added_per_dollar: hours } },
    note: 'ads-only view: "cost per paying family (ads only)" is ad spend divided by paying families, not the full acquisition cost. Chargebacks subtract from revenue once the chargeback type lands (م34).',
  };
}
