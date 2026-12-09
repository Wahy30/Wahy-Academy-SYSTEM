// Partial Task 10 — UNREVIEWED. Reuse only the owning modules' read-only queries.
import { ApiError, type Authorization } from '../../contracts/api';
import type { ApiErrorReason } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import { STAGE_KEYS, type StageKey } from '../../contracts/types';
import { CAIRO_TZ, cairoToday, isIsoDate, localDate, zonedToUtc } from '../../shared/time';
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { liveFunnelCounts, readFunnelSummary } from './daily-stats';
import { firstConversationCounts, funnelStageEvidence, funnelStageFamilies, undocumentedPathFamilies } from './first-conversation';
import { INITIAL_STAGE } from '../pipeline/keys';
import { hoursReport } from '../subscriptions/queries';
import { acquisitionQuery } from './acquisition';
import { effectiveScope } from '../../contracts/effective-grants';
import { getUserRef } from '../core/queries';
import { monthlyRevenueRows } from '../billing/queries';

export interface Ctx { db: D1Database; auth: Authorization }
type Params = Record<string, string[] | undefined>;
const MAX_RANGE_DAYS = 31;
// علامة التطوير اتشالت من جسم الرد (7 ديسمبر 2026): الرد للمالك مش لوحة مهام داخلية.
const meta = { source: 'system', timezone: CAIRO_TZ } as const;
const sample = (count: number) => ({ count, small_sample: count < 20 });
const fail = (message: string, reason: ApiErrorReason, field?: string): never => { throw new ApiError('validation', message, reason, field); };
const round2 = (n: number) => Math.round(n * 100) / 100;

