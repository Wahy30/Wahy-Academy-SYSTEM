// Fixed synthetic catalog; never accept arbitrary campaign IDs, personal data or aggregate uploads.
import type { AnalyticsMonth,AnalyticsAccount } from './analytics-validation';
export const FIXTURE='demo_v1' as const;
export const DIM_FIELDS=['analytics_fixture_key','analytics_account','analytics_campaign_key','analytics_adset_key','analytics_ad_key','analytics_platform_key','analytics_objective_key','analytics_business_key','analytics_currency'] as const;
export const ACADEMY_FIELDS=['analytics_academy_families','analytics_qualified','analytics_trial_booked','analytics_trial_attended','analytics_new_subscribers','analytics_first_paid','analytics_first_revenue_minor','analytics_empty','analytics_out_of_market','analytics_price_objection'] as const;
export type Academy=Record<(typeof ACADEMY_FIELDS)[number],number>;
export interface Dimension{analytics_fixture_key:typeof FIXTURE;analytics_account:AnalyticsAccount;analytics_campaign_key:string;analytics_adset_key:string;analytics_ad_key:string;analytics_platform_key:'facebook'|'instagram'|'messenger';analytics_objective_key:'messages'|'leads';analytics_business_key:'demo_inbox_a'|'demo_inbox_b';analytics_currency:'USD'|'EGP'}
function dim(a:AnalyticsAccount,c:string,s:string,ad:string,p:Dimension['analytics_platform_key'],o:Dimension['analytics_objective_key'],b:Dimension['analytics_business_key']):Dimension{
 const key=(n:string)=>'9999999999999999999999999999'+n;
 return {analytics_fixture_key:FIXTURE,analytics_account:a,analytics_campaign_key:key(c),analytics_adset_key:key(s),analytics_ad_key:key(ad),analytics_platform_key:p,analytics_objective_key:o,analytics_business_key:b,analytics_currency:a==='usd'?'USD':'EGP'};
}
export const CATALOG:readonly Dimension[]=[
 dim('usd','01','11','21','facebook','messages','demo_inbox_a'),
 dim('usd','01','11','22','instagram','messages','demo_inbox_a'),
 dim('usd','02','12','23','messenger','leads','demo_inbox_b'),
 dim('egp','03','13','24','facebook','messages','demo_inbox_a'),
 dim('egp','03','14','25','instagram','leads','demo_inbox_b'),
];
export function fixtureAcademy(d:Dimension,m:AnalyticsMonth):Academy{
 const paid=m==='2026-02'&&d.analytics_ad_key.endsWith('21')?3:60;
 // One synthetic acquisition cohort per ad/month, explicitly disjoint; sequential family funnel, disjoint primary quality reasons.
 return {analytics_academy_families:400,analytics_qualified:280,analytics_trial_booked:220,analytics_trial_attended:180,analytics_new_subscribers:120,analytics_first_paid:paid,analytics_first_revenue_minor:paid*(d.analytics_currency==='USD'?4800:150000),analytics_empty:20,analytics_out_of_market:40,analytics_price_objection:80};
}
export interface StoredDimension extends Dimension{id:string;deleted_at:string|null}
export interface StoredAcademy extends Academy{id:string;analytics_dimension_id:string;analytics_fixture_key:typeof FIXTURE;analytics_month:AnalyticsMonth;analytics_currency:Dimension['analytics_currency'];deleted_at:string|null}
export const matchesDimension=(a:StoredDimension,b:Dimension)=>a.deleted_at===null&&DIM_FIELDS.every(k=>a[k]===b[k]);
export const matchesAcademy=(a:StoredAcademy,d:StoredDimension,m:AnalyticsMonth)=>a.deleted_at===null&&a.analytics_dimension_id===d.id&&a.analytics_fixture_key===FIXTURE&&a.analytics_month===m&&a.analytics_currency===d.analytics_currency&&ACADEMY_FIELDS.every(k=>a[k]===fixtureAcademy(d,m)[k]);
