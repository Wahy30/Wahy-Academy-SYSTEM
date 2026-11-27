import { env } from 'cloudflare:test';
import type { Role } from '../../src/contracts/types';
import { authorize } from '../../src/worker/rbac';
import { TxImpl } from '../../src/worker/tx';
import { def } from '../../src/modules/meta/module';
import { ulid } from '../../src/shared/ulid';
import { resetFreshFamilyDb } from './fresh-family-db';
import { rows,setting } from './referral-asks-harness';
import { CATALOG,type Dimension } from '../../src/modules/meta/analytics-fixtures';
import { seedAdAnalytics } from '../../src/modules/meta/analytics-seed';
import type { AnalyticsMonth } from '../../src/modules/meta/analytics-validation';
export {rows,setting,CATALOG};
export const resetAnalytics=resetFreshFamilyDb;
export const NOW='2026-11-20T12:00:00.000Z';
export const local=()=>({APP_ENV:'local' as const,DB:env.DB});
export function ctx(role:Role='marketing',write=false,userId='u_'+role){
 const now=new Date(NOW),auth=authorize({kind:'user',role,userId},write?'adSpend.manage':'adSpend.read')!;
 return {db:env.DB,now,auth,tx:new TxImpl({db:env.DB,module:def,actor:`user:${userId}`,now:()=>now})};
}
export const seed=(m:AnalyticsMonth='2026-01')=>seedAdAnalytics(local(),ctx('marketing',true),{month:m});
// Spend exists only in the original table; test-only fake daily data.
export async function spend(d:Dimension,date='2026-01-01',amount=120000,impressions=10000,conversations=600,leads=300){
 await env.DB.prepare('INSERT INTO ad_spend_daily(id,date,account,campaign_id,adset_id,ad_id,spend,spend_charged,currency,impressions,conversations,leads,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?13)').bind(ulid(),date,d.analytics_account,d.analytics_campaign_key,d.analytics_adset_key,d.analytics_ad_key,amount,d.analytics_account==='egp'?amount+Math.round(amount/10):null,d.analytics_currency,impressions,conversations,leads,NOW).run();
}
