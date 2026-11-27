// Phase 1 DTO contract probes: fictional demo output only, not a server/HTTP review.
// Source: DASHBOARD-PHASE1-DTO-SPEC.md @ 70926705d5a4180c82df5165e840842a3df83e44.
// The screen checkout still uses the older attribution shape; do not silently
// claim compliance with the revised acquisition/suppression contract.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe,expect,it,vi } from 'vitest';
import { DecisionDashboard } from '../../modules/reports/ui/dashboard/DecisionDashboard';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { Me,Role } from '../api';
import { DEFAULT_FILTERS,loadDashboardDemo } from '../../modules/reports/ui/dashboard/demo';
import type { Metric,MetricKey,Scenario } from '../../modules/reports/ui/dashboard/types';

const actor=(role:Role):Me=>({user:{id:'fictional-'+role,name:'Fictional reviewer',username:'fictional',role,totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS[role])});
const load=(role:Role='owner',scenario:Scenario='sample')=>loadDashboardDemo(actor(role),DEFAULT_FILTERS,scenario,new AbortController().signal);
const common=['metric_key','period','as_of','currency','n','n_unit','small_sample','availability','reason_code','source'];
// Independent allowlists transcribed from the latest spec, not from actual rows.
const specific:Record<MetricKey,readonly string[]>={
 meta_cost_per_conversation:['spend_minor','conversations','cost_per_conversation_minor','spend_basis','observed_days'],
 meta_cost_per_lead:['spend_minor','leads','cost_per_lead_minor','spend_basis','observed_days'],
 attribution_coverage:['eligible_families','matched_first_touch_families','organic_families','referral_families','manual_families','ambiguous_families','unknown_families','coverage_percent'],
 hours_churn:['opening_hours','stopped_hours','lost_hours','reduction_hours','erased_hours','hours_churn_percent'],
 student_churn:['students_active_start','students_stopped','student_churn_percent'],
 trial_outcomes:['scheduled_attempts','attended','no_show','cancelled','rescheduled','booked_unresolved','report_submitted','offer_sent'],
 trial_no_show_rate:['attended','no_show','resolved_attempts','no_show_percent','attendance_percent'],
 cash_collections:['gross_receipts_minor','recorded_refunds_minor','cash_corrections_minor','net_cash_minor'],
 invoice_collection_rate:['due_net_minor','allocated_cash_net_minor','noncash_settlement_minor','collection_percent'],
 overdue_receivables:['overdue_amount_minor','overdue_invoice_count','grace_days']
};
// Temporary characterization: permit the old, wholly unavailable coverage DTO
// until Claude implements the corrected acquisition contract. No mixed schema,
// no published paid-family counts, and no relaxed allowlist for other metrics.
const legacyCoverage=['eligible_paid_families','matched_first_touch_families','organic_families','manual_families','ambiguous_families','unknown_families','coverage_percent'];
const fields=(row:Metric)=>row.metric_key==='attribution_coverage'&&Object.hasOwn(row,'eligible_paid_families')?legacyCoverage:specific[row.metric_key];
const values=(row:Metric)=>row as unknown as Record<string,unknown>;
const keys=Object.keys(specific) as MetricKey[];
const monetary:readonly MetricKey[]=['meta_cost_per_conversation','meta_cost_per_lead','cash_collections','invoice_collection_rate','overdue_receivables'];
const reasons=['missing_source','incomplete_period','zero_denominator','incomplete_attribution','missing_fx','unreconciled','insufficient_history','invalid_source','unsupported_basis','privacy_suppressed'];
const find=(rows:readonly Metric[],key:MetricKey,currency:Metric['currency']=null)=>{const row=rows.find(r=>r.metric_key===key&&r.currency===currency);expect(row,key+':'+currency).toBeDefined();return row!;};
const pair=(r:Metric)=>r.metric_key+':'+(r.currency??'none');
function assertUnavailable(row:Metric){
 expect(row.availability,pair(row)).toBe('unavailable');expect(reasons,pair(row)).toContain(row.reason_code);
 expect(row.n,pair(row)).toBeNull();expect(row.small_sample,pair(row)).toBeNull();
 for(const key of fields(row).filter(k=>k!=='spend_basis'))expect(values(row)[key],pair(row)+'.'+key).toBeNull();
}

