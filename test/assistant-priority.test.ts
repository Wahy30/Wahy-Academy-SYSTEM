import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { proposePriority,getPriority,regeneratePriority,reviewPriority } from '../src/modules/assistant/priority-service';
import { PRIORITY_SETTINGS,priorityConfig } from '../src/modules/assistant/priority-settings';
import { DEFAULT_PRIORITY_POLICY } from '../src/modules/assistant/priority-policy';
import { ctx,input,local,resetPriority,rows,setting } from './support/priority-harness';
const enable=()=>setting(PRIORITY_SETTINGS.enabled,true);
const propose=(key='demo_warm',c=ctx())=>proposePriority(local(),c,input(key));
const read=(key='demo_warm',c=ctx())=>getPriority(local(),c,input(key));
const review=(r=1,v=1,decision='approved',key='demo_warm')=>({...input(key),expected_revision:r,expected_version:v,decision});
const regen=(r=1,v=1,key='demo_warm')=>({...input(key),expected_revision:r,expected_version:v});
const history=()=>rows('SELECT * FROM assistant_priority_history ORDER BY priority_fixture_key,priority_revision');
const audit=()=>rows("SELECT * FROM audit_log WHERE entity='assistant_priority_history'");
describe('priority local workflow',()=>{
 beforeEach(resetPriority,60000);
 it('PRI-005 default disabled, strict local human owner/admin, fixed fictional cases only',async()=>{
  expect(priorityConfig({enabled:null,initial:null,warm:null,hot:null,weights:null,limit:null,validity:null,retention:null,reviewers:null})).toMatchObject({enabled:false,policy:DEFAULT_PRIORITY_POLICY,limit:50,validity:7,retention:90,reviewers:['owner','admin']});
  await expect(propose()).rejects.toMatchObject({code:'forbidden'});await enable();
  for(const role of ['sales','marketing','teacher','coordinator'] as const)await expect(propose('demo_warm',ctx(role))).rejects.toMatchObject({code:'forbidden'});
  for(const APP_ENV of ['staging','production'] as const)await expect(proposePriority({APP_ENV,DB:env.DB},ctx(),input())).rejects.toMatchObject({code:'forbidden'});
  const c=ctx();await expect(proposePriority(local(),{...c,auth:{principal:{kind:'service',tokenId:'fake_token',scopes:['reports.read']},permission:'reports.read',scope:'all'}},input())).rejects.toMatchObject({code:'forbidden'});
  await expect(propose('demo_warm',ctx('owner','u_sales'))).rejects.toMatchObject({code:'forbidden'});
  for(const v of [{...input(),signals:['quick_response']},{...input(),family_id:'fake'},{...input(),text:'fake'},input('actual_family'),input('__proto__')])await expect(proposePriority(local(),ctx(),v)).rejects.toMatchObject({code:'validation'});
  expect(await history()).toHaveLength(0);expect(await audit()).toHaveLength(0);
 });
 it('PRI-006 exact replay, reason keys, no family writes or other effects',async()=>{
  await enable();
  const names=['families','children','subscriptions','tasks','events','jobs','payments'];
  const before=await Promise.all(names.map(t=>rows('SELECT * FROM '+t)));
  const r=await propose();expect(r).toMatchObject({fixture_key:'demo_warm',engine:'priority_offline_v1',revision:1,version:1,status:'pending',outcome:'suggested',reason:'scored',score:55,priority:'warm',signals:['price_inquiry','quick_response'],valid_until:'2026-12-04T12:00:00.000Z',retain_until:'2027-02-25T12:00:00.000Z'});
  expect(await propose()).toEqual(r);expect(await read('demo_warm',ctx('admin'))).toEqual(r);
  await expect(propose('demo_warm',ctx('admin'))).rejects.toMatchObject({code:'conflict'});
  expect(await reviewPriority(local(),ctx('admin'),review())).toMatchObject({status:'approved',revision:2,version:1,priority:'warm'});
  expect(await propose()).toMatchObject({status:'approved',revision:2});
  expect(await history()).toHaveLength(2);expect(await audit()).toHaveLength(2);
  expect(JSON.stringify(await audit())).not.toMatch(/priority_score|priority_policy_json|quick_response|price_inquiry/);
  expect(await Promise.all(names.map(t=>rows('SELECT * FROM '+t)))).toEqual(before);
 });
 it('PRI-007 contact blocks never suggest, contradictory and missing signals require manual acknowledgement only',async()=>{
  await enable();await setting(PRIORITY_SETTINGS.initial,100);
  for(const key of ['demo_optout','demo_refused']){
   const r=await propose(key);expect(r).toMatchObject({outcome:'blocked',reason:'contact_blocked',status:'blocked',priority:null,score:null,signals:[]});
   for(const d of ['approved','rejected','reviewed'])await expect(reviewPriority(local(),ctx(),review(1,1,d,key))).rejects.toMatchObject({code:'conflict'});
   await expect(regeneratePriority(local(),ctx(),regen(1,1,key))).rejects.toMatchObject({code:'conflict'});
  }
  for(const key of ['demo_conflict','demo_empty']){
   expect(await propose(key)).toMatchObject({outcome:'manual_review',status:'pending',score:null,priority:null});
   await expect(reviewPriority(local(),ctx(),review(1,1,'approved',key))).rejects.toMatchObject({code:'conflict'});
   expect(await reviewPriority(local(),ctx('admin'),review(1,1,'reviewed',key))).toMatchObject({status:'reviewed',score:null,priority:null});
  }
  expect(await history()).toHaveLength(6);expect(await audit()).toHaveLength(6);
 });
 it('PRI-008 version review, policy change invalidates access and old approval, regen requires new decision',async()=>{
  await enable();await propose();
  await expect(reviewPriority(local(),ctx(),review(1,1,'reviewed'))).rejects.toMatchObject({code:'conflict'});
  expect(await reviewPriority(local(),ctx(),review())).toMatchObject({status:'approved',revision:2,version:1});
  await expect(reviewPriority(local(),ctx(),review())).rejects.toMatchObject({code:'conflict'});
  await expect(regeneratePriority(local(),ctx(),regen(2,1))).rejects.toMatchObject({code:'conflict'});
  await setting(PRIORITY_SETTINGS.weights,{...DEFAULT_PRIORITY_POLICY.weights,price_inquiry:40});
  await expect(read()).rejects.toMatchObject({code:'conflict'});await expect(propose()).rejects.toMatchObject({code:'conflict'});
  await expect(reviewPriority(local(),ctx(),review(2,1))).rejects.toMatchObject({code:'conflict'});
  expect(await regeneratePriority(local(),ctx(),regen(2,1))).toMatchObject({revision:3,version:2,status:'pending',score:80,priority:'hot'});
  await expect(reviewPriority(local(),ctx(),review(3,1))).rejects.toMatchObject({code:'conflict'});
  expect(await reviewPriority(local(),ctx('admin'),review(3,2,'rejected'))).toMatchObject({status:'rejected',revision:4,version:2});
  expect(await history()).toHaveLength(4);expect(await audit()).toHaveLength(4);
  const versions=await rows<{priority_score:number;priority_status:string}>('SELECT priority_score,priority_status FROM assistant_priority_history ORDER BY priority_revision');
  expect(versions).toEqual([{priority_score:55,priority_status:'pending'},{priority_score:55,priority_status:'approved'},{priority_score:80,priority_status:'pending'},{priority_score:80,priority_status:'rejected'}]);
 });
 it('PRI-009 validity refresh, fixed retention, reviewer subset, disabled and invalid settings',async()=>{
  await enable();await setting(PRIORITY_SETTINGS.validity,1);await setting(PRIORITY_SETTINGS.retention,2);await propose();
  await setting(PRIORITY_SETTINGS.reviewers,['owner']);await expect(reviewPriority(local(),ctx('admin'),review())).rejects.toMatchObject({code:'forbidden'});
  const t='2026-11-28T12:00:00.000Z',at=()=>ctx('owner','u_owner',t);
  await expect(read('demo_warm',at())).rejects.toMatchObject({code:'not_found'});
  await expect(reviewPriority(local(),at(),review())).rejects.toMatchObject({code:'not_found'});
  await setting(PRIORITY_SETTINGS.retention,90);
  expect(await regeneratePriority(local(),at(),regen())).toMatchObject({revision:2,version:2,status:'pending',valid_until:'2026-11-29T12:00:00.000Z',retain_until:'2026-11-29T12:00:00.000Z'});
  await expect(regeneratePriority(local(),ctx('owner','u_owner','2026-11-29T12:00:00.000Z'),regen(2,2))).rejects.toMatchObject({code:'not_found'});
  for(const [k,bad,good] of [[PRIORITY_SETTINGS.initial,101,30],[PRIORITY_SETTINGS.warm,70,35],[PRIORITY_SETTINGS.hot,35,70],[PRIORITY_SETTINGS.weights,{...DEFAULT_PRIORITY_POLICY.weights,quick_response:1.5},DEFAULT_PRIORITY_POLICY.weights],[PRIORITY_SETTINGS.limit,201,50],[PRIORITY_SETTINGS.validity,31,1],[PRIORITY_SETTINGS.retention,0,90],[PRIORITY_SETTINGS.reviewers,['sales'],['owner','admin']],[PRIORITY_SETTINGS.enabled,'true',true]] as const){
   await setting(k,bad);await expect(propose('demo_cold')).rejects.toMatchObject({code:'conflict'});await setting(k,good);
  }
  await setting(PRIORITY_SETTINGS.enabled,false);await expect(read()).rejects.toMatchObject({code:'forbidden'});
  expect(await history()).toHaveLength(2);expect(await audit()).toHaveLength(2);
 });
 it('PRI-010 global Cairo daily quota includes blocked evaluations and regeneration, not replay or review',async()=>{
  await enable();await setting(PRIORITY_SETTINGS.limit,2);await propose();await propose('demo_optout');
  await expect(propose('demo_cold')).rejects.toMatchObject({code:'rate_limited'});
  expect(await propose()).toMatchObject({revision:1});expect(await reviewPriority(local(),ctx(),review())).toMatchObject({status:'approved'});
  await expect(propose('demo_cold',ctx('owner','u_owner','2026-11-27T21:59:59.999Z'))).rejects.toMatchObject({code:'rate_limited'});
  expect(await propose('demo_cold',ctx('owner','u_owner','2026-11-27T22:00:00.000Z'))).toMatchObject({status:'pending'});
  await setting(PRIORITY_SETTINGS.hot,80);await expect(regeneratePriority(local(),ctx(),regen(2,1))).rejects.toMatchObject({code:'rate_limited'});
  expect(await history()).toHaveLength(4);expect(await audit()).toHaveLength(4);
 });
 it('PRI-011 concurrent quota, exact retry and stale-review/regeneration races are atomic',async()=>{
  await enable();await setting(PRIORITY_SETTINGS.limit,1);
  const a=await Promise.allSettled([propose(),propose('demo_cold')]);expect(a.filter(x=>x.status==='fulfilled')).toHaveLength(1);
  expect(await history()).toHaveLength(1);expect(await audit()).toHaveLength(1);
  await setting(PRIORITY_SETTINGS.limit,10);
  const b=await Promise.allSettled([propose('demo_hot'),propose('demo_hot')]);expect(b.some(x=>x.status==='fulfilled')).toBe(true);
  expect((await read('demo_hot')).revision).toBe(1);
  const c=ctx('admin'),commit=c.tx.commit.bind(c.tx);
  c.tx.commit=async()=>{await setting(PRIORITY_SETTINGS.hot,80);await regeneratePriority(local(),ctx(),regen(1,1,'demo_hot'));return commit();};
  await expect(reviewPriority(local(),c,review(1,1,'approved','demo_hot'))).rejects.toMatchObject({code:'conflict'});
  expect(await read('demo_hot')).toMatchObject({status:'pending',revision:2,version:2});
  expect(await history()).toHaveLength(3);expect(await audit()).toHaveLength(3);
  const decisions=await Promise.allSettled([reviewPriority(local(),ctx(),review(2,2,'approved','demo_hot')),reviewPriority(local(),ctx('admin'),review(2,2,'rejected','demo_hot'))]);
  expect(decisions.filter(x=>x.status==='fulfilled')).toHaveLength(1);expect((await read('demo_hot')).revision).toBe(3);
  expect(await history()).toHaveLength(4);expect(await audit()).toHaveLength(4);
 });
 it('PRI-012 live actor/config changes before commit and invalid raw review roll back',async()=>{
  await enable();const c=ctx(),commit=c.tx.commit.bind(c.tx);c.tx.commit=async()=>{await setting(PRIORITY_SETTINGS.enabled,false);return commit();};
  await expect(propose('demo_warm',c)).rejects.toMatchObject({code:'conflict'});expect(await history()).toHaveLength(0);expect(await audit()).toHaveLength(0);
  await enable();const d=ctx(),commit2=d.tx.commit.bind(d.tx);d.tx.commit=async()=>{await env.DB.prepare("UPDATE users SET active=0 WHERE id='u_owner'").run();return commit2();};
  await expect(propose('demo_warm',d)).rejects.toMatchObject({code:'conflict'});expect(await history()).toHaveLength(0);
  await env.DB.prepare("UPDATE users SET active=1 WHERE id='u_owner'").run();await propose('demo_conflict');
  await expect(env.DB.prepare("INSERT INTO assistant_priority_history SELECT 'fake_decision',priority_fixture_key,2,1,priority_engine_key,priority_policy_json,priority_outcome,priority_reason_key,priority_score,priority_value,'approved','approved',priority_creator_id,priority_actor_id,priority_actor_role,priority_day,priority_valid_until,priority_retain_until,created_at,created_by,updated_at,deleted_at FROM assistant_priority_history WHERE priority_fixture_key='demo_conflict'").run()).rejects.toThrow();
  await env.DB.prepare("UPDATE users SET active=0 WHERE id='u_owner'").run();await expect(read('demo_conflict')).rejects.toMatchObject({code:'forbidden'});
  expect(await history()).toHaveLength(1);expect(await audit()).toHaveLength(1);
 });
});
