import { conflict,minor,type AnalyticsGroup } from './analytics-validation';
import { ACADEMY_FIELDS,type Academy,type Dimension } from './analytics-fixtures';
import type { AnalyticsLeaf,SpendRow } from './analytics-queries';
export type CostBasis='spend'|'charged';
const MAX=BigInt(Number.MAX_SAFE_INTEGER);
function safe(v:bigint){if(v<0n||v>MAX)return conflict('analytics aggregate overflow');return Number(v);}
const sum=(values:readonly number[])=>safe(values.reduce((n,v)=>n+BigInt(minor(v)),0n));
function scaled(n:number|null,d:number|null,multiplier:bigint,display:number){
 if(n===null||d===null||d===0)return null;
 const den=BigInt(minor(d)),numer=BigInt(minor(n))*multiplier;
 return safe((numer+den/2n)/den)/display;
}
// All monetary outputs rounded half-up in integer minor units; decimal outputs are dimensionless rates only.
const cost=(n:number|null,d:number|null)=>scaled(n,d,1n,1);
const pct=(n:number|null,d:number|null)=>scaled(n,d,10000n,100);
const ratio=(n:number|null,d:number|null)=>scaled(n,d,10000n,10000);
const gap=(n:number|null,d:number)=>n===null?null:n-d;
export function groupKey(d:Dimension,g:AnalyticsGroup):string{
 switch(g){case 'account':return d.analytics_account;case 'campaign':return d.analytics_campaign_key;case 'adset':return d.analytics_adset_key;case 'ad':return d.analytics_ad_key;case 'platform':return d.analytics_platform_key;case 'objective':return d.analytics_objective_key;case 'business':return d.analytics_business_key;}
}
export function aggregateRows(leaves:readonly AnalyticsLeaf[],g:AnalyticsGroup,basis:CostBasis,release:boolean){
 const groups=new Map<string,AnalyticsLeaf[]>();
 for(const leaf of leaves){const key=groupKey(leaf.dimension,g),arr=groups.get(key)??[];arr.push(leaf);groups.set(key,arr);}
 return [...groups.entries()].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,ls])=>{
  const currency=ls[0]!.dimension.analytics_currency;
  if(ls.some(l=>l.dimension.analytics_currency!==currency))return conflict('mixed analytics currency');
  const complete=ls.every(l=>l.spend.length>0),ss=ls.flatMap(l=>l.spend);
  const total=(k:'spend'|'impressions'|'conversations'|'leads')=>complete?sum(ss.map(s=>s[k])):null;
  const spend=total('spend'),charged=complete&&currency==='EGP'?sum(ss.map(s=>s.spend_charged!)):null,amount=basis==='charged'?charged:spend;
  const impressions=total('impressions'),conversations=total('conversations'),leads=total('leads');
  const base={analytics_group_key:key,analytics_currency:currency,analytics_spend_minor:spend,analytics_charged_minor:charged,analytics_impressions:impressions,analytics_platform_conversations:conversations,analytics_platform_leads:leads,analytics_cpm_minor:scaled(amount,impressions,1000n,1),analytics_cost_conversation_minor:cost(amount,conversations),analytics_cpl_minor:cost(amount,leads)};
  if(!release)return base;
  const a=Object.fromEntries(ACADEMY_FIELDS.map(k=>[k,sum(ls.map(l=>l.academy[k]))])) as Academy;
  return {...base,...a,
   analytics_cpql_minor:cost(amount,a.analytics_qualified),
   analytics_cost_trial_booked_minor:cost(amount,a.analytics_trial_booked),
   analytics_cost_trial_attended_minor:cost(amount,a.analytics_trial_attended),
   analytics_cost_paying_family_minor:cost(amount,a.analytics_first_paid),
   analytics_attendance_pct:pct(a.analytics_trial_attended,a.analytics_trial_booked),
   analytics_qualification_pct:pct(a.analytics_qualified,a.analytics_academy_families),
   analytics_paid_per_platform_conversation_pct:pct(a.analytics_first_paid,conversations),
   analytics_paid_per_attended_pct:pct(a.analytics_first_paid,a.analytics_trial_attended),
   analytics_first_roas:ratio(a.analytics_first_revenue_minor,amount),
   analytics_empty_pct:pct(a.analytics_empty,a.analytics_academy_families),
   analytics_out_of_market_pct:pct(a.analytics_out_of_market,a.analytics_academy_families),
   analytics_price_objection_pct:pct(a.analytics_price_objection,a.analytics_academy_families),
   analytics_conversation_gap:gap(conversations,a.analytics_academy_families),
   analytics_lead_gap:gap(leads,a.analytics_qualified)};
 });
}
