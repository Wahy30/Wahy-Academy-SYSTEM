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
import { firstQualifyingPayments,firstNativeCurrencyPayments,type FirstPaymentFact } from './payment-facts';
import { cohortFacts } from './cohort-facts';
import { buildDecisionMetrics,buildDecisionMetricsCandidate,type DecisionCurrencyInput,type DecisionMetricsDto,type DecisionReason } from './decision-metrics';

type Params=Record<string,string[]|undefined>;
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// One extension point for verified, allocated acquisition costs (not hardcoded departments or assumed zero).
export async function salesCostFor(_db:D1Database,_month:string,_currency:Currency):Promise<number|null>{return null;}
const unavailable=(reason_code:Exclude<DecisionReason,null>)=>({value:null,availability:'unavailable' as const,reason_code});
const monthOf=(iso:string)=>cairoToday(new Date(iso)).slice(0,7);
const small=(n:number)=>n>0&&n<20;
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// F02: observed period-flow only. Require canonical first touch no later than the native first receipt.
type FirstTouch={family_id:string;ad_account:string|null;clicked_at:string};
export function periodFlowPaidFamilies(first:readonly FirstPaymentFact[],touches:readonly FirstTouch[],month:string,currency:Currency):number{
  const accounts=new Map(touches.map(t=>[t.family_id,t]));
  return firstNativeCurrencyPayments(first).filter(f=>{
    const t=accounts.get(f.family_root_id);
    return f.currency===currency&&monthOf(f.paid_at)===month&&t?.ad_account===currency.toLowerCase()&&t.clicked_at<=f.paid_at;
  }).length;
}

async function decisionRequest(ctx:Ctx,q:Params,now:Date){
  requireAll(ctx.auth);
  const p=ctx.auth.principal;
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Same live-human composite authorization as web/access.ts:26, with current database role verification.
  if(p.kind!=='user'||(p.role!=='owner'&&p.role!=='admin')||scopeFor(p.role,'billing.read')!=='all'||scopeFor(p.role,'adSpend.read')!=='all')throw new ApiError('forbidden','التقرير غير متاح لهذا الدور');
  const user=await getUserRef(ctx.db,p.userId);
  if(!user?.active||user.role!==p.role)throw new ApiError('forbidden','التقرير غير متاح لهذا الدور');
  const month=monthParam(q),y=Number(month.slice(0,4)),m=Number(month.slice(5)),from=month+'-01',to=m===12?(y+1)+'-01-01':y+'-'+String(m+1).padStart(2,'0')+'-01';
  const as_of=now.toISOString(),period={from,to},end=zonedToUtc(to,'00:00',CAIRO_TZ).toISOString();
  return {month,from,to,as_of,period,end};
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Existing observed arithmetic remains available internally for fictional verification only.
// Not an HTTP handler or a disclosure-safe release; do not serialize its result.
export async function decisionMetricsCandidate(ctx:Ctx,q:Params,now=new Date()):Promise<DecisionMetricsDto>{
  const {month,from,to,as_of,period,end}=await decisionRequest(ctx,q,now);
  if(end>as_of){
    const dto=buildDecisionMetricsCandidate({as_of,period,currencies:[]});
    for(const c of dto.currencies)c.metrics=c.metrics.map(v=>({...v,...unavailable('incomplete_period')}));
    return {...dto,attended_trials:unavailable('incomplete_period')};
  }
  const [activity,first,cohorts,touches]=await Promise.all([
    readActivity(ctx.db,from,to,now),firstQualifyingPayments(ctx.db,as_of),cohortFacts(ctx.db,as_of),
    ctx.db.prepare(firstTouchCte(true)+' SELECT family_id,ad_account,clicked_at FROM first_touch').bind(end).all<FirstTouch>(),
  ]);
  const complement=new Set<Currency>();
  const currencies=await Promise.all(CURRENCIES.map(async(currency):Promise<DecisionCurrencyInput>=>{
    const account=currency==='USD'?'usd':'egp',c=cohorts.find(r=>r.month===month&&r.currency===currency),total=activity.find(r=>r.level==='total'&&r.currency===currency&&r.ad_account===account);
    const [coverage,salesCostMinor]=await Promise.all([monthDayCoverage(ctx.db,account,month,now),salesCostFor(ctx.db,month,currency)]);
    const paid=periodFlowPaidFamilies(first,touches.results,month,currency);
    // Suppress a small positive complement when both observed subsets could disclose it.
    if(c&&small(c.families-paid))complement.add(currency);
    const covered=coverage.day_coverage_complete&&total?.observed_days===coverage.expected_days&&total.spend!==null;
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    // F01: preserve signed observed facts; only absence maps to null.
    return {currency,adSpendMinor:covered?total!.spend:null,spendCoverage:covered?'complete':coverage.reason_code??'incomplete_period',salesCostMinor,salesCostReason:salesCostMinor===null?'sales_cost_missing':null,
      paidFamilies:c?paid:null,cohortNetCashMinor:c?.net_cash_minor??null,cohortRevenueMinor:c?.revenue_minor??null,cohortFamilies:c?.families??null,cohortMature:c?.mature??false,monthlyNetContributionMinor:null,matchedCohort:false};
  }));
  const t=activity.find(r=>r.level==='trial_total'),dto=buildDecisionMetricsCandidate({as_of,period,currencies,attendedTrials:t&&t.small_cells===0?{count:t.attended,families:t.family_count}:undefined});
  if(t&&t.small_cells!==0)dto.attended_trials=unavailable('privacy_suppressed');
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // The observed CPA is a period-flow diagnostic, never an approved matched-cohort metric.
  for(const c of dto.currencies)c.metrics=c.metrics.map(v=>{
    if(complement.has(c.currency)&&['cost_per_paid_conversion_ad_only','cac_full','payback_months','ltv_to_cac'].includes(v.key))return {...v,...unavailable('privacy_suppressed'),n:null,small_sample:true};
    return v;
  });
  return dto;
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// F04: retain authorization and Cairo month validation, but don't read mutable private facts on GET.
// No fixed release or shared disclosure evidence: all dependent cells and metadata stay unavailable.
export async function decisionMetrics(ctx:Ctx,q:Params,now=new Date()):Promise<DecisionMetricsDto>{
  const {as_of,period,end}=await decisionRequest(ctx,q,now),dto=buildDecisionMetrics({as_of,period,currencies:[]});
  if(end>as_of){
    for(const c of dto.currencies)c.metrics=c.metrics.map(v=>({...v,...unavailable('incomplete_period')}));
    dto.attended_trials=unavailable('incomplete_period');
  }
  return dto;
}
