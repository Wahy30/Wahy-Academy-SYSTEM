// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// F02: synthetic matched evidence and real fictional posted receipts; no release or owner approval.
import { expect,it } from 'vitest';
import type { Currency } from '../src/contracts/types';
import { firstNativeCurrencyPayments,firstQualifyingPayments,type FirstPaymentFact } from '../src/modules/reports/payment-facts';
import { periodFlowPaidFamilies } from '../src/modules/reports/decision-route';
// Arithmetic candidate assertions remain unchanged; publication is tested separately.
import { buildDecisionMetricsCandidate as buildDecisionMetrics,type DecisionCurrencyInput,type DecisionMetric,type MatchedCohortEvidence } from '../src/modules/reports/decision-metrics';
import { cohortFacts } from '../src/modules/reports/cohort-facts';
import { record } from '../src/modules/billing/service';
import { createCard } from './support/families-harness';
import { env,resetFamilies,active,invoice,receipt,ctx,snapshot } from './support/accounting-review-2';

const period={from:'2026-01-01',to:'2026-02-01'},as_of='2026-06-01T00:00:00.000Z',jan='2026-01-16T12:00:00.000Z',feb='2026-02-16T12:00:00.000Z';
const ids=Array.from({length:20},(_,i)=>'fake-family-'+i);
const evidence:MatchedCohortEvidence={currency:'USD',period,as_of,windowClosed:true,costUniverseComplete:true,reconciled:true,acquisitionPaidFamilyIds:ids,paidFamilyIds:ids,ltvFamilyIds:ids};
const row=(overrides:Partial<DecisionCurrencyInput>={}):DecisionCurrencyInput=>({currency:'USD',adSpendMinor:40000,spendCoverage:'complete',salesCostMinor:20000,salesCostReason:null,paidFamilies:20,cohortNetCashMinor:90000,cohortRevenueMinor:120000,cohortFamilies:20,cohortMature:true,monthlyNetContributionMinor:1200,...overrides});
const build=(r:DecisionCurrencyInput)=>buildDecisionMetrics({as_of,period,currencies:[r]}),metric=(r:DecisionCurrencyInput,key:DecisionMetric['key'])=>build(r).currencies.find(c=>c.currency===r.currency)!.metrics.find(m=>m.key===key)!;
const matchedKeys=['cac_full','roas','roi','payback_months','ltv_to_cac'] as const;
const withheld=(r:DecisionCurrencyInput,key:DecisionMetric['key'])=>expect(metric(r,key)).toMatchObject({value:null,availability:'unavailable',reason_code:'missing_input',n:null});
it('absence, a legacy boolean, disjoint identities, different currency/period/cutoff and incomplete evidence fail closed',()=>{
  const invalid:DecisionCurrencyInput['matchedCohort'][]=[undefined,false,true as unknown as MatchedCohortEvidence,{...evidence,currency:'EGP'},{...evidence,period:{from:'2026-02-01',to:'2026-03-01'}},{...evidence,as_of:feb},{...evidence,windowClosed:false},{...evidence,costUniverseComplete:false},{...evidence,reconciled:false},{...evidence,acquisitionPaidFamilyIds:ids.map(x=>x+'-other')},{...evidence,paidFamilyIds:Array(20).fill(ids[0])}];
  for(const matchedCohort of invalid){
    const r=row({matchedCohort});for(const k of matchedKeys)withheld(r,k);
    expect(metric(r,'cost_per_paid_conversion_ad_only')).toMatchObject({value:2000,basis:'period_flow'});
    expect(metric(r,'ltv_cash').value).toBe(4500);
  }
  const valid=row({matchedCohort:evidence});
  expect(metric(valid,'cac_full').value).toBe(3000);expect(metric(valid,'ltv_to_cac').value).toBe(15000);
  expect(metric(valid,'roas').value).toBe(30000);
  expect(JSON.stringify(build(valid))).not.toContain('fake-family-');
  const disjoint=row({matchedCohort:{...evidence,ltvFamilyIds:ids.map(x=>x+'-other')}});
  expect(metric(disjoint,'cac_full').value).toBe(3000);
  for(const k of ['roas','roi','ltv_to_cac'] as const)withheld(disjoint,k);
  const egp=row({currency:'EGP',matchedCohort:evidence});for(const k of matchedKeys)withheld(egp,k);
});
const fact=(family_root_id:string,currency:Currency,paid_at:string,payment_id=family_root_id+'-'+currency):FirstPaymentFact=>({family_root_id,currency,paid_at,payment_id,amount_minor:100});
it('native first receipt is unique across currencies; ambiguous ties never become arbitrary new customers',()=>{
  const first=ids.flatMap(id=>[fact(id,'USD',jan),fact(id,'EGP',feb)]);
  const touch=ids.map(family_id=>({family_id,ad_account:'usd',clicked_at:'2026-01-01T12:00:00.000Z'}));
  expect(firstNativeCurrencyPayments(first)).toHaveLength(20);
  expect(periodFlowPaidFamilies(first,touch,'2026-01','USD')).toBe(20);
  expect(periodFlowPaidFamilies(first,touch.map(t=>({...t,ad_account:'egp'})),'2026-02','EGP')).toBe(0);
  const tie=[fact('tie','USD',jan,'z'),fact('tie','EGP',jan,'a'),fact('tie','USD',feb,'b')];
  expect(firstNativeCurrencyPayments(tie)).toEqual([]);expect(firstNativeCurrencyPayments([...tie].reverse())).toEqual([]);
  const one=[fact('late','USD',feb)];
  expect(periodFlowPaidFamilies(one,[{family_id:'late',ad_account:'usd',clicked_at:jan}],'2026-01','USD')).toBe(0);
  expect(periodFlowPaidFamilies(one,[{family_id:'late',ad_account:'usd',clicked_at:jan}],'2026-02','USD')).toBe(1);
  expect(periodFlowPaidFamilies(one,[{family_id:'late',ad_account:'usd',clicked_at:'2026-02-17T12:00:00.000Z'}],'2026-02','USD')).toBe(0);
  const r=row({currency:'EGP',paidFamilies:0});expect(metric(r,'cac_full').value).toBeNull();expect(metric(r,'cost_per_paid_conversion_ad_only').value).toBeNull();
});
it('real posted first receipts keep independent LTV cohorts but later currency is not a new acquisition',async()=>{
  await resetFamilies();await active('invoice','payment');
  const f=(await createCard('+12025550180')).family.id;
  const a=await invoice(f,'USD',false),b=await invoice(f,'EGP',false,'2026-02-01','2026-03-01');
  await record(ctx(undefined,env.DB,new Date(jan)),{...receipt(f,a.id,600,'USD'),paid_at:jan});
  await record(ctx(undefined,env.DB,new Date(feb)),{...receipt(f,b.id,800,'EGP'),paid_at:feb});
  const before=await snapshot(),first=await firstQualifyingPayments(env.DB,as_of);
  expect(first.map(r=>r.currency).sort()).toEqual(['EGP','USD']);
  expect(firstNativeCurrencyPayments(first)).toMatchObject([{family_root_id:f,currency:'USD',paid_at:jan}]);
  expect(periodFlowPaidFamilies(first,[{family_id:f,ad_account:'egp',clicked_at:jan}],'2026-02','EGP')).toBe(0);
  expect(await cohortFacts(env.DB,as_of)).toMatchObject([{month:'2026-01',currency:'USD',families:1,net_cash_minor:600},{month:'2026-02',currency:'EGP',families:1,net_cash_minor:800}]);
  expect(await snapshot()).toEqual(before);
},120000);
