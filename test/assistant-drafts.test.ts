import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { proposeDraft,getDraft,editDraft,reviewDraft } from '../src/modules/assistant/draft-service';
import { DRAFT_SETTINGS,draftConfig } from '../src/modules/assistant/draft-settings';
import { ctx,id,input,local,resetDrafts,rows,setting } from './support/assistant-drafts-harness';
const propose=(n=1)=>proposeDraft(local(),ctx(),input(n));
const read=(n=1,c=ctx())=>getDraft(local(),c,{draft_id:id(n)});
const review=(revision=1,version=1,decision='approved')=>({draft_id:id(1),expected_revision:revision,expected_version:version,decision});
const edit=(revision=2,version=1)=>({...input(),expected_revision:revision,expected_version:version,style:'short'});
const history=()=>rows('SELECT * FROM assistant_draft_history ORDER BY assistant_revision');
const audit=()=>rows("SELECT * FROM audit_log WHERE entity='assistant_draft_history'");
describe('offline assistant draft workflow',()=>{
 beforeEach(resetDrafts,60000);
 it('ASD-004 proposal and exact replay, scoped reads, no side effects outside journal/audit',async()=>{
  const before=await Promise.all(['families','children','tasks','events','jobs'].map(t=>rows('SELECT * FROM '+t)));
  const r=await propose();expect(r).toMatchObject({draft_id:id(1),revision:1,version:1,status:'pending',expires_at:'2027-02-25T12:00:00.000Z'});
  expect(await propose()).toEqual(r);expect(await read()).toEqual(r);expect(await read(1,ctx('admin'))).toEqual(r);
  await expect(read(1,ctx('sales','u_sales2'))).rejects.toMatchObject({code:'not_found'});
  await expect(proposeDraft(local(),ctx(),{...input(),language:'ar'})).rejects.toMatchObject({code:'conflict'});
  expect(await history()).toHaveLength(1);expect(await audit()).toHaveLength(1);
  expect(JSON.stringify(await history())).not.toContain(r.text);expect(JSON.stringify(await audit())).not.toContain(r.text);
  expect(await Promise.all(['families','children','tasks','events','jobs'].map(t=>rows('SELECT * FROM '+t)))).toEqual(before);
 });
 it('ASD-005 owner/admin explicit decision per version; edit invalidates approval and stale replay',async()=>{
  await propose();
  await expect(reviewDraft(local(),ctx(),review())).rejects.toMatchObject({code:'forbidden'});
  const approved=await reviewDraft(local(),ctx('admin'),review());expect(approved).toMatchObject({status:'approved',revision:2,version:1});
  await expect(reviewDraft(local(),ctx('owner'),review())).rejects.toMatchObject({code:'conflict'});
  await expect(editDraft(local(),ctx('sales','u_sales2'),edit())).rejects.toMatchObject({code:'not_found'});
  const changed=await editDraft(local(),ctx(),edit());expect(changed).toMatchObject({status:'pending',revision:3,version:2,style:'short'});
  await expect(reviewDraft(local(),ctx('owner'),review(3,1))).rejects.toMatchObject({code:'conflict'});
  expect(await reviewDraft(local(),ctx('owner'),review(3,2,'rejected'))).toMatchObject({status:'rejected',revision:4,version:2});
  await expect(reviewDraft(local(),ctx('admin'),review(4,2))).rejects.toMatchObject({code:'conflict'});
  expect(await history()).toHaveLength(4);expect(await audit()).toHaveLength(4);
  expect(await propose()).toMatchObject({revision:4,status:'rejected'});
 });
 it('ASD-006 global quota includes edits, exact replay remains free, review remains possible, Cairo day rollover',async()=>{
  await setting(DRAFT_SETTINGS.limit,2);
  await propose();await editDraft(local(),ctx(),edit(1,1));
  await expect(propose(2)).rejects.toMatchObject({code:'rate_limited'});
  expect(await propose()).toMatchObject({revision:2,version:2});
  expect(await reviewDraft(local(),ctx('admin'),review(2,2))).toMatchObject({status:'approved'});
  await expect(proposeDraft(local(),ctx('coordinator','u_coordinator','2026-11-27T21:59:59.999Z'),input(2))).rejects.toMatchObject({code:'rate_limited'});
  expect(await proposeDraft(local(),ctx('coordinator','u_coordinator','2026-11-27T22:00:00.000Z'),input(2))).toMatchObject({status:'pending'});
  expect(await audit()).toHaveLength(4);
 });
 it('ASD-007 quota race, same-request race and review/edit race leave one winner and no ghost audit',async()=>{
  await setting(DRAFT_SETTINGS.limit,1);
  const a=await Promise.allSettled([propose(1),propose(2)]);expect(a.filter(x=>x.status==='fulfilled')).toHaveLength(1);
  expect(await history()).toHaveLength(1);expect(await audit()).toHaveLength(1);
  await setting(DRAFT_SETTINGS.limit,10);
  const b=await Promise.allSettled([propose(3),propose(3)]);expect(b.some(x=>x.status==='fulfilled')).toBe(true);
  const third=await read(3);expect(third.revision).toBe(1);
  const c=await Promise.allSettled([reviewDraft(local(),ctx('admin'),{...review(),draft_id:id(3)}),editDraft(local(),ctx(),{...edit(1,1),draft_id:id(3)})]);
  expect(c.filter(x=>x.status==='fulfilled')).toHaveLength(1);expect((await read(3)).revision).toBe(2);
  expect(await history()).toHaveLength(3);expect(await audit()).toHaveLength(3);
 });
 it('ASD-008 settings defaults/bounds, configurable reviewer and language subsets, expiry snapshot',async()=>{
  expect(draftConfig({raw_limit:null,raw_retention:null,raw_reviewers:null,raw_languages:null})).toMatchObject({limit:50,retention:90,reviewers:['owner','admin'],languages:['ar','en']});
  await setting(DRAFT_SETTINGS.retention,1);await propose();
  await setting(DRAFT_SETTINGS.retention,90);
  expect(await read(1,ctx('sales','u_sales','2026-11-28T11:59:59.999Z'))).toMatchObject({expires_at:'2026-11-28T12:00:00.000Z'});
  await expect(read(1,ctx('sales','u_sales','2026-11-28T12:00:00.000Z'))).rejects.toMatchObject({code:'not_found'});
  await expect(reviewDraft(local(),ctx('owner','u_owner','2026-11-28T12:00:00.000Z'),review())).rejects.toMatchObject({code:'not_found'});
  await setting(DRAFT_SETTINGS.reviewers,['owner']);await expect(reviewDraft(local(),ctx('admin'),review())).rejects.toMatchObject({code:'forbidden'});
  await setting(DRAFT_SETTINGS.languages,['ar']);await expect(propose(2)).rejects.toMatchObject({code:'forbidden'});
  await expect(reviewDraft(local(),ctx('owner'),review())).rejects.toMatchObject({code:'forbidden'});
  expect(await reviewDraft(local(),ctx('owner'),review(1,1,'rejected'))).toMatchObject({status:'rejected'});
  expect(await proposeDraft(local(),ctx(),{...input(2),language:'ar'})).toMatchObject({language:'ar'});
  for(const [k,v] of [[DRAFT_SETTINGS.limit,201],[DRAFT_SETTINGS.retention,366],[DRAFT_SETTINGS.reviewers,['sales']],[DRAFT_SETTINGS.languages,['fr']]] as const){
   await setting(k,v);await expect(read(2)).rejects.toMatchObject({code:'conflict'});
   await setting(k,k===DRAFT_SETTINGS.limit?50:k===DRAFT_SETTINGS.retention?90:k===DRAFT_SETTINGS.reviewers?['owner','admin']:['ar','en']);
  }
  expect(await history()).toHaveLength(3);
 });
 it('ASD-009 environment, service token, revoked/forged actor, unknown input and no-op blocked',async()=>{
  for(const APP_ENV of ['staging','production'] as const)await expect(proposeDraft({APP_ENV,DB:env.DB},ctx(),input())).rejects.toMatchObject({code:'forbidden'});
  for(const role of ['teacher','marketing'] as const)await expect(proposeDraft(local(),ctx(role),input())).rejects.toMatchObject({code:'forbidden'});
  const token=ctx('owner');await expect(proposeDraft(local(),{...token,auth:{principal:{kind:'service',tokenId:'fake_token',scopes:['account.self']},permission:'account.self',scope:'all'}},input())).rejects.toMatchObject({code:'forbidden'});
  await expect(proposeDraft(local(),ctx('admin','u_sales'),input())).rejects.toMatchObject({code:'forbidden'});
  for(const v of [{...input(),text:'fake'},{...input(),child_id:'fake'},{...input(),draft_id:'fake'},{...input(),signal:'free_text'}])await expect(proposeDraft(local(),ctx(),v)).rejects.toMatchObject({code:'validation'});
  await propose();await expect(editDraft(local(),ctx(),{...input(),expected_revision:1,expected_version:1})).rejects.toMatchObject({code:'conflict'});
  await env.DB.prepare("UPDATE users SET active=0 WHERE id='u_sales'").run();await expect(read()).rejects.toMatchObject({code:'forbidden'});
  expect(await history()).toHaveLength(1);
 });
 it('ASD-010 actor/config change before commit aborts atomically; raw unauthorized approval blocked',async()=>{
  const c=ctx(),commit=c.tx.commit.bind(c.tx);c.tx.commit=async()=>{await setting(DRAFT_SETTINGS.limit,1);return commit();};
  await expect(proposeDraft(local(),c,input())).rejects.toMatchObject({code:'conflict'});expect(await history()).toHaveLength(0);expect(await audit()).toHaveLength(0);
  await setting(DRAFT_SETTINGS.limit,50);
  const d=ctx(),commit2=d.tx.commit.bind(d.tx);d.tx.commit=async()=>{await env.DB.prepare("UPDATE users SET active=0 WHERE id='u_sales'").run();return commit2();};
  await expect(proposeDraft(local(),d,input())).rejects.toMatchObject({code:'conflict'});expect(await history()).toHaveLength(0);
  await env.DB.prepare("UPDATE users SET active=1 WHERE id='u_sales'").run();await propose();
  await expect(env.DB.prepare("INSERT INTO assistant_draft_history SELECT 'fake_decision',assistant_draft_id,2,1,'approved','approved',assistant_engine_key,assistant_signal_key,assistant_language_key,assistant_style_key,assistant_creator_id,assistant_actor_id,assistant_actor_role,assistant_day,assistant_expires_at,created_at,created_by,updated_at,deleted_at FROM assistant_draft_history WHERE assistant_revision=1").run()).rejects.toThrow(/assistant transition/);
  expect(await history()).toHaveLength(1);expect(await audit()).toHaveLength(1);
 });
});
