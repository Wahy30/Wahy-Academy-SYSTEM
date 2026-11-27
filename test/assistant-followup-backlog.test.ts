import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { BACKLOG_BUCKETS,BACKLOG_FLOOR,BACKLOG_SETTINGS,BACKLOG_STAGES,DAY_MS,backlogConfig,protectBacklog,type BacklogRow } from '../src/modules/assistant/followup-backlog-policy';
import { BACKLOG_AS_OF,backlogFixture } from '../src/modules/assistant/followup-backlog-fixtures';
import { projectBacklog } from '../src/modules/assistant/followup-backlog-queries';
import { getFollowupBacklog } from '../src/modules/assistant/followup-backlog-service';
import { resetWeekly,ctx,local,rows,setting } from './support/weekly-summary-harness';
const enable=()=>setting(BACKLOG_SETTINGS.enabled,true);
const get=(key='demo_full',c=ctx())=>getFollowupBacklog(local(),c,{fixture_key:key});
const at=(age:number)=>new Date(Date.parse(BACKLOG_AS_OF)-age).toISOString();
describe('assistant followup backlog — closed fictional projection',()=>{
 beforeEach(resetWeekly,60000);
 it('FB-001 strict overdue instant, actual chain tip rather than cache, closed/merged/erased/opt-out, exact replay',async()=>{
  const result=await projectBacklog(env.DB,backlogFixture('demo_boundary')),ids=result.map(r=>r.id).sort();
  expect(ids).toEqual(['demo_before','demo_history','demo_inactive_due','demo_long','demo_long_plus','demo_short','demo_short_plus']);
  expect(result.find(r=>r.id==='demo_history')?.stage_key).toBe('offer_sent');
  expect(result.find(r=>r.id==='demo_before')?.stage_key).toBe('new_conversation');
  expect(result.find(r=>r.id==='demo_before')?.next_step_at).toBe(at(1));
  expect(new Set(ids).size).toBe(ids.length);
 });
 it('FB-002 exact age boundaries and no duplicate families; complete safe matrix',()=>{
  const r:BacklogRow[]=BACKLOG_STAGES.flatMap((stage_key,i)=>[3*DAY_MS,3*DAY_MS+1,7*DAY_MS,7*DAY_MS+1,1].flatMap((age,j)=>Array.from({length:20},(_,n)=>({id:'demo_'+i+'_'+j+'_'+n,stage_key,next_step_at:at(age)}))));
  const x=protectBacklog([...r,r[0]!],BACKLOG_AS_OF,3,7);
  expect(x.suppressed).toBe(false);expect(x.total).toBe(r.length);
  expect(x.cells.filter(c=>c.stage_key===BACKLOG_STAGES[0]).map(c=>c.count)).toEqual([40,40,20]);
  expect(x.bucket_totals.map(c=>c.count)).toEqual([40,40,20].map(n=>n*BACKLOG_STAGES.length));
  expect(()=>protectBacklog([...r,{...r[0]!,next_step_at:at(2)}],BACKLOG_AS_OF,3,7)).toThrow();
  expect(()=>protectBacklog([{...r[0]!,next_step_at:at(0)}],BACKLOG_AS_OF,3,7)).toThrow();
 });
 it('FB-003 below floor including zero suppresses every cell, marginal and total; no inference by subtraction',async()=>{
  await enable();expect(BACKLOG_FLOOR).toBe(20);
  const safe=await get();expect(safe.suppressed).toBe(false);expect(safe.total).toBe(20*BACKLOG_STAGES.length*BACKLOG_BUCKETS.length);expect(safe.cells.every(c=>c.count===20)).toBe(true);
  const sparse=await get('demo_sparse'),boundary=await get('demo_boundary');
  for(const r of [sparse,boundary,protectBacklog([],BACKLOG_AS_OF,3,7)]){expect(r.suppressed).toBe(true);expect(r.total).toBeNull();expect([...r.cells,...r.stage_totals,...r.bucket_totals].every(c=>c.count===null)).toBe(true);}
  expect(Object.keys(sparse).sort()).toEqual(Object.keys(safe).sort());
 });
 it('FB-004 configurable bounds and strict malformed values fail closed',async()=>{
  expect(backlogConfig({enabled:null,shortDays:null,longDays:null})).toEqual({enabled:false,shortDays:3,longDays:7});
  await expect(get()).rejects.toMatchObject({code:'forbidden'});await enable();
  await setting(BACKLOG_SETTINGS.shortDays,2);await setting(BACKLOG_SETTINGS.longDays,6);expect(await get()).toMatchObject({short_days:2,long_days:6,total:20*BACKLOG_STAGES.length*3});
  await setting(BACKLOG_SETTINGS.shortDays,6);await expect(get()).rejects.toMatchObject({code:'conflict'});
  for(const v of [0,91,1.5,'3']){await setting(BACKLOG_SETTINGS.shortDays,v);await expect(get()).rejects.toMatchObject({code:'conflict'});}
  await setting(BACKLOG_SETTINGS.shortDays,3);await setting(BACKLOG_SETTINGS.enabled,'true');await expect(get()).rejects.toMatchObject({code:'conflict'});
 });
 it('FB-005 exact key only, live local owner/admin, no role/service-token bypass',async()=>{
  await enable();expect(await get('demo_full',ctx('admin'))).toEqual(await get());
  for(const role of ['sales','marketing','teacher','coordinator'] as const)await expect(get('demo_full',ctx(role))).rejects.toMatchObject({code:'forbidden'});
  await expect(get('demo_full',ctx('owner','u_sales'))).rejects.toMatchObject({code:'forbidden'});
  for(const APP_ENV of ['staging','production'] as const)await expect(getFollowupBacklog({APP_ENV,DB:env.DB},ctx(),{fixture_key:'demo_full'})).rejects.toMatchObject({code:'forbidden'});
  const c=ctx();await expect(getFollowupBacklog(local(),{...c,auth:{principal:{kind:'service',tokenId:'fake_token',scopes:['reports.read']},permission:'reports.read',scope:'all'}},{fixture_key:'demo_full'})).rejects.toMatchObject({code:'forbidden'});
  for(const v of [{fixture_key:'actual'},{fixture_key:'__proto__'},{fixture_key:'demo_full',as_of:BACKLOG_AS_OF},{fixture_key:'demo_full',family_ids:[]}])await expect(getFollowupBacklog(local(),ctx(),v)).rejects.toMatchObject({code:'validation'});
  await expect(get('demo_full',ctx('owner','u_owner',at(1)))).rejects.toMatchObject({code:'conflict'});
 });
 it('FB-006 conflicting duplicates and ambiguous current tip fail closed',async()=>{
  const f=backlogFixture('demo_boundary'),first=f.families[0]!;
  await expect(projectBacklog(env.DB,{...f,families:[...f.families,{...first,next_step_at:at(2)}]})).rejects.toMatchObject({code:'conflict'});
  const tip=f.history.find(x=>x.id==='demo_history_tip')!;
  await expect(projectBacklog(env.DB,{...f,history:[...f.history,{...tip,id:'demo_history_other',to_stage_key:'qualified'}]})).rejects.toMatchObject({code:'conflict'});
 });
 it('FB-007 real-table-shaped fictional poison row is ignored, no DB writes/tasks/sends/AI and replay stable',async()=>{
  await enable();const first=await get();
  await env.DB.prepare("INSERT INTO families(id,source_key,next_step,next_step_at,assignee_id,created_at,updated_at) VALUES('demo_g_0_0_0','other','Fake step',?1,'u_admin',?2,?2)").bind(at(8*DAY_MS),BACKLOG_AS_OF).run();
  const tables=['families','stage_history','tasks','events','notification_queue','audit_log','settings','message_log','payments','family_satisfaction_followups'];
  const before=await Promise.all(tables.map(t=>rows('SELECT * FROM '+t)));
  expect(await get()).toEqual(first);expect(await get()).toEqual(first);expect(JSON.stringify(first)).not.toMatch(/demo_|family_id|next_step_at|assignee_id/);
  expect(await Promise.all(tables.map(t=>rows('SELECT * FROM '+t)))).toEqual(before);
 });
});
