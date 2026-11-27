import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { proposeWeeklySummary,getWeeklySummary,regenerateWeeklySummary,reviewWeeklySummary } from '../src/modules/assistant/weekly-summary-service';
import { WEEKLY_SETTINGS,weeklyConfig } from '../src/modules/assistant/weekly-summary-settings';
import { COUNT_KEYS } from '../src/modules/assistant/weekly-summary-policy';
import { ctx,input,local,resetWeekly,rows,setting,WEEK,NEXT,THIRD } from './support/weekly-summary-harness';
const enable=()=>setting(WEEKLY_SETTINGS.enabled,true);
const propose=(w=WEEK,c=ctx(),language='en')=>proposeWeeklySummary(local(),c,input(w,language));
const read=(w=WEEK,c=ctx())=>getWeeklySummary(local(),c,{week_start:w});
const review=(r=1,v=1,decision='approved',w=WEEK)=>({week_start:w,expected_revision:r,expected_version:v,decision});
const regen=(r=1,v=1,w=WEEK,language='ar')=>({...input(w,language),expected_revision:r,expected_version:v});
const history=()=>rows('SELECT * FROM assistant_weekly_summary_history ORDER BY weekly_start,weekly_revision');
const ledger=()=>rows('SELECT * FROM assistant_weekly_release_ledger ORDER BY weekly_start');
const fixtures=()=>rows('SELECT * FROM assistant_weekly_fixtures ORDER BY weekly_start');
const audit=()=>rows("SELECT * FROM audit_log WHERE entity IN ('assistant_weekly_fixtures','assistant_weekly_release_ledger','assistant_weekly_summary_history')");
describe('weekly summary local service',()=>{
 beforeEach(resetWeekly,60000);
 it('WS-005 default disabled, authorized local human only, strict input, no live gate override',async()=>{
  expect(weeklyConfig({enabled:null,floor:null,limit:null,retention:null,weekStart:null,reviewers:null,languages:null})).toMatchObject({enabled:false,floor:20,limit:10,retention:90,weekStart:'monday',reviewers:['owner','admin'],languages:['ar','en']});
  await expect(propose()).rejects.toMatchObject({code:'forbidden'});await enable();
  for(const role of ['sales','marketing','teacher','coordinator'] as const)await expect(propose(WEEK,ctx(role))).rejects.toMatchObject({code:'forbidden'});
  for(const APP_ENV of ['staging','production'] as const)await expect(proposeWeeklySummary({APP_ENV,DB:env.DB},ctx(),input())).rejects.toMatchObject({code:'forbidden'});
  const c=ctx();await expect(proposeWeeklySummary(local(),{...c,auth:{principal:{kind:'service',tokenId:'fake_token',scopes:['reports.read']},permission:'reports.read',scope:'all'}},input())).rejects.toMatchObject({code:'forbidden'});
  await expect(propose(WEEK,ctx('owner','u_sales'))).rejects.toMatchObject({code:'forbidden'});
  for(const v of [{...input(),notes:'fake'},{...input(),counts:{weekly_new:100}},{...input(),family_id:'fake'},{...input(),language:'fr'},input('2026-11-03')])await expect(proposeWeeklySummary(local(),ctx(),v)).rejects.toMatchObject({code:'validation'});
  await expect(propose(WEEK,ctx('owner','u_owner','2026-11-08T12:00:00.000Z'))).rejects.toMatchObject({code:'conflict'});
  expect(await history()).toHaveLength(0);expect(await ledger()).toHaveLength(0);expect(await audit()).toHaveLength(0);
 });
 it('WS-006 protected initial disclosure, exact replay, audit has no metric values, no other effects',async()=>{
  await enable();
  const names=['families','children','subscriptions','payments','tasks','events','jobs'];
  const before=await Promise.all(names.map(t=>rows('SELECT * FROM '+t)));
  const r=await propose();expect(r).toMatchObject({source:'weekly_demo_v1',week_start:WEEK,week_end_exclusive:NEXT,revision:1,version:1,status:'pending',counts:{weekly_new:120,weekly_qualified:100,weekly_booked:80,weekly_attended:60,weekly_subscribed:40,weekly_stopped:null}});
  expect(await propose()).toEqual(r);expect(await read(WEEK,ctx('admin'))).toEqual(r);
  expect(await ledger()).toHaveLength(1);expect(await fixtures()).toHaveLength(1);expect(await history()).toHaveLength(1);expect(await audit()).toHaveLength(3);
  const auditJson=JSON.stringify(await audit());for(const k of COUNT_KEYS)expect(auditJson).not.toContain(k);
  expect(auditJson).not.toContain(r.summary);
  expect(await Promise.all(names.map(t=>rows('SELECT * FROM '+t)))).toEqual(before);
 });
 it('WS-007 suppress complementary counts and freeze first disclosure even if floor is lowered',async()=>{
  await enable();await setting(WEEKLY_SETTINGS.floor,21);
  const r=await propose();expect(Object.values(r.counts)).toEqual([null,null,null,null,null,null]);expect(r.summary).not.toMatch(/\d/);
  await setting(WEEKLY_SETTINGS.floor,20);
  expect(await read()).toEqual(r);
  const a=await regenerateWeeklySummary(local(),ctx(),regen());expect(a.counts).toEqual(r.counts);
  expect(await ledger()).toHaveLength(1);expect(await history()).toHaveLength(2);
  const b=await propose(NEXT);expect(Object.values(b.counts)).toEqual([null,null,null,null,null,21]);expect(b.summary).not.toMatch(/\b19\b/);
  await setting(WEEKLY_SETTINGS.floor,22);
  await expect(read(NEXT)).rejects.toMatchObject({code:'conflict'});
  await expect(reviewWeeklySummary(local(),ctx(),review(1,1,'approved',NEXT))).rejects.toMatchObject({code:'conflict'});
  expect(await ledger()).toHaveLength(2);expect(await history()).toHaveLength(3);
 });
 it('WS-008 one current version, explicit review, no-op/stale rejected, language change resets status',async()=>{
  await enable();await propose();
  await expect(reviewWeeklySummary(local(),ctx('sales'),review())).rejects.toMatchObject({code:'forbidden'});
  expect(await reviewWeeklySummary(local(),ctx('admin'),review())).toMatchObject({status:'approved',revision:2,version:1});
  await expect(reviewWeeklySummary(local(),ctx(),review())).rejects.toMatchObject({code:'conflict'});
  await expect(regenerateWeeklySummary(local(),ctx(),regen(2,1,WEEK,'en'))).rejects.toMatchObject({code:'conflict'});
  const r=await regenerateWeeklySummary(local(),ctx(),regen(2,1));expect(r).toMatchObject({status:'pending',revision:3,version:2,language:'ar'});
  await expect(reviewWeeklySummary(local(),ctx(),review(3,1))).rejects.toMatchObject({code:'conflict'});
  expect(await reviewWeeklySummary(local(),ctx(),review(3,2,'rejected'))).toMatchObject({status:'rejected',revision:4,version:2});
  expect(await propose()).toMatchObject({status:'rejected',revision:4});
  expect(await ledger()).toHaveLength(1);expect(await history()).toHaveLength(4);expect(await audit()).toHaveLength(6);
 });
 it('WS-009 disjoint closed periods, calendar change does not bypass global ledger',async()=>{
  await enable();await expect(propose('2026-11-08')).rejects.toMatchObject({code:'validation'});
  await propose();await propose(NEXT);await setting(WEEKLY_SETTINGS.weekStart,'sunday');
  expect(await read()).toMatchObject({week_start:WEEK});
  await expect(propose('2026-11-08')).rejects.toMatchObject({code:'conflict'});
  await expect(propose('2026-11-15')).rejects.toMatchObject({code:'conflict'});
  expect(await ledger()).toHaveLength(2);expect(await fixtures()).toHaveLength(2);
 });
 it('WS-010 global quota counts generation, not review/replay; Cairo rollover',async()=>{
  await enable();await setting(WEEKLY_SETTINGS.limit,2);await propose();await regenerateWeeklySummary(local(),ctx(),regen());
  await expect(propose(NEXT)).rejects.toMatchObject({code:'rate_limited'});
  expect(await propose()).toMatchObject({revision:2,version:2});
  expect(await reviewWeeklySummary(local(),ctx('admin'),review(2,2))).toMatchObject({status:'approved'});
  await expect(propose(NEXT,ctx('owner','u_owner','2026-11-27T21:59:59.999Z'))).rejects.toMatchObject({code:'rate_limited'});
  expect(await propose(NEXT,ctx('owner','u_owner','2026-11-27T22:00:00.000Z'))).toMatchObject({status:'pending'});
  expect(await ledger()).toHaveLength(2);expect(await history()).toHaveLength(4);expect(await audit()).toHaveLength(8);
 });
 it('WS-011 concurrent quota, exact retry and review/regeneration atomicity',async()=>{
  await enable();await setting(WEEKLY_SETTINGS.limit,1);
  const a=await Promise.allSettled([propose(),propose(NEXT)]);expect(a.filter(x=>x.status==='fulfilled')).toHaveLength(1);
  expect(await ledger()).toHaveLength(1);expect(await history()).toHaveLength(1);expect(await audit()).toHaveLength(3);
  await setting(WEEKLY_SETTINGS.limit,10);
  const b=await Promise.allSettled([propose(THIRD),propose(THIRD)]);expect(b.some(x=>x.status==='fulfilled')).toBe(true);
  expect((await read(THIRD)).revision).toBe(1);
  const c=await Promise.allSettled([reviewWeeklySummary(local(),ctx('admin'),review(1,1,'approved',THIRD)),regenerateWeeklySummary(local(),ctx(),regen(1,1,THIRD))]);
  expect(c.filter(x=>x.status==='fulfilled')).toHaveLength(1);expect((await read(THIRD)).revision).toBe(2);
  expect(await ledger()).toHaveLength(2);expect(await fixtures()).toHaveLength(2);expect(await history()).toHaveLength(3);expect(await audit()).toHaveLength(7);
 });
 it('WS-012 settings bounds, review role subset, language subset, expiry and disable',async()=>{
  await enable();await setting(WEEKLY_SETTINGS.retention,1);await propose();
  await setting(WEEKLY_SETTINGS.retention,90);await setting(WEEKLY_SETTINGS.reviewers,['owner']);await setting(WEEKLY_SETTINGS.languages,['ar']);
  await expect(reviewWeeklySummary(local(),ctx('admin'),review())).rejects.toMatchObject({code:'forbidden'});
  await expect(reviewWeeklySummary(local(),ctx(),review())).rejects.toMatchObject({code:'forbidden'});
  expect(await reviewWeeklySummary(local(),ctx(),review(1,1,'rejected'))).toMatchObject({status:'rejected'});
  expect(await read(WEEK,ctx('owner','u_owner','2026-11-28T11:59:59.999Z'))).toMatchObject({expires_at:'2026-11-28T12:00:00.000Z'});
  await expect(read(WEEK,ctx('owner','u_owner','2026-11-28T12:00:00.000Z'))).rejects.toMatchObject({code:'not_found'});
  await expect(propose(NEXT)).rejects.toMatchObject({code:'forbidden'});await propose(NEXT,ctx(),'ar');
  for(const [k,bad,good] of [[WEEKLY_SETTINGS.floor,19,20],[WEEKLY_SETTINGS.limit,51,10],[WEEKLY_SETTINGS.retention,366,90],[WEEKLY_SETTINGS.weekStart,'tuesday','monday'],[WEEKLY_SETTINGS.reviewers,['sales'],['owner','admin']],[WEEKLY_SETTINGS.languages,['fr'],['ar','en']],[WEEKLY_SETTINGS.enabled,'true',true]] as const){
   await setting(k,bad);await expect(read(NEXT)).rejects.toMatchObject({code:'conflict'});await setting(k,good);
  }
  await setting(WEEKLY_SETTINGS.enabled,false);await expect(read(NEXT)).rejects.toMatchObject({code:'forbidden'});
  expect(await ledger()).toHaveLength(2);expect(await history()).toHaveLength(3);
 });
 it('WS-013 actor/config races roll back fixture, release, journal and audit',async()=>{
  await enable();const c=ctx(),commit=c.tx.commit.bind(c.tx);c.tx.commit=async()=>{await setting(WEEKLY_SETTINGS.enabled,false);return commit();};
  await expect(propose(WEEK,c)).rejects.toMatchObject({code:'conflict'});expect(await fixtures()).toHaveLength(0);expect(await ledger()).toHaveLength(0);expect(await history()).toHaveLength(0);expect(await audit()).toHaveLength(0);
  await enable();const d=ctx(),commit2=d.tx.commit.bind(d.tx);d.tx.commit=async()=>{await env.DB.prepare("UPDATE users SET active=0 WHERE id='u_owner'").run();return commit2();};
  await expect(propose(WEEK,d)).rejects.toMatchObject({code:'conflict'});expect(await ledger()).toHaveLength(0);expect(await audit()).toHaveLength(0);
  await env.DB.prepare("UPDATE users SET active=1 WHERE id='u_owner'").run();await propose();
  await env.DB.prepare("UPDATE users SET active=0 WHERE id='u_owner'").run();await expect(read()).rejects.toMatchObject({code:'forbidden'});
  expect(await fixtures()).toHaveLength(1);expect(await ledger()).toHaveLength(1);expect(await history()).toHaveLength(1);expect(await audit()).toHaveLength(3);
 });
});