/** The existing queries are global. TODO(owner): define sales team scope; never treat it as all or own. */
export function requireAll(auth: Authorization, allowed: readonly string[] = ['reports.read']) {
  // قرار 9 ديسمبر 2026: التقارير التنفيذية ليها صلاحية صريحة (reports.executive) مطابقة لحارسها (مالك/أدمن).
  if (!allowed.includes(auth.permission) || auth.scope !== 'all') throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
}
// قرار الرسائل ٧ ديسمبر ٢٠٢٦: مفيش نص إنجليزي ولا رفض مجهول — الرسالة بتسمّي البارامتر الغلط والبديل المتاح.
function exactParams(q: Params, keys: readonly string[]) {
  const unsupported = Object.keys(q).find((key) => !keys.includes(key));
  if (unsupported) fail(`البارامتر «${unsupported}» مش مدعوم في التقرير ده. المتاح: ${keys.join('، ')}.`, 'query_param_unsupported');
  const repeated = keys.find((key) => (q[key]?.length ?? 0) > 1);
  if (repeated) fail(`البارامتر «${repeated}» لازم يتبعت مرة واحدة بس.`, 'query_param_unsupported');
  const missing = keys.find((key) => q[key]?.length !== 1);
  if (missing) fail(`البارامتر «${missing}» مطلوب في التقرير ده.`, 'field_required');
}
function dateParam(name: string, value: string | undefined): string {
  if (!isIsoDate(value)) throw new ApiError('validation', REASON_TEXT.field_invalid_format, 'field_invalid_format', name);
  return value;
}
export function monthParam(q: Params): string {
  exactParams(q, ['month']);
  const value = q.month?.[0];
  // Keep previous/next month and the owning query's date arithmetic within four-digit years.
  if (!value || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value) || value < '1001-01' || value > '9998-12') fail('البارامتر «month» لازم يكون شهر صحيح بالشكل YYYY-MM بتوقيت القاهرة.', 'field_invalid_format', 'month');
  return value!;
}
function previousMonth(month: string): string {
  const y = Number(month.slice(0, 4)), m = Number(month.slice(5));
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}
export async function funnel(ctx: Ctx, q: Params) {
  requireAll(ctx.auth);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  exactParams(q, q.basis===undefined?['from','to']:['from','to','basis']);
  const basis=q.basis?.[0]??'event_date';
  if(basis!=='event_date'&&basis!=='first_conversation')return fail('البارامتر «basis» لازم يكون event_date أو first_conversation.', 'field_invalid_format', 'basis');
  const from = dateParam('from', q.from?.[0]), to = dateParam('to', q.to?.[0]);
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (days <= 0 || days > MAX_RANGE_DAYS) fail('البارامترين «from» و«to» لازم يعرّفوا فترة موجبة، و«to» حصري، بأقصى 31 يوم.', 'value_out_of_range');
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const stored = await readFunnelSummary(ctx.db, from, to,basis);
  // منطق العد التراكمي بيتغير، والملخص المخزّن ممكن يكون قديم أو لسه ما اتحسبش:
  // بنحسب لحظيًا من نفس المصدر بدل ما نعرض «غير متاح» أو أرقام قديمة.
  // قرار أحمد ٧ ديسمبر ٢٠٢٦: مفيش حالة «مش متاح» تفضل للأبد. لو الملخص اليومي مش محسوب، بنحسب لحظيًا
  // من نفس المصدر بدل ما نسيب التقرير معلّق على job.
  const result = stored ?? (basis === 'first_conversation'
    ? await firstConversationCounts(ctx.db, zonedToUtc(from, '00:00', CAIRO_TZ).toISOString(), zonedToUtc(to, '00:00', CAIRO_TZ).toISOString())
    : await liveFunnelCounts(ctx.db, from, to, 'event_date'));
  const report = {
    ...meta, basis, from, to, to_exclusive: true,
    entered: result?.entered ?? null, converted: result?.converted ?? null,
    summary_status: result === null ? 'unavailable' : 'available',
    samples: { entered: Object.fromEntries(STAGE_KEYS.map((key) => [key, result === null ? null : sample(result.entered[key] ?? 0)])), converted: result === null ? null : sample(result.converted) },
    // TODO(owner): distinguish first payment from renewal; do not silently redefine funnelCounts.
    converted_note: 'Distinct families entering paid or active during the period; a family can count again in a later period. Payment data is incomplete until billing.',
    entered_note: 'Stage history transitions only; initial card creation without a transition is not included. Samples count observed families, not a conversion-rate denominator.',
  };
  if(basis==='event_date')return report;
  const cohort_size=result===null?null:result.entered[INITIAL_STAGE]??0;
  const undocumented=result===null?null:await undocumentedPathFamilies(ctx.db,from,to);
  // تفصيل المراحل بيتحسب لحظيًا دايمًا (صغير ومباشر)، عشان أسطر «منهم …» تفضل صحى حتى لو الملخص مخزّن.
  const evidence=result===null?null:await funnelStageEvidence(ctx.db,zonedToUtc(from,'00:00',CAIRO_TZ).toISOString(),zonedToUtc(to,'00:00',CAIRO_TZ).toISOString());
  return {...report,cohort_size,undocumented_path_families:undocumented,stage_evidence:evidence,conversion_percent:result&&cohort_size?round2(100*(result.converted/cohort_size)):null,
    samples:{...report.samples,cohort:cohort_size===null?null:sample(cohort_size)},
    converted_note:'Cumulative cohort conversion: distinct cohort families that reached paid (active counts inside it), over the same cohort. Not a first-payment KPI.',
    entered_note:'First conversation is the earliest family creation in a merged lineage, by Cairo day. Cumulative: a family counts in every stage it reached or passed (creation counts as new_conversation, and a card sitting at a later stage counts from there). undocumented_path_families counts cohort families sitting at trial_booked or later with no recorded trial/offer transition.',
    proposal_status:'proposed by engineer, ChatGPT and Gemini; owners have NOT seen it'};
}
type Hours = Awaited<ReturnType<typeof hoursReport>>;
type Reason = Hours['stopped_by_reason'][number];
const reasonView = (row: Reason) => ({ stop_reason_key: row.stop_reason_key, count: row.count, hours: row.hours, small_sample: row.count < 20 });
const reasonSample = (rows: Reason[]) => sample(rows.reduce((n, row) => n + row.count, 0));

// قايمة الأسر ورا كل رقم في القمع (قرار الأربعة ٣:٤٤ م): نفس الفترة والفلاتر والصلاحيات، والعدّ من نفس استعلام الرقم.
// متاحة على أساس «أول محادثة» بس — أساس «تاريخ الحدث» أرقامه انتقالات مش فوج، فمفيش قايمة مطابقة ليه.
export async function funnelFamilies(ctx: Ctx, q: Params) {
  requireAll(ctx.auth);
  exactParams(q, ['from', 'to', 'stage']);
  const from = dateParam('from', q.from?.[0]), to = dateParam('to', q.to?.[0]);
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (days <= 0 || days > MAX_RANGE_DAYS) fail('البارامترين «from» و«to» لازم يعرّفوا فترة موجبة، و«to» حصري، بأقصى 31 يوم.', 'value_out_of_range');
  const stage = q.stage?.[0] ?? '';
  if (!STAGE_KEYS.includes(stage as StageKey)) fail('البارامتر «stage» مش من مراحل المسار المعروفة.', 'field_invalid_format', 'stage');
  const result = await funnelStageFamilies(ctx.db, zonedToUtc(from, '00:00', CAIRO_TZ).toISOString(), zonedToUtc(to, '00:00', CAIRO_TZ).toISOString(), stage as StageKey);
  return { ...meta, basis: 'first_conversation', from, to, to_exclusive: true, stage, count: result.count, returned: result.families.length, limit: result.limit, families: result.families };
}

