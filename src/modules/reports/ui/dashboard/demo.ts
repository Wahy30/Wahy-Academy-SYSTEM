import type { Me } from '../../../../web/api';
import { permissionScope } from '../../../../web/access';
import { HttpError } from '../../../../web/api';
import { validRange,validMonth } from '../client';
import type { Currency,Filters,Metric,MetricKey,Overdue,Period,Scenario } from './types';
export const DEFAULT_FILTERS:Filters={from:'2026-10-01',to:'2026-11-01',month:'2026-10'};
export const CURRENCIES=['USD','EGP'] as const;
const financial=new Set<MetricKey>(['cash_collections','invoice_collection_rate','overdue_receivables']);
const advertising=new Set<MetricKey>(['meta_cost_per_conversation','meta_cost_per_lead']);
const trials=new Set<MetricKey>(['trial_outcomes','trial_no_show_rate']);
const all=(me:Me,p:Parameters<typeof permissionScope>[1])=>permissionScope(me,p)==='all';
export const canDashboard=(me:Me)=>['owner','admin','marketing'].includes(me.user.role)&&all(me,'reports.read');
export function canMetric(me:Me,key:MetricKey){
  if(!canDashboard(me))return false;
  const admin=me.user.role==='owner'||me.user.role==='admin';
  if(financial.has(key))return admin&&all(me,'billing.read');
  // Deliberately narrower than the proposed DTO's Meta audience: user's money-card rule.
  if(advertising.has(key))return admin&&all(me,'adSpend.read');
  if(key==='attribution_coverage')return admin&&all(me,'billing.read')&&all(me,'families.read');
  if(trials.has(key))return all(me,'trials.read');
  return all(me,'subscriptions.aggregate');
}
export const validFilters=(f:Filters)=>validRange(f.from,f.to)&&validMonth(f.month);
const period=(from:string,to:string):Period=>({from,to,timezone:'Africa/Cairo'});
const flow=period(DEFAULT_FILTERS.from,DEFAULT_FILTERS.to),month=flow,as_of='2026-11-01T08:00:00.000Z';
const sample=(n:number|null)=>({n,small_sample:n===null?null:n<20});
const base={period:flow,as_of,availability:'available',reason_code:null} as const;
const missing={availability:'unavailable',reason_code:'missing_source'} as const;
function meta(c:Currency):Metric[]{
  const usd=c==='USD',spend=usd?10000:750000,conversations=usd?40:50,leads=usd?10:25;
  return [{...base,metric_key:'meta_cost_per_conversation',currency:c,source:'meta_daily',n_unit:'meta_conversation',...sample(conversations),spend_minor:spend,conversations,cost_per_conversation_minor:usd?250:15000,spend_basis:'reported_spend',observed_days:31},
    {...base,metric_key:'meta_cost_per_lead',currency:c,source:'meta_daily',n_unit:'meta_lead',...sample(leads),spend_minor:spend,leads,cost_per_lead_minor:usd?1000:30000,spend_basis:'reported_spend',observed_days:31}];
}
function finance(c:Currency):Metric[]{
  const usd=c==='USD';
  const overdue:Overdue=usd?{...base,metric_key:'overdue_receivables',currency:'USD',source:'billing_source',n_unit:'invoice',...sample(0),overdue_amount_minor:0,overdue_invoice_count:0,grace_days:7}:{...base,...missing,metric_key:'overdue_receivables',currency:'EGP',source:'billing_source',n_unit:'invoice',...sample(null),overdue_amount_minor:null,overdue_invoice_count:null,grace_days:null};
  return [{...base,metric_key:'cash_collections',currency:c,source:'billing_source',n_unit:'payment',...sample(usd?22:19),gross_receipts_minor:usd?120000:4200000,recorded_refunds_minor:usd?10000:200000,cash_corrections_minor:0,net_cash_minor:usd?110000:4000000},
    {...base,metric_key:'invoice_collection_rate',currency:c,source:'billing_source',n_unit:'invoice',...sample(20),due_net_minor:usd?100000:4000000,allocated_cash_net_minor:usd?75000:3000000,noncash_settlement_minor:usd?5000:200000,collection_percent:75},overdue];
}
function fixtures(me:Me):Metric[]{
  const general:Metric[]=[
    {...base,metric_key:'attribution_coverage',currency:null,source:'attribution_payment',n_unit:'family',...sample(null),availability:'unavailable',reason_code:'incomplete_attribution',eligible_paid_families:null,matched_first_touch_families:null,organic_families:null,manual_families:null,ambiguous_families:null,unknown_families:null,coverage_percent:null},
    {...base,period:month,metric_key:'hours_churn',currency:null,source:'reports_hours',n_unit:'opening_student',...sample(20),opening_hours:200,stopped_hours:20,lost_hours:15,reduction_hours:5,erased_hours:0,hours_churn_percent:10},
    {...base,period:month,metric_key:'student_churn',currency:null,source:'reports_hours',n_unit:'opening_student',...sample(20),students_active_start:20,students_stopped:2,student_churn_percent:10},
    {...base,metric_key:'trial_outcomes',currency:null,source:'trials',n_unit:'trial_attempt',...sample(25),scheduled_attempts:25,attended:16,no_show:4,cancelled:2,rescheduled:1,booked_unresolved:2,report_submitted:14,offer_sent:10},
    {...base,metric_key:'trial_no_show_rate',currency:null,source:'trials',n_unit:'trial_attempt',...sample(20),attended:16,no_show:4,resolved_attempts:20,no_show_percent:20,attendance_percent:80}
  ];
  const rows=general.filter(r=>canMetric(me,r.metric_key));
  if(canMetric(me,'meta_cost_per_conversation'))for(const c of CURRENCIES)rows.push(...meta(c));
  if(canMetric(me,'cash_collections'))for(const c of CURRENCIES)rows.push(...finance(c));
  return rows;
}
function unavailable(row:Metric):Metric{
  // Only existing numeric fields; no computed substitutes or added DTO keys.
  const next={...row,availability:'unavailable',reason_code:'missing_source',n:null,small_sample:null} as Metric;
  for(const [key,value] of Object.entries(next))if(typeof value==='number')Object.assign(next,{[key]:null});
  return next;
}
export type DashboardLoader=(me:Me,filters:Filters,scenario:Scenario,signal:AbortSignal)=>Promise<readonly Metric[]>;
export const loadDashboardDemo:DashboardLoader=async(me,f,scenario,signal)=>{
  if(!canDashboard(me))throw new HttpError(403,'forbidden');
  if(!validFilters(f))throw new HttpError(400,'validation');
  if(signal.aborted)throw new DOMException('Aborted','AbortError');
  if(scenario==='error')throw new HttpError(500,'internal');
  if(scenario==='empty')return [];
  // Fixed fictional snapshot. Other dates never pretend to have matching historical data.
  const rows=fixtures(me).filter(r=>r.metric_key==='hours_churn'||r.metric_key==='student_churn'?f.month===DEFAULT_FILTERS.month:f.from===DEFAULT_FILTERS.from&&f.to===DEFAULT_FILTERS.to);
  return scenario==='unavailable'?rows.map(unavailable):rows;
};
