import type { Academy } from './analytics-fixtures';
import type { AnalyticsLeaf } from './analytics-queries';
// All academic output across all allowed rollups for the same account/month is suppressed if any atomic leaf is unsafe.
export function academicLeafSafe(a:Academy,k:number){
 const funnel=[a.analytics_academy_families,a.analytics_qualified,a.analytics_trial_booked,a.analytics_trial_attended,a.analytics_new_subscribers,a.analytics_first_paid];
 const quality=[a.analytics_empty,a.analytics_out_of_market,a.analytics_price_objection,a.analytics_academy_families-a.analytics_empty-a.analytics_out_of_market-a.analytics_price_objection];
 const differences=funnel.slice(0,-1).map((v,i)=>v-funnel[i+1]!);
 return [...funnel,...differences,...quality].every(n=>Number.isSafeInteger(n)&&n>=k);
}
export const academicRelease=(leaves:readonly AnalyticsLeaf[],k:number)=>leaves.length>0&&leaves.every(l=>academicLeafSafe(l.academy,k));