export async function hours(ctx: Ctx, q: Params) {
  requireAll(ctx.auth);
  const month = monthParam(q), h = await hoursReport(ctx.db, month);
  return hoursView(h);
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export function hoursView(h: Hours) {
  // Explicit allowlist; no billing, prices, payroll, notes, or identifiers.
  const opening = sample(h.students_active_start), stopped = sample(h.students_stopped);
  return {
    ...meta, month: h.month, opening_hours: h.opening_hours, closing_hours: h.closing_hours,
    added_hours: h.added_hours, new_hours: h.new_hours, upgrade_hours: h.upgrade_hours,
    stopped_hours: h.stopped_hours, lost_hours: h.lost_hours, lost_from_opening_hours: h.lost_from_opening_hours, lost_in_month_hours: h.lost_in_month_hours, reduction_hours: h.reduction_hours, reduction_from_opening_hours: h.reduction_from_opening_hours, erased_hours: h.erased_hours,
    hours_churn_percent: h.hours_churn_percent, students_active_start: h.students_active_start, students_stopped: h.students_stopped,
    student_churn_percent: h.student_churn_percent, reserved_hours: h.reserved_hours, taught_hours: h.taught_hours,
    active_hours_start: h.active_hours_start, active_hours_end: h.active_hours_end,
    small_sample: h.small_sample, stopped_by_reason: h.stopped_by_reason.map(reasonView),
    samples: {
      opening_students: opening, stopped_students: stopped, hours_churn: opening, student_churn: opening,
      stop_reasons: reasonSample(h.stopped_by_reason),
      // The source does not expose contributing case counts for these volumes.
      opening_hours: null, closing_hours: null, added_hours: null, new_hours: null, upgrade_hours: null,
      stopped_hours: null, lost_hours: null, lost_from_opening_hours: null, lost_in_month_hours: null, reduction_hours: null, reduction_from_opening_hours: null, erased_hours: null, reserved_hours: null, taught_hours: null,
    },
    sample_note: 'Churn sample is the opening student cohort; null means the source does not expose an indicator-specific case count.',
  };
}
export async function stopReasons(ctx: Ctx, q: Params) {
  requireAll(ctx.auth);
  const month = monthParam(q), previous_month = previousMonth(month);
  const current = await hoursReport(ctx.db, month), previous = await hoursReport(ctx.db, previous_month);
  return stopReasonsView(month, previous_month, current, previous);
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export function stopReasonsView(month: string, previous_month: string, current: Hours, previous: Hours) {
  const now = current.stopped_by_reason, before = previous.stopped_by_reason;
  const prevByKey = new Map(before.map((r) => [r.stop_reason_key, r]));
  const nowKeys = new Set(now.map((r) => r.stop_reason_key));
  const compare = (key: string, currentCount: number, currentHours: number) => {
    const p = prevByKey.get(key), previousCount = p?.count ?? 0, previousHours = p?.hours ?? 0;
    return {
      stop_reason_key: key, count: currentCount, hours: currentHours, small_sample: currentCount < 20,
      previous_count: previousCount, previous_hours: previousHours, previous_small_sample: previousCount < 20,
      count_delta: currentCount - previousCount, hours_delta: round2(currentHours - previousHours),
    };
  };
  return {
    ...meta, month, previous_month, samples: { current: reasonSample(now), previous: reasonSample(before) },
    // Preserve source ordering; reasons seen only last month remain visible after current reasons.
    reasons: [...now.map((r) => compare(r.stop_reason_key, r.count, r.hours)), ...before.filter((r) => !nowKeys.has(r.stop_reason_key)).map((r) => compare(r.stop_reason_key, 0, 0))],
  };
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// DD-O7 conservative acquisition gate; existing reports and grants stay unchanged.
export async function acquisition(ctx: Ctx, q: Params, now = new Date()) {
  requireAll(ctx.auth, ['reports.read', 'reports.executive']);
  const p=ctx.auth.principal;
  if(p.kind!=='user'||!['owner','admin'].includes(p.role)||effectiveScope(p,'adSpend.read')!=='all'||effectiveScope(p,'trials.read')!=='all')throw new ApiError('forbidden', REASON_TEXT.report_role_unavailable, 'report_role_unavailable');
  const user=await getUserRef(ctx.db,p.userId);
  if(!user?.active||user.role!==p.role)throw new ApiError('forbidden', REASON_TEXT.report_role_unavailable, 'report_role_unavailable');
  exactParams(q, ['from', 'to']);
  const from = dateParam('from', q.from?.[0]), to = dateParam('to', q.to?.[0]);
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (days <= 0 || days > MAX_RANGE_DAYS) fail('البارامترين «from» و«to» لازم يعرّفوا فترة موجبة، و«to» حصري، بأقصى 31 يوم.', 'value_out_of_range');
  return acquisitionQuery(ctx.db, from, to, now);
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Money logic reviewed by ChatGPT and Gemini only, not an independent human review.
async function requireRevenueReader(ctx:Ctx){
  requireAll(ctx.auth);
  const p=ctx.auth.principal;
  if(p.kind!=='user'||!['owner','admin'].includes(p.role)||effectiveScope(p,'reports.read')!=='all'||effectiveScope(p,'billing.read')!=='all'||effectiveScope(p,'billing.revenueAggregate')!=='all')throw new ApiError('forbidden', REASON_TEXT.report_role_unavailable, 'report_role_unavailable');
  const user=await getUserRef(ctx.db,p.userId);
  if(!user?.active||user.role!==p.role)throw new ApiError('forbidden', REASON_TEXT.report_role_unavailable, 'report_role_unavailable');
}
export async function monthlyRevenue(ctx:Ctx,q:Params){
  await requireRevenueReader(ctx);
  const month=monthParam(q),y=Number(month.slice(0,4)),m=Number(month.slice(5)),from=month+'-01';
  const to=m===12?(y+1)+'-01-01':y+'-'+String(m+1).padStart(2,'0')+'-01';
  const currencies=await monthlyRevenueRows(ctx.db,zonedToUtc(from,'00:00',CAIRO_TZ).toISOString(),zonedToUtc(to,'00:00',CAIRO_TZ).toISOString());
  return {month,timezone:CAIRO_TZ,currencies};
}
/** Last 12 Cairo months of net revenue, one row per month and currency (USD and EGP never mixed). Every month comes from the same monthlyRevenueRows query as /reports monthlyRevenue, so a chart and its table cannot disagree. Months before the first recorded payment are marked recorded:false (unavailable, not zero). */
const addMonths=(month:string,n:number)=>{const t=Number(month.slice(0,4))*12+Number(month.slice(5))-1+n;return `${Math.floor(t/12)}-${String(t%12+1).padStart(2,'0')}`;};
export async function revenueSeries(ctx:Ctx,q:Params,now=new Date()){
  await requireRevenueReader(ctx);
  const extra=Object.keys(q).find(k=>k!=='month');
  if(extra)fail(`البارامتر «${extra}» مش مدعوم في التقرير ده. المتاح: month.`, 'query_param_unsupported');
  if(q.month!==undefined&&q.month.length!==1)fail('البارامتر «month» لازم يتبعت مرة واحدة بس.', 'query_param_unsupported');
  const current=cairoToday(now).slice(0,7),end=q.month===undefined?current:monthParam(q);
  if(end>current)fail('البارامتر «month» بعد الشهر الحالي بتوقيت القاهرة؛ التقرير ده بيرجع الشهور اللي عدّت لحد الشهر الحالي.', 'field_invalid_format', 'month');
  const first=(await ctx.db.prepare("SELECT MIN(paid_at) AS t FROM payments WHERE kind='payment' AND deleted_at IS NULL").first<{t:string|null}>())?.t;
  const firstMonth=first?localDate(new Date(first),CAIRO_TZ).slice(0,7):null;
  const months=[];
  for(let k=-11;k<=0;k++){
    const month=addMonths(end,k),next=addMonths(month,1);
    const recorded=firstMonth!==null&&month>=firstMonth;
    // One month with an unsupported fact must not blank the whole chart: that month alone is unavailable (with a reason code), the others stay real.
    let currencies=null,unavailable_reason:string|undefined;
    if(recorded){
      try{currencies=await monthlyRevenueRows(ctx.db,zonedToUtc(month+'-01','00:00',CAIRO_TZ).toISOString(),zonedToUtc(next+'-01','00:00',CAIRO_TZ).toISOString());}
      catch(e){if(e instanceof ApiError&&e.code==='conflict')unavailable_reason='unsupported_financial_facts';else throw e;}
    }
    months.push({month,recorded,currencies,...(unavailable_reason?{unavailable_reason}:{})});
  }
  return {to_month:end,timezone:CAIRO_TZ,current_month_partial:end===current,months};
}
