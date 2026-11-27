// 011 Part 32 follow-up: local fictional fixture contract only.
// Neither these ratios nor loader rejection tests establish server semantics.
// DC-T01 still needs the corrected acquisition DTO; DC-T02..T06 remain open
// until the real backend and approved release/finance fixtures are available.
import { describe,expect,it,vi } from 'vitest';
import { ROLE_GRANTS } from '../../contracts/permissions';
import { HttpError,type Me } from '../api';
import { DEFAULT_FILTERS,loadDashboardDemo } from '../../modules/reports/ui/dashboard/demo';
import type { Metric,MetricKey,Scenario } from '../../modules/reports/ui/dashboard/types';
const owner:Me={user:{id:'fictional-owner',name:'Fictional reviewer',username:'fictional',role:'owner',totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS.owner)};
const load=(scenario:Scenario='sample',signal=new AbortController().signal)=>loadDashboardDemo(owner,DEFAULT_FILTERS,scenario,signal);
function metric<K extends MetricKey>(rows:readonly Metric[],key:K,currency:Metric['currency']=null):Extract<Metric,{metric_key:K}>{
 const row=rows.find(r=>r.metric_key===key&&r.currency===currency);expect(row,key+':'+currency).toBeDefined();return row as Extract<Metric,{metric_key:K}>;
}
function measure(value:number|null,label:string):number{
 expect(typeof value,label).toBe('number');expect(Number.isFinite(value),label).toBe(true);expect(value,label).toBeGreaterThanOrEqual(0);return value!;
}
// These demo operands are exact fictional values, not rounded report values.
// Never use this oracle to recompute a real report ratio from rounded operands.
function percent(numerator:number,denominator:number){
 expect(denominator).toBeGreaterThan(0);return numerator/denominator*100;
}
describe('Dashboard local fixture — Part 32 derived values and loader contract',()=>{
 it('DFC-01 hours churn: independently derive stopped hours and rate, excluding erased hours',async()=>{
  const row=metric(await load(),'hours_churn');expect(row.availability).toBe('available');
  const lost=measure(row.lost_hours,'lost_hours'),reduction=measure(row.reduction_hours,'reduction_hours'),opening=measure(row.opening_hours,'opening_hours');
  expect(lost).toBeGreaterThan(0);expect(reduction).toBeGreaterThan(0);expect(row.stopped_hours).toBe(lost+reduction);
  expect(row.hours_churn_percent).toBeCloseTo(percent(lost+reduction,opening),10);
  expect(metric(await load('unavailable'),'hours_churn').hours_churn_percent).toBeNull();
 });
 it('DFC-02 student churn: derive from stopped and opening students, not hours',async()=>{
  const row=metric(await load(),'student_churn');expect(row.availability).toBe('available');
  const opening=measure(row.students_active_start,'students_active_start'),stopped=measure(row.students_stopped,'students_stopped');
  expect(stopped).toBeGreaterThan(0);expect(stopped).toBeLessThan(opening);expect(row.n).toBe(opening);
  expect(row.student_churn_percent).toBeCloseTo(percent(stopped,opening),10);
  expect(metric(await load('unavailable'),'student_churn').student_churn_percent).toBeNull();
 });
 it('DFC-03 trial rates: independently derive both percentages from resolved attempts, not all bookings',async()=>{
  const rows=await load(),rate=metric(rows,'trial_no_show_rate'),outcomes=metric(rows,'trial_outcomes');
  expect(rate.availability).toBe('available');expect(outcomes.availability).toBe('available');
  const attended=measure(outcomes.attended,'attended'),noShow=measure(outcomes.no_show,'no_show'),resolved=attended+noShow;
  expect(attended).toBeGreaterThan(0);expect(noShow).toBeGreaterThan(0);
  expect(rate.attended).toBe(attended);expect(rate.no_show).toBe(noShow);expect(rate.resolved_attempts).toBe(resolved);expect(rate.n).toBe(resolved);
  const total=resolved+measure(outcomes.cancelled,'cancelled')+measure(outcomes.rescheduled,'rescheduled')+measure(outcomes.booked_unresolved,'booked_unresolved');
  expect(outcomes.scheduled_attempts).toBe(total);expect(total).toBeGreaterThan(resolved);
  expect(rate.no_show_percent).toBeCloseTo(percent(noShow,resolved),10);expect(rate.attendance_percent).toBeCloseTo(percent(attended,resolved),10);
  const missing=metric(await load('unavailable'),'trial_no_show_rate');expect(missing.no_show_percent).toBeNull();expect(missing.attendance_percent).toBeNull();
 });
 it.each(['USD','EGP'] as const)('DFC-04 %s: reported_spend is the default in both Meta metrics, even when unavailable',async currency=>{
  const rows=await load(),conversation=metric(rows,'meta_cost_per_conversation',currency),lead=metric(rows,'meta_cost_per_lead',currency);
  for(const row of [conversation,lead]){expect(row.availability).toBe('available');expect(row.spend_basis).toBe('reported_spend');}
  const spend=measure(conversation.spend_minor,'spend_minor'),conversations=measure(conversation.conversations,'conversations'),leads=measure(lead.leads,'leads');
  expect(spend).toBeGreaterThan(0);expect(conversations).toBeGreaterThan(0);expect(leads).toBeGreaterThan(0);expect(lead.spend_minor).toBe(spend);
  expect(conversation.cost_per_conversation_minor).toBe(Math.round(spend/conversations));expect(lead.cost_per_lead_minor).toBe(Math.round(spend/leads));
  const missing=await load('unavailable');
  for(const key of ['meta_cost_per_conversation','meta_cost_per_lead'] as const){const row=metric(missing,key,currency);expect(row.availability).toBe('unavailable');expect(row.spend_basis).toBe('reported_spend');expect(row.spend_minor).toBeNull();}
 });
 it('DFC-05 real demo error scenario rejects as HttpError 500/internal, not empty or unavailable data',async()=>{
  const fetch=vi.fn();vi.stubGlobal('fetch',fetch);
  try{
   // Positive control: same actor, filters and live signal return sample rows.
   expect(await load()).toHaveLength(15);
   const pending=load('error');await expect(pending).rejects.toBeInstanceOf(HttpError);await expect(pending).rejects.toMatchObject({status:500,code:'internal'});
   expect(await load('empty')).toEqual([]);expect(fetch).not.toHaveBeenCalled();
  }finally{vi.unstubAllGlobals();}
 });
 it.each(['sample','empty','unavailable','error'] as const)('DFC-06 %s: already-aborted signal rejects with AbortError before scenario handling',async scenario=>{
  const controller=new AbortController();controller.abort();expect(controller.signal.aborted).toBe(true);
  const pending=load(scenario,controller.signal);
  await expect(pending).rejects.toBeInstanceOf(DOMException);await expect(pending).rejects.toMatchObject({name:'AbortError'});
  // A fresh signal restores the normal scenario. Do not assert asynchronous
  // in-flight cancellation: this fixture loader has no asynchronous I/O.
  const live=new AbortController().signal;expect(live.aborted).toBe(false);
  if(scenario==='error')await expect(load(scenario,live)).rejects.toMatchObject({status:500,code:'internal'});
  else if(scenario==='empty')expect(await load(scenario,live)).toEqual([]);
  else{const rows=await load(scenario,live);expect(rows).toHaveLength(15);expect(metric(rows,'hours_churn').availability).toBe(scenario==='sample'?'available':'unavailable');}
 });
});
