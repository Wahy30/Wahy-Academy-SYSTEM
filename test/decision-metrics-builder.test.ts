// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional pure DTO cases; no release, DB, route, or real accounting data.
import { expect,it } from 'vitest';
// Arithmetic candidate assertions remain unchanged; publication is tested separately.
import { buildDecisionMetricsCandidate as buildDecisionMetrics,type DecisionCurrencyInput,type DecisionMetricsInput,type DecisionMetric } from '../src/modules/reports/decision-metrics';
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Synthetic matched evidence for existing arithmetic/gate tests only, not a real acquisition proof.
const row=(overrides:Partial<DecisionCurrencyInput>={}):DecisionCurrencyInput=>{
  const r:DecisionCurrencyInput={currency:'USD',adSpendMinor:40000,spendCoverage:'complete',salesCostMinor:20000,salesCostReason:null,paidFamilies:20,cohortNetCashMinor:90000,cohortRevenueMinor:120000,cohortFamilies:20,cohortMature:true,monthlyNetContributionMinor:1200,...overrides};
  if('matchedCohort' in overrides)return r;
  const ids=(n:number|null)=>Array.from({length:n??0},(_,i)=>'fake-family-'+i);
  return {...r,matchedCohort:{currency:r.currency,period:{from:'2026-01-01',to:'2026-02-01'},as_of:'2026-05-01T00:00:00.000Z',windowClosed:true,costUniverseComplete:true,reconciled:true,acquisitionPaidFamilyIds:ids(r.paidFamilies),paidFamilyIds:ids(r.paidFamilies),ltvFamilyIds:ids(r.cohortFamilies)}};
};
const input=(currencies:DecisionCurrencyInput[]=[row()]):DecisionMetricsInput=>({as_of:'2026-05-01T00:00:00.000Z',period:{from:'2026-01-01',to:'2026-02-01'},currencies,attendedTrials:{count:24,families:20}});
const metrics=(overrides:Partial<DecisionCurrencyInput>={})=>buildDecisionMetrics(input([row(overrides)])).currencies[0]!.metrics;
const find=(rows:DecisionMetric[],key:DecisionMetric['key'])=>rows.find(r=>r.key===key)!;
const blocked=(r:DecisionMetric,reason:string)=>expect(r).toMatchObject({value:null,availability:'unavailable',reason_code:reason,n:null});
it('emits the exact screen DTO keys, units, basis and integer values',()=>{
  const dto=buildDecisionMetrics(input([row(),row({currency:'EGP'})]));
  expect(dto).toEqual({as_of:input().as_of,period:input().period,currencies:['USD','EGP'].map(currency=>({currency,metrics:[
    ['cost_per_paid_conversion_ad_only','minor','period_flow',2000],['cac_full','minor','full_allocated_acquisition_cost',3000],
    ['ltv_cash','minor','net_posted_customer_cash',4500],['ltv_revenue','minor','net_posted_tuition_revenue',6000],
    ['roas','x10000','matched_cohort',30000],['roi','bp','full_allocated_acquisition_cost',10000],
    ['payback_months','months','full_allocated_acquisition_cost',3],['ltv_to_cac','x10000','matched_cohort',15000],
  ].map(([key,unit,basis,value])=>({key,unit,basis,value,n:20,small_sample:false,availability:'available',reason_code:null}))})),attended_trials:{value:24,availability:'available',reason_code:null}});
});
it.each(['incomplete_period','missing_source'] as const)('gates all spend-dependent metrics for %s',spendCoverage=>{
  const rs=metrics({spendCoverage});
  for(const r of rs)if(r.key==='ltv_cash'||r.key==='ltv_revenue')expect(r.availability).toBe('available');else blocked(r,spendCoverage);
});
it('never substitutes ad-only spend for missing full sales cost',()=>{
  const rs=metrics({salesCostMinor:null});
  for(const k of ['cac_full','roi','payback_months','ltv_to_cac'] as const)blocked(find(rs,k),'sales_cost_missing');
  expect(find(rs,'cost_per_paid_conversion_ad_only').value).toBe(2000);expect(find(rs,'roas').value).toBe(30000);
  blocked(find(metrics({salesCostReason:'sales_cost_missing'}),'cac_full'),'sales_cost_missing');
});
it('gates immature LTV and its dependent ratio without disabling ROAS/ROI',()=>{
  const rs=metrics({cohortMature:false});
  for(const k of ['ltv_cash','ltv_revenue','ltv_to_cac'] as const)blocked(find(rs,k),'immature_cohort');
  expect(find(rs,'roas').value).toBe(30000);expect(find(rs,'roi').value).toBe(10000);
});
it('distinguishes missing inputs and zero denominators',()=>{
  blocked(find(metrics({adSpendMinor:null}),'cost_per_paid_conversion_ad_only'),'missing_input');
  blocked(find(metrics({paidFamilies:null}),'cac_full'),'missing_input');
  blocked(find(metrics({cohortFamilies:null}),'roas'),'missing_input');
  blocked(find(metrics({cohortNetCashMinor:null}),'ltv_to_cac'),'missing_input');
  blocked(find(metrics({monthlyNetContributionMinor:null}),'payback_months'),'missing_input');
  blocked(find(metrics({adSpendMinor:0}),'roas'),'zero_denominator');
  blocked(find(metrics({monthlyNetContributionMinor:0}),'payback_months'),'zero_denominator');
  const rs=metrics({adSpendMinor:0,salesCostMinor:0});
  blocked(find(rs,'roi'),'zero_denominator');blocked(find(rs,'ltv_to_cac'),'zero_denominator');
  expect(find(rs,'cac_full').value).toBe(0);
});
it('suppresses 19 and 0, releases 20, withholds exact n, and gates both ratio samples',()=>{
  for(const n of [0,19])for(const r of metrics({paidFamilies:n,cohortFamilies:n})){blocked(r,'privacy_suppressed');expect(r.small_sample).toBe(true);}
  const paid=metrics({paidFamilies:19}),cohort=metrics({cohortFamilies:19});
  blocked(find(paid,'ltv_to_cac'),'privacy_suppressed');blocked(find(cohort,'ltv_to_cac'),'privacy_suppressed');
  expect(find(paid,'ltv_cash').value).toBe(4500);expect(find(cohort,'cac_full').value).toBe(3000);
  blocked(find(metrics({paidFamilies:19,spendCoverage:'missing_source'}),'cac_full'),'privacy_suppressed');
  for(const r of metrics())expect(r).toMatchObject({n:20,small_sample:false,availability:'available'});
});
it('keeps USD and EGP independently ordered, even if a currency is missing',()=>{
  const dto=buildDecisionMetrics(input([row({currency:'EGP',adSpendMinor:120000,salesCostMinor:40000,paidFamilies:40}),row()]));
  expect(dto.currencies.map(r=>r.currency)).toEqual(['USD','EGP']);
  expect(dto.currencies.map(r=>find(r.metrics,'cac_full').value)).toEqual([3000,4000]);
  expect(dto.currencies.map(r=>find(r.metrics,'cost_per_paid_conversion_ad_only').n)).toEqual([20,40]);
  expect(buildDecisionMetrics(input()).currencies[1]!.metrics.every(r=>r.value===null&&r.reason_code==='missing_source')).toBe(true);
  expect(()=>buildDecisionMetrics(input([row(),row()]))).toThrow('duplicate');
});
it('normalizes zero, preserves signed ROI and rejects unsafe full costs',()=>{
  const rs=metrics({adSpendMinor:100000,salesCostMinor:0,cohortRevenueMinor:99999,cohortNetCashMinor:-0});
  expect(find(rs,'roi').value).toBe(0);expect(find(rs,'ltv_cash').value).toBe(0);
  for(const r of rs)expect(Object.is(r.value,-0)).toBe(false);
  expect(find(metrics({cohortRevenueMinor:30000}),'roi').value).toBe(-5000);
  expect(()=>metrics({adSpendMinor:Number.MAX_SAFE_INTEGER,salesCostMinor:1})).toThrow();
  expect(()=>metrics({salesCostMinor:-1})).toThrow();
});
it('attended attempts require independent family evidence; no currency sum or fabricated zero',()=>{
  const report=(attendedTrials:DecisionMetricsInput['attendedTrials'])=>buildDecisionMetrics({...input(),attendedTrials}).attended_trials;
  expect(report(undefined)).toEqual({value:null,availability:'unavailable',reason_code:'missing_input'});
  expect(report({count:50,families:19})).toEqual({value:null,availability:'unavailable',reason_code:'privacy_suppressed'});
  expect(report({count:50,families:20})).toEqual({value:50,availability:'available',reason_code:null});
  expect(report({count:50,families:null}).reason_code).toBe('missing_input');
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('F01: signed LTV and ROI survive DTO assembly without poisoning independent CPA/CAC',()=>{
  const rs=metrics({cohortNetCashMinor:-110,cohortRevenueMinor:-100,monthlyNetContributionMinor:-1});
  expect(find(rs,'ltv_cash')).toMatchObject({value:-6,availability:'available',reason_code:null,n:20});
  expect(find(rs,'ltv_revenue')).toMatchObject({value:-5,availability:'available',reason_code:null,n:20});
  expect(find(rs,'cost_per_paid_conversion_ad_only').value).toBe(2000);expect(find(rs,'cac_full').value).toBe(3000);
  expect(find(rs,'roas').value).toBe(-25);expect(find(rs,'roi').value).toBe(-10017);expect(find(rs,'ltv_to_cac').value).toBe(-18);
  blocked(find(rs,'payback_months'),'zero_denominator');
  expect(find(metrics({cohortRevenueMinor:-110}),'ltv_revenue').value).toBe(-6);
  for(const k of ['adSpendMinor','salesCostMinor','paidFamilies','cohortFamilies'] as const)expect(()=>metrics({[k]:-1})).toThrow();
  for(const k of ['cohortNetCashMinor','cohortRevenueMinor','monthlyNetContributionMinor'] as const)for(const v of [-0.5,NaN,Infinity,-Infinity,-Number.MAX_SAFE_INTEGER-1])expect(()=>metrics({[k]:v})).toThrow();
});
it('F03: exact aggregate ratios round once, not after rounded per-family averages',()=>{
  const rs=metrics({adSpendMinor:31,salesCostMinor:0,cohortNetCashMinor:49,cohortRevenueMinor:49,cohortFamilies:20,paidFamilies:20});
  expect(find(rs,'ltv_cash').value).toBe(2);expect(find(rs,'cac_full').value).toBe(2);
  expect(find(rs,'ltv_to_cac').value).toBe(15806);expect(find(rs,'roas').value).toBe(15806);
  expect(find(metrics({adSpendMinor:1,salesCostMinor:30,cohortNetCashMinor:49}),'ltv_to_cac').value).toBe(15806);
  expect(find(metrics({adSpendMinor:31,salesCostMinor:0,cohortNetCashMinor:-49}),'ltv_to_cac').value).toBe(-15806);
  // Positive aggregate cost may round to zero per family but remains a valid aggregate denominator.
  expect(find(metrics({adSpendMinor:1,salesCostMinor:0,cohortNetCashMinor:49}),'ltv_to_cac').value).toBe(490000);
  const unmatched=metrics({matchedCohort:false});for(const k of ['roas','roi','ltv_to_cac'] as const)blocked(find(unmatched,k),'missing_input');
});
