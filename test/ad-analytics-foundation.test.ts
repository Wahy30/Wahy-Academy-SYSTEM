import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { seedAdAnalytics } from '../src/modules/meta/analytics-seed';
import { PRIVACY_REGISTRY } from '../src/worker/privacy';
import { PERSONAL_FIELDS } from '../src/worker/personal-fields';
import { CATALOG,ctx,local,rows,resetAnalytics,seed,spend } from './support/ad-analytics-harness';
describe('fictional ad analytics foundation',()=>{
 beforeEach(resetAnalytics,60000);
 it('ADA-001 fixed local aggregate fixture, idempotent and no spend write',async()=>{
  await spend(CATALOG[0]!);const before=await rows('SELECT * FROM ad_spend_daily');
  expect(await seed()).toMatchObject({inserted:10,fixture:'demo_v1',month:'2026-01'});
  expect(await seed()).toMatchObject({inserted:0});expect(await seed('2026-02')).toMatchObject({inserted:5});
  expect(await rows('SELECT * FROM ad_spend_daily')).toEqual(before);
  expect(await rows("SELECT id FROM audit_log WHERE entity IN ('ad_analytics_dimensions','ad_analytics_fixture_monthly')")).toHaveLength(15);
 });
 it('ADA-002 explicit human permissions, no production/staging or arbitrary aggregate upload',async()=>{
  for(const role of ['admin','sales'] as const)await expect(seedAdAnalytics(local(),ctx(role),{month:'2026-01'})).rejects.toMatchObject({code:'forbidden'});
  for(const APP_ENV of ['production','staging'] as const)await expect(seedAdAnalytics({APP_ENV,DB:env.DB},ctx('owner',true),{month:'2026-01'})).rejects.toMatchObject({code:'forbidden'});
  for(const input of [{month:'2026-04'},{month:'2026-01',family_id:'fake'},{month:'2026-01',analytics_first_revenue_minor:1}])await expect(seedAdAnalytics(local(),ctx('owner',true),input)).rejects.toMatchObject({code:'validation'});
  const c=ctx('owner',true);await env.DB.prepare("UPDATE users SET active=0 WHERE id='u_owner'").run();await expect(seedAdAnalytics(local(),c,{month:'2026-01'})).rejects.toMatchObject({code:'forbidden'});
 });
 it('ADA-003 schema currency, integer and funnel checks; no personal references',async()=>{
  await seed();const [r]=await rows<{id:string}>('SELECT id FROM ad_analytics_fixture_monthly LIMIT 1');
  for(const [col,val] of [['analytics_first_revenue_minor',1.5],['analytics_first_revenue_minor',-1],['analytics_currency','EUR'],['analytics_qualified',999],['analytics_empty',401]] as const)await expect(env.DB.prepare('UPDATE ad_analytics_fixture_monthly SET '+col+'=?1 WHERE id=?2').bind(val,r!.id).run()).rejects.toThrow();
  for(const table of ['ad_analytics_dimensions','ad_analytics_fixture_monthly']){
   const cols=(await rows<{name:string}>('SELECT name FROM pragma_table_info(?1)',table)).map(r=>r.name);
   expect(cols.some(k=>/family_id|child_id|teacher_id|phone|email|notes/.test(k))).toBe(false);
   const reg=PRIVACY_REGISTRY[table]!;expect(reg.owner).toBe('meta');expect(Object.keys(reg.personal)).toEqual([]);expect([...reg.other].sort()).toEqual(cols.sort());
   for(const k of cols.filter(k=>k.startsWith('analytics_')))expect(PERSONAL_FIELDS).not.toContain(k);
  }
 });
 it('ADA-004 concurrent fixture insertion single winner, mutated aggregate not silently replaced',async()=>{
  const r=await Promise.allSettled([seed(),seed()]);expect(r.some(x=>x.status==='fulfilled')).toBe(true);
  expect(await rows('SELECT id FROM ad_analytics_dimensions')).toHaveLength(5);expect(await rows('SELECT id FROM ad_analytics_fixture_monthly')).toHaveLength(5);
  await env.DB.prepare('UPDATE ad_analytics_fixture_monthly SET analytics_first_revenue_minor=analytics_first_revenue_minor+1').run();
  await expect(seed()).rejects.toMatchObject({code:'conflict'});
 });
});
