// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// F04: fictional candidate cohorts; publication needs a shared immutable disclosure context, not local k alone.
import { expect,it } from 'vitest';
import { buildDecisionMetrics,type DecisionCurrencyInput,type DecisionMetricsDto } from '../src/modules/reports/decision-metrics';
const row=(changes:Partial<DecisionCurrencyInput>={}):DecisionCurrencyInput=>({currency:'USD',adSpendMinor:40000,spendCoverage:'complete',salesCostMinor:null,salesCostReason:'sales_cost_missing',paidFamilies:20,cohortNetCashMinor:10000,cohortRevenueMinor:10000,cohortFamilies:20,cohortMature:true,monthlyNetContributionMinor:null,...changes});
const january={from:'2026-01-01',to:'2026-02-01'},february={from:'2026-02-01',to:'2026-03-01'};
const build=(currencies:DecisionCurrencyInput[],period=january,as_of='2026-06-01T00:00:00.000Z',attendedTrials={count:20,families:20})=>buildDecisionMetrics({as_of,period,currencies,attendedTrials});
const masked=(dto:DecisionMetricsDto)=>{
  for(const c of dto.currencies)for(const m of c.metrics)expect(m).toMatchObject({value:null,n:null,small_sample:null,availability:'unavailable',reason_code:'privacy_suppressed'});
  expect(dto.attended_trials).toEqual({value:null,availability:'unavailable',reason_code:'privacy_suppressed'});
  expect(dto.currencies[0]!.metrics[0]!.basis).toBe('period_flow');
};
it('F04: withholds a positive complementary cohort even when both visible denominators meet k',()=>{
  const dto=build([row({paidFamilies:20,cohortFamilies:21,cohortNetCashMinor:12600}),row({currency:'EGP',paidFamilies:20,cohortFamilies:20})],january,undefined,{count:28,families:21});
  masked(dto);
});
it('F04: withholds adjacent periods and repeated observations without a fixed shared release',()=>{
  const a=build([row()]),b=build([row({paidFamilies:21,cohortFamilies:21,cohortNetCashMinor:12600})],february);
  const revision=build([row({paidFamilies:21,cohortFamilies:21,cohortNetCashMinor:12600})],january,'2026-07-01T00:00:00.000Z');
  for(const dto of [a,b,revision])masked(dto);
  expect(a.currencies).toEqual(b.currencies);expect(a.currencies).toEqual(revision.currencies);
});
it('F04: no threshold, zero, missing currency or small-sample flag bypasses publication gate',()=>{
  for(const n of [0,19,20,21])masked(build([row({paidFamilies:n,cohortFamilies:n,adSpendMinor:0,cohortNetCashMinor:0,cohortRevenueMinor:0})],january,undefined,{count:n,families:n}));
  masked(build([]));
});
