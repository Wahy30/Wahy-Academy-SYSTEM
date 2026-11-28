// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Pure DTO assembly; no DB, route, release approval, or independent human money review.
import { CURRENCIES,type Currency } from '../../contracts/types';
import { costPerPaidConversion,cohortLtv,roas,roi,paybackMonths,ltvToCac,validateEconomicsAmount,type EconomicsResult } from './economics';
import { moneyRatio } from './acquisition';

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Mirror the sibling screen's decisionMetrics.ts contract without a dependency on its unmerged branch.
export type DecisionReason=null|'incomplete_period'|'missing_source'|'sales_cost_missing'|'immature_cohort'|'privacy_suppressed'|'zero_denominator'|'missing_input';
export type DecisionValue={value:number|null;availability:'available'|'unavailable';reason_code:DecisionReason};
const definitions=[
  ['cost_per_paid_conversion_ad_only','minor','period_flow'],
  ['cac_full','minor','full_allocated_acquisition_cost'],
  ['ltv_cash','minor','net_posted_customer_cash'],
  ['ltv_revenue','minor','net_posted_tuition_revenue'],
  ['roas','x10000','matched_cohort'],
  ['roi','bp','full_allocated_acquisition_cost'],
  ['payback_months','months','full_allocated_acquisition_cost'],
  ['ltv_to_cac','x10000','matched_cohort'],
] as const;
type Definition=(typeof definitions)[number];
export type DecisionMetric=DecisionValue & {key:Definition[0];unit:Definition[1];basis:Definition[2];n:number|null;small_sample:boolean|null};
export type DecisionMetricsDto={as_of:string;period:{from:string;to:string};currencies:{currency:Currency;metrics:DecisionMetric[]}[];attended_trials:DecisionValue};
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// F02: internal evidence from a trusted source reader, never accepted from HTTP or serialized in the DTO.
// Until a reviewed acquisition-window/cost/reconciliation producer exists, the route supplies no evidence.
export type MatchedCohortEvidence={currency:Currency;period:{from:string;to:string};as_of:string;windowClosed:boolean;costUniverseComplete:boolean;reconciled:boolean;acquisitionPaidFamilyIds:readonly string[];paidFamilyIds:readonly string[];ltvFamilyIds:readonly string[]};
export type DecisionCurrencyInput={currency:Currency;adSpendMinor:number|null;spendCoverage:'complete'|'incomplete_period'|'missing_source';salesCostMinor:number|null;salesCostReason:null|'sales_cost_missing';paidFamilies:number|null;cohortNetCashMinor:number|null;cohortRevenueMinor:number|null;cohortFamilies:number|null;cohortMature:boolean;monthlyNetContributionMinor:number|null;matchedCohort?:false|MatchedCohortEvidence};
export type DecisionMetricsInput={as_of:string;period:{from:string;to:string};currencies:readonly DecisionCurrencyInput[];attendedTrials?:{count:number|null;families:number|null}};

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// k=20 is only a local gate. Keep suppressed n private (CAC_LTV_REPORT_DESIGN.md:57,96,121).
// The caller must establish matching, reconciliation, complements, and cross-release safety.
const small=(n:number|null)=>n!==null&&n<20;
const unavailable=(reason_code:Exclude<DecisionReason,null>):DecisionValue=>({value:null,availability:'unavailable',reason_code});
const available=(value:number):DecisionValue=>({value:value===0?0:value,availability:'available',reason_code:null});
function metric(def:Definition,n:number|null,gate:DecisionReason,calculate:()=>EconomicsResult,alsoN?:number|null):DecisionMetric{
  const reason=small(n)||(alsoN!==undefined&&small(alsoN))?'privacy_suppressed':gate??(n===null||alsoN===null?'missing_input':null);
  const result=reason?null:calculate();
  const v=reason?unavailable(reason):result!.reason?unavailable(result!.reason):available(result!.value!);
  return {key:def[0],unit:def[1],basis:def[2],...v,n:v.availability==='available'?n:null,small_sample:v.reason_code==='privacy_suppressed'?true:v.availability==='available'?false:null};
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Equal scalar counts are not membership evidence. Require unique identities and exact set equality.
function sameMembers(a:readonly string[],b:readonly string[],n:number|null):boolean{
  if(n===null||!Array.isArray(a)||!Array.isArray(b)||a.length!==n||b.length!==n||[...a,...b].some(id=>typeof id!=='string'||!id))return false;
  const left=new Set(a),right=new Set(b);return left.size===n&&right.size===n&&b.every(id=>left.has(id));
}
function buildCurrency(currency:Currency,r:DecisionCurrencyInput|undefined,input:DecisionMetricsInput):DecisionMetric[]{
  if(!r)return definitions.map(([key,unit,basis])=>({key,unit,basis,...unavailable('missing_source'),n:null,small_sample:null}));
  const {adSpendMinor,spendCoverage,salesCostMinor,salesCostReason,paidFamilies,cohortNetCashMinor,cohortRevenueMinor,cohortFamilies,cohortMature,monthlyNetContributionMinor}=r;
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // F01: signed net facts do not poison independent metrics; costs and counts remain nonnegative.
  for(const v of [adSpendMinor,salesCostMinor,paidFamilies,cohortFamilies])validateEconomicsAmount(v);
  for(const v of [cohortNetCashMinor,cohortRevenueMinor,monthlyNetContributionMinor])validateEconomicsAmount(v,true);
  const m=(amountMinor:number|null)=>({currency,amountMinor});
  const coverage:DecisionReason=spendCoverage==='complete'?null:spendCoverage;
  const fullGate:DecisionReason=coverage??(salesCostMinor===null||salesCostReason!==null?'sales_cost_missing':null);
  const maturity:DecisionReason=cohortMature?null:'immature_cohort';
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // F02: require explicit same-currency, same-period, same-observation, closed and reconciled evidence (DESIGN:57,76–78).
  const e=r.matchedCohort;
  const acquisitionMatched=!!e&&e.currency===currency&&e.period?.from===input.period.from&&e.period?.to===input.period.to&&e.as_of===input.as_of&&e.windowClosed===true&&e.costUniverseComplete===true&&e.reconciled===true&&sameMembers(e.acquisitionPaidFamilyIds,e.paidFamilyIds,paidFamilies);
  const acquisitionGate:DecisionReason=acquisitionMatched?null:'missing_input';
  const matching:DecisionReason=acquisitionMatched&&e&&sameMembers(e.paidFamilyIds,e.ltvFamilyIds,cohortFamilies)?null:'missing_input';
  const fullCost=()=>m(adSpendMinor===null||salesCostMinor===null?null:moneyRatio(adSpendMinor+salesCostMinor,1));
  const cac=()=>costPerPaidConversion(fullCost(),paidFamilies);
  const cashLtv=()=>cohortLtv(m(cohortNetCashMinor),cohortFamilies);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Full-cost dependents never fall back to ad CPA. ROAS/ROI use matched cohort revenue;
  // maturity gates realized LTV, not ROAS/ROI. Both sample gates apply to LTV:CAC.
  return [
    metric(definitions[0],paidFamilies,coverage,()=>costPerPaidConversion(m(adSpendMinor),paidFamilies)),
    metric(definitions[1],paidFamilies,fullGate??acquisitionGate,cac),
    metric(definitions[2],cohortFamilies,maturity,cashLtv),
    metric(definitions[3],cohortFamilies,maturity,()=>cohortLtv(m(cohortRevenueMinor),cohortFamilies)),
    metric(definitions[4],cohortFamilies,coverage??matching,()=>roas(m(cohortRevenueMinor),m(adSpendMinor))),
    metric(definitions[5],cohortFamilies,fullGate??matching,()=>roi(m(cohortRevenueMinor),fullCost())),
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    // Nonpositive contribution cannot recover cost; keep the existing payback formula for positive inputs.
    metric(definitions[6],paidFamilies,fullGate??acquisitionGate,()=>{const c=cac();return c.reason?c:monthlyNetContributionMinor!==null&&monthlyNetContributionMinor<0?{value:null,currency,reason:'zero_denominator'}:paybackMonths(m(c.value),m(monthlyNetContributionMinor));}),
    // F03: matched aggregate cash / full cost, scaled and rounded once in economics.ts.
    // ROAS above already uses aggregate revenue / aggregate ad spend.
    metric(definitions[7],cohortFamilies,fullGate??maturity??matching,()=>ltvToCac(m(cohortNetCashMinor),fullCost()),paidFamilies),
  ];
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Attended attempts are a separate nonmonetary total with a distinct-family privacy gate.
// Absence is not zero; caller must establish the completed-period and complementary-cell gates.
function attended(input:DecisionMetricsInput['attendedTrials']):DecisionValue{
  if(!input)return unavailable('missing_input');
  moneyRatio(input.count,1);moneyRatio(input.families,1);
  if(small(input.families))return unavailable('privacy_suppressed');
  return input.count===null||input.families===null?unavailable('missing_input'):available(input.count);
}
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fixed native currency rows; reject duplicate/unknown inputs rather than merging or dropping facts.
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Internal arithmetic candidate only: never serialize this result to an HTTP response, export, or cache.
export function buildDecisionMetricsCandidate(input:DecisionMetricsInput):DecisionMetricsDto{
  const rows=new Map<Currency,DecisionCurrencyInput>();
  for(const r of input.currencies){
    if(!CURRENCIES.includes(r.currency)||rows.has(r.currency))throw new Error('invalid or duplicate decision currency');
    rows.set(r.currency,r);
  }
  return {as_of:input.as_of,period:{from:input.period.from,to:input.period.to},currencies:CURRENCIES.map(currency=>({currency,metrics:buildCurrency(currency,rows.get(currency),input)})),attended_trials:attended(input.attendedTrials)};
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// F04 (DESIGN:57,96,121; DECISIONS:109): no approved immutable shared release exists.
// Local k, scalar complements, and matched-cohort evidence do not establish cross-route/time safety.
// Uniform redaction also hides the presence/absence of data and unsafe sample flags. No data-dependent exception or numeric fallback.
export function buildDecisionMetrics(input:DecisionMetricsInput):DecisionMetricsDto{
  return {as_of:input.as_of,period:{from:input.period.from,to:input.period.to},currencies:CURRENCIES.map(currency=>({currency,metrics:definitions.map(([key,unit,basis])=>({key,unit,basis,...unavailable('privacy_suppressed'),n:null,small_sample:null}))})),attended_trials:unavailable('privacy_suppressed')};
}