describe('Dashboard phase 1 — local fixture contract (no backend implementation)',()=>{
 it.each(['owner','admin','marketing'] as const)('DC-01 %s: exact DTO keys, single currency per monetary row and no cross-currency total',async role=>{
  const rows=await load(role);expect(rows.length).toBeGreaterThan(0);
  const visible=new Set(rows.map(r=>r.metric_key));expect([...visible]).toEqual(expect.arrayContaining(['hours_churn','student_churn','trial_outcomes','trial_no_show_rate']));
  if(role!=='marketing'){expect(visible).toEqual(new Set(keys));expect(rows).toHaveLength(15);}
  expect(new Set(rows.map(pair)).size).toBe(rows.length);
  for(const row of rows){
   expect(Object.keys(row).sort(),pair(row)).toEqual([...common,...fields(row)].sort());
   expect(Object.keys(row.period).sort(),pair(row)).toEqual(['from','timezone','to']);
   expect(row.period.timezone).toBe('Africa/Cairo');
   expect(row.period.from).toBe(DEFAULT_FILTERS.from);expect(row.period.to).toBe(DEFAULT_FILTERS.to);
   if(monetary.includes(row.metric_key))expect(['USD','EGP']).toContain(row.currency);else expect(row.currency).toBeNull();
   // The only nested object is the exact period DTO; scalar fields cannot hide totals.
   for(const [key,value] of Object.entries(row))if(key!=='period')expect(value===null||['number','string','boolean'].includes(typeof value),pair(row)+'.'+key).toBe(true);
   if(Object.hasOwn(row,'eligible_paid_families')){expect(row.source).toBe('attribution_payment');assertUnavailable(row);}
  }
  for(const key of visible)expect(rows.filter(r=>r.metric_key===key).map(r=>r.currency).sort()).toEqual(monetary.includes(key)?['EGP','USD']:[null]);
 });
 it('DC-02: native currency fixture amounts stay separate; all monetary values are safe integer minor units, never -0',async()=>{
  const rows=await load(),moneyRows=rows.filter(r=>monetary.includes(r.metric_key));expect(moneyRows).toHaveLength(10);
  // Distinct positive controls detect replacing a per-currency amount with a mixed sum.
  const expected:Record<string,Record<string,number|null>>={
   'meta_cost_per_conversation:USD':{spend_minor:10000,cost_per_conversation_minor:250},
   'meta_cost_per_conversation:EGP':{spend_minor:750000,cost_per_conversation_minor:15000},
   'meta_cost_per_lead:USD':{spend_minor:10000,cost_per_lead_minor:1000},
   'meta_cost_per_lead:EGP':{spend_minor:750000,cost_per_lead_minor:30000},
   'cash_collections:USD':{gross_receipts_minor:120000,recorded_refunds_minor:10000,cash_corrections_minor:0,net_cash_minor:110000},
   'cash_collections:EGP':{gross_receipts_minor:4200000,recorded_refunds_minor:200000,cash_corrections_minor:0,net_cash_minor:4000000},
   'invoice_collection_rate:USD':{due_net_minor:100000,allocated_cash_net_minor:75000,noncash_settlement_minor:5000},
   'invoice_collection_rate:EGP':{due_net_minor:4000000,allocated_cash_net_minor:3000000,noncash_settlement_minor:200000},
   'overdue_receivables:USD':{overdue_amount_minor:0},'overdue_receivables:EGP':{overdue_amount_minor:null}
  };
  for(const row of moneyRows){
   expect(['USD','EGP']).toContain(row.currency);
   const amounts=Object.fromEntries(Object.entries(row).filter(([k])=>k.endsWith('_minor')));
   expect(amounts,pair(row)).toEqual(expected[pair(row)]);
   for(const [key,value] of Object.entries(amounts)){
    if(value===null)continue;
    expect(typeof value,pair(row)+'.'+key).toBe('number');expect(Number.isSafeInteger(value),key).toBe(true);expect(Object.is(value,-0),key).toBe(false);
    if(key!=='net_cash_minor')expect(value).toBeGreaterThanOrEqual(0);
   }
  }
 });
 it.each(['owner','admin','marketing'] as const)('DC-03 %s: unavailable scenario retains DTO shape and reason, never replaces missing numbers with zero',async role=>{
  const sample=await load(role),missing=await load(role,'unavailable');expect(sample.length).toBeGreaterThan(0);expect(missing.map(pair)).toEqual(sample.map(pair));
  for(const row of missing){
   const original=find(sample,row.metric_key,row.currency);
   expect(Object.keys(row).sort(),pair(row)).toEqual(Object.keys(original).sort());
   expect(row.period).toEqual(original.period);expect(row.as_of).toBe(original.as_of);expect(row.source).toBe(original.source);expect(row.n_unit).toBe(original.n_unit);
   expect(row.reason_code).toBe('missing_source');assertUnavailable(row);
  }
 });
 it('DC-04: known zero is distinct from missing values in the same monetary metric',async()=>{
  const rows=await load(),usd=find(rows,'overdue_receivables','USD'),egp=find(rows,'overdue_receivables','EGP');
  expect(usd).toMatchObject({availability:'available',reason_code:null,n:0,small_sample:true,overdue_amount_minor:0,overdue_invoice_count:0});
  expect(Object.is(values(usd).overdue_amount_minor,-0)).toBe(false);
  expect(egp.reason_code).toBe('missing_source');assertUnavailable(egp);
  for(const row of rows){if(row.availability==='unavailable')assertUnavailable(row);else expect(row.reason_code,pair(row)).toBeNull();}
 });
 it('DC-05: statistical small_sample warning matches actual demo n, including 0, 19, 20 and null',async()=>{
  const rows=await load(),seen=new Set(rows.map(r=>r.n));for(const n of [0,19,20,null])expect(seen).toContain(n);
  for(const row of rows){
   if(row.n===null){expect(row.small_sample,pair(row)).toBeNull();continue;}
   expect(Number.isSafeInteger(row.n)).toBe(true);expect(row.n).toBeGreaterThanOrEqual(0);expect(Object.is(row.n,-0)).toBe(false);
   expect(row.small_sample,pair(row)).toBe(row.n<20);
  }
  expect(find(rows,'cash_collections','EGP')).toMatchObject({n:19,small_sample:true});
  expect(find(rows,'invoice_collection_rate','USD')).toMatchObject({n:20,small_sample:false});
 });
 it('DC-06: the existing attribution demo publishes no counts, denominator, percentage or sample size',async()=>{
  for(const role of ['owner','admin'] as const)for(const scenario of ['sample','unavailable'] as const){
   const row=find(await load(role,scenario),'attribution_coverage');
   expect(row.currency).toBeNull();expect(row.n_unit).toBe('family');assertUnavailable(row);
  }
  // This pins only the existing unavailable fixture, not the future k=20 policy.
 });
 // screen-dashboard-3 retains a local fixture loader; these tests exercise
 // actual preview behavior for the six backlog items, not the missing server
 // rules. Keep each original TODO until its real implementation exists.
 it('DC-T01-preview: legacy coverage never publishes a paid-family value and respects the narrower current grants',async()=>{
  for(const role of ['owner','admin'] as const){
   const me=actor(role),rows=await load(role),coverage=find(rows,'attribution_coverage');
   expect(coverage.source).toBe('attribution_payment');expect(Object.keys(coverage).sort()).toEqual([...common,...legacyCoverage].sort());assertUnavailable(coverage);
   expect(coverage.reason_code).toBe('incomplete_attribution');
   for(const grant of ['families.read','billing.read']){
    const restricted={...me,permissions:me.permissions.filter(p=>p!==grant)},result=await loadDashboardDemo(restricted,DEFAULT_FILTERS,'sample',new AbortController().signal);
    expect(result.some(r=>r.metric_key==='hours_churn')).toBe(true);expect(result.some(r=>r.metric_key==='attribution_coverage')).toBe(false);
   }
  }
  expect((await load('marketing')).some(r=>r.metric_key==='attribution_coverage')).toBe(false);
 });
 it('DC-T02-preview: unavailable attribution renders no numeric facts or exact sample in the real card',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  try{
   await act(async()=>root.render(<DecisionDashboard me={actor('owner')}/>));
   const card=host.querySelector<HTMLElement>('[data-metric="attribution_coverage"]');expect(card).not.toBeNull();
   expect(card!.querySelector('.decision-value')?.textContent).toBe('غير متاح');
   const details=Array.from(card!.querySelectorAll('.decision-facts dd'),el=>el.textContent);expect(details).toHaveLength(6);expect(details.every(v=>v==='غير متاح')).toBe(true);
   expect(card!.querySelector('footer')?.textContent).toContain('العينة (n): غير متاح');expect(card!.textContent).toContain('حجم العينة غير متاح');expect(card!.textContent).not.toContain('عينة صغيرة');
   // Positive control: a real known small sample elsewhere is not hidden by
   // simply hiding every warning or every number in every metric.
   const cash=host.querySelector('[data-metric="cash_collections"][data-currency="EGP"]');expect(cash?.querySelector('.decision-warning')?.textContent).toBe('عينة صغيرة');expect(cash?.querySelector('footer')?.textContent).toContain('العينة (n): 19');
  }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
 });
 it('DC-T03-preview: fixed snapshot only; shifted, overlapping and other-month flow windows do not produce coverage rows',async()=>{
  const me=actor('owner'),signal=()=>new AbortController().signal,baseline=await load('owner'),coverage=find(baseline,'attribution_coverage');
  assertUnavailable(coverage);
  for(const f of [{...DEFAULT_FILTERS,from:'2026-10-02'},{...DEFAULT_FILTERS,to:'2026-10-31'},{...DEFAULT_FILTERS,from:'2026-09-30',to:'2026-10-30'},{...DEFAULT_FILTERS,from:'2026-11-01',to:'2026-12-01'}]){
   const rows=await loadDashboardDemo(me,f,'sample',signal());
   expect(rows.map(r=>r.metric_key).sort()).toEqual(['hours_churn','student_churn']);
   expect(rows.some(r=>r.metric_key==='attribution_coverage')).toBe(false);
  }
  expect(await loadDashboardDemo(me,{from:'2026-11-01',to:'2026-12-01',month:'2026-11'},'sample',signal())).toEqual([]);
  expect(await load('owner')).toEqual(baseline);expect(find(await load('admin'),'attribution_coverage')).toEqual(coverage);
  // This is fixed-fixture selection, not a server release or inference guarantee.
 });
 it('DC-T04-preview: actual cash fixture keeps receipt count, refund and correction components separate per currency',async()=>{
  const rows=await load(),cash=rows.filter(r=>r.metric_key==='cash_collections');
  expect(cash).toHaveLength(2);expect(cash.map(r=>r.currency).sort()).toEqual(['EGP','USD']);
  for(const row of cash){
   expect(row.availability).toBe('available');expect(row.n_unit).toBe('payment');
   expect(row.n).toBe(row.currency==='USD'?22:19);
   expect(row.gross_receipts_minor).not.toBeNull();expect(row.recorded_refunds_minor).toBeGreaterThan(0);expect(row.cash_corrections_minor).toBe(0);
   expect(row.net_cash_minor).toBe(row.gross_receipts_minor!-row.recorded_refunds_minor!-row.cash_corrections_minor!);
   expect(row.net_cash_minor).not.toBe(row.gross_receipts_minor);
  }
  // No raw receipt rows or kind predicate in this loader; DC-T04 remains TODO.
 });
 it('DC-T05-preview: actual collection rate uses the separate cash numerator, not cash plus noncash settlement',async()=>{
  const rows=await load(),collection=rows.filter(r=>r.metric_key==='invoice_collection_rate');
  expect(collection).toHaveLength(2);expect(collection.map(r=>r.currency).sort()).toEqual(['EGP','USD']);
  for(const row of collection){
   expect(row.availability).toBe('available');expect(row.n_unit).toBe('invoice');expect(row.due_net_minor).toBeGreaterThan(0);expect(row.noncash_settlement_minor).toBeGreaterThan(0);
   expect(row.collection_percent).toBe(100*row.allocated_cash_net_minor!/row.due_net_minor!);
   expect(row.collection_percent).not.toBe(100*(row.allocated_cash_net_minor!+row.noncash_settlement_minor!)/row.due_net_minor!);
  }
  // These are fixture facts, not proof of payment-kind selection or allocation history.
 });
 it('DC-T06-preview: actual local loader enforces role boundaries, validation, unavailable DTOs and no HTTP calls',async()=>{
  const fetch=vi.fn();vi.stubGlobal('fetch',fetch);
  try{
   for(const scenario of ['sample','unavailable'] as const){
    for(const role of ['owner','admin','marketing'] as const){
     const rows=await load(role,scenario),expected=role==='marketing'?['hours_churn','student_churn','trial_outcomes','trial_no_show_rate']:keys;
     expect(new Set(rows.map(r=>r.metric_key))).toEqual(new Set(expected));expect(rows).toHaveLength(role==='marketing'?4:15);
     for(const row of rows){expect(Object.keys(row).sort()).toEqual([...common,...fields(row)].sort());if(scenario==='unavailable')assertUnavailable(row);}
    }
    for(const role of ['sales','coordinator','teacher'] as const)await expect(load(role,scenario)).rejects.toMatchObject({status:403,code:'forbidden'});
   }
   const me=actor('owner'),signal=new AbortController().signal;
   await expect(loadDashboardDemo({...me,permissions:me.permissions.filter(p=>p!=='reports.read')},DEFAULT_FILTERS,'sample',signal)).rejects.toMatchObject({status:403,code:'forbidden'});
   for(const f of [{...DEFAULT_FILTERS,from:'2026-02-30'},{...DEFAULT_FILTERS,to:'2026-11-02'},{...DEFAULT_FILTERS,month:'2026-13'}])await expect(loadDashboardDemo(me,f,'sample',signal)).rejects.toMatchObject({status:400,code:'validation'});
   expect(fetch).not.toHaveBeenCalled();
  }finally{vi.unstubAllGlobals();}
 });
 // Pending implementation: no fabricated aggregate function or test-only
 // suppression algorithm that would pass independently of the production code.
 it.todo('DC-T01 acquisition coverage: eligible_families + referral_families, attribution_acquisition source, no paid-family denominator (screen still on old unavailable DTO)');
 it.todo('DC-T02 k=20 release rule: n=null/0/1/19 withheld; n=20 all matched and n=40 split 20+20 releasable; 19+1 and 99+1 withheld with n, all counts, ratio and small_sample null (no coverage aggregator/suppressor; owner decision pending)');
 it.todo('DC-T03 complementary suppression: no inference from overlapping windows, totals, revisions, roles or exports; fixed completed month snapshot (no approved release layer)');
 it.todo("DC-T04 cash receipts: seed payment and refund kinds plus deleted payment and split allocations; gross_receipts_minor and n count only live kind='payment' once per receipt/currency (no dashboard cash query)");
 it.todo("DC-T05 invoice collection numerator: exclude allocations linked to kind='refund', distinguish noncash credit and corrections (no dashboard collection query or approved cutoff)");
 it.todo('DC-T06 server HTTP aggregate contract: strict DTO keys/currencies, unavailable reason/null, safe integer minor units/no -0, authorization and no mixed totals (no registered dashboard aggregate route)');
});
