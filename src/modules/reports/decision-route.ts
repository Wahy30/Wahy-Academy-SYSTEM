// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Delegated pilot, observed period-flow CPA and first-receipt LTV. No certified release or matched CAC cohort.
// Money logic reviewed by ChatGPT only, not an independent human review.
import { ApiError } from '../../contracts/api';
import { scopeFor } from '../../contracts/permissions';
import { CURRENCIES,type Currency } from '../../contracts/types';
import { CAIRO_TZ,cairoToday,zonedToUtc } from '../../shared/time';
import { getUserRef } from '../core/queries';
import { requireAll,monthParam,type Ctx } from './service';
import { firstTouchCte,readActivity } from './acquisition';
import { monthDayCoverage } from './spend-coverage';
import { firstQualifyingPayments } from './payment-facts';
import { cohortFacts } from './cohort-facts';
import { buildDecisionMetrics,type DecisionCurrencyInput,type DecisionMetricsDto,type DecisionReason } from './decision-metrics';

type Params=Record<string,string[]|undefined>;
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// One extension point for verified, allocated acquisition costs (not hardcoded departments or assumed zero).
export async function salesCostFor(_db:D1Database,_month:string,_currency:Currency):Promise<number|null>{return null;}
const unavailable=(reason_code:Exclude<DecisionReason,null>)=>({value:null,availability:'unavailable' as const,reason_code});
const monthOf=(iso:string)=>cairoToday(new Date(iso)).slice(0,7);
const small=(n:number)=>n>0&&n<20;
// Signed cash/revenue facts are preserved in the source; economics.ts currently rejects negative inputs.
// Withhold rather than clamp a negative realized LTV or fail the entire report.
const nonnegative=(n:number|null|undefined)=>n===undefined||n===null||n<0?null:n;

export async function decisionMetrics(ctx:Ctx,q:Params,now=new Date()):Promise<DecisionMetricsDto>{
  requireAll(ctx.auth);
  const p=ctx.auth.principal;
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Same live-human composite authorization as web/access.ts:26, with current database role verification.
  if(p.kind!=='user'||(p.role!=='owner'&&p.role!=='admin')||scopeFor(p.role,'billing.read')!=='all'||scopeFor(p.role,'adSpend.read')!=='all')throw new ApiError('forbidden','التقرير غير متاح لهذا الدور');
  const user=await getUserRef(ctx.db,p.userId);
  if(!user?.active||user.role!==p.role)throw new ApiError('forbidden','التقرير غير متاح لهذا الدور');
  const month=monthParam(q),y=Number(month.slice(0,4)),m=Number(month.slice(5)),from=month+'-01',to=m===12?(y+1)+'-01-01':y+'-'+String(m+1).padStart(2,'0')+'-01';
  const as_of=now.toISOString(),period={from,to},end=zonedToUtc(to,'00:00',CAIRO_TZ).toISOString();
  if(end>as_of){
    const dto=buildDecisionMetrics({as_of,period,currencies:[]});
    for(const c of dto.currencies)c.metrics=c.metrics.map(v=>({...v,...unavailable('incomplete_period')}));
    return {...dto,attended_trials:unavailable('incomplete_period')};
  }
  const [activity,first,cohorts,touches]=await Promise.all([
    readActivity(ctx.db,from,to,now),firstQualifyingPayments(ctx.db,as_of),cohortFacts(ctx.db,as_of),
    ctx.db.prepare(firstTouchCte(true)+' SELECT family_id,ad_account FROM first_touch').bind(end).all<{family_id:string;ad_account:string|null}>(),
  ]);
  // First ever receipt across currencies (not expansion), with deterministic ties; period-flow, not matched CAC.
  const earliest=new Map<string,(typeof first)[number]>();
  for(const f of first){const old=earliest.get(f.family_root_id);if(!old||f.paid_at<old.paid_at||f.paid_at===old.paid_at&&f.payment_id<old.payment_id)earliest.set(f.family_root_id,f);}
  const accounts=new Map(touches.results.map(r=>[r.family_id,r.ad_account]));
  const complement=new Set<Currency>();
  const currencies=await Promise.all(CURRENCIES.map(async(currency):Promise<DecisionCurrencyInput>=>{
    const account=currency==='USD'?'usd':'egp',c=cohorts.find(r=>r.month===month&&r.currency===currency),total=activity.find(r=>r.level==='total'&&r.currency===currency&&r.ad_account===account);
    const [coverage,salesCostMinor]=await Promise.all([monthDayCoverage(ctx.db,account,month,now),salesCostFor(ctx.db,month,currency)]);
    const paid=[...earliest.values()].filter(f=>f.currency===currency&&monthOf(f.paid_at)===month&&accounts.get(f.family_root_id)===account).length;
    // Suppress a small positive complement when both observed subsets could disclose it.
    if(c&&small(c.families-paid))complement.add(currency);
    const covered=coverage.day_coverage_complete&&total?.observed_days===coverage.expected_days&&total.spend!==null;
    return {currency,adSpendMinor:covered?total!.spend:null,spendCoverage:covered?'complete':coverage.reason_code??'incomplete_period',salesCostMinor,salesCostReason:salesCostMinor===null?'sales_cost_missing':null,
      paidFamilies:c?paid:null,cohortNetCashMinor:nonnegative(c?.net_cash_minor),cohortRevenueMinor:nonnegative(c?.revenue_minor),cohortFamilies:c?.families??null,cohortMature:c?.mature??false,monthlyNetContributionMinor:null,matchedCohort:false};
  }));
  const t=activity.find(r=>r.level==='trial_total'),dto=buildDecisionMetrics({as_of,period,currencies,attendedTrials:t&&t.small_cells===0?{count:t.attended,families:t.family_count}:undefined});
  if(t&&t.small_cells!==0)dto.attended_trials=unavailable('privacy_suppressed');
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // The observed CPA is a period-flow diagnostic, never an approved matched-cohort metric.
  for(const c of dto.currencies)c.metrics=c.metrics.map(v=>{
    if(v.key==='cost_per_paid_conversion_ad_only')v={...v,basis:'ad_only'};
    if(complement.has(c.currency)&&['cost_per_paid_conversion_ad_only','cac_full','payback_months','ltv_to_cac'].includes(v.key))return {...v,...unavailable('privacy_suppressed'),n:null,small_sample:true};
    return v;
  });
  return dto;
}
