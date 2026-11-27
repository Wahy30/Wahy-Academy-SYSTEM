import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { BACKLOG_BUCKETS,BACKLOG_FLOOR,BACKLOG_SETTINGS,BACKLOG_STAGES,DAY_MS,backlogConfig,protectBacklog,type BacklogRow } from '../src/modules/assistant/followup-backlog-policy';
import { BACKLOG_AS_OF,backlogFixture } from '../src/modules/assistant/followup-backlog-fixtures';
import { projectBacklog } from '../src/modules/assistant/followup-backlog-queries';
import { getFollowupBacklog } from '../src/modules/assistant/followup-backlog-service';
import { resetWeekly,ctx,local,rows,setting } from './support/weekly-summary-harness';
import { req } from './support/families-harness';
import { authorize } from '../src/worker/rbac';
import { listLost } from '../src/modules/families/queries';
import { computeStage,computeStages } from '../src/modules/pipeline/queries';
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
  // This branch has notification_queue, but no message_log migration. Keep a fixed local snapshot; never silently skip missing expected tables.
  const tables=['families','stage_history','tasks','events','event_handlers_done','jobs','notification_queue','audit_log','settings','users','payments','family_satisfaction_followups'];
  const before=await Promise.all(tables.map(t=>rows('SELECT * FROM '+t)));
  expect(await get()).toEqual(first);expect(await get()).toEqual(first);expect(JSON.stringify(first)).not.toMatch(/demo_|family_id|next_step_at|assignee_id/);
  expect(await Promise.all(tables.map(t=>rows('SELECT * FROM '+t)))).toEqual(before);
 });
 it('FB-008 /families/lost preserves the pre-refactor query results, reason precedence, scopes, ordering and limit',async()=>{
  // Independent frozen oracle from 406716b families/queries.ts:200–214. Do not import the extracted predicates.
  const active="SELECT id FROM users WHERE active = 1 AND deleted_at IS NULL";
  const legacy=(role:'admin'|'sales',now:Date,limit=200)=>rows(`SELECT id,parent_name,source_key,stage_key,next_step,next_step_at,assignee_id,
   CASE WHEN assignee_id NOT IN (${active}) THEN 'assignee_inactive' ELSE 'next_step_overdue' END AS lost_reason
   FROM families WHERE deleted_at IS NULL AND anonymized_at IS NULL AND contact_opt_out = 0
   AND stage_key NOT IN ('lost', 'disqualified') AND (next_step_at < ? OR assignee_id NOT IN (${active}))
   AND ${role==='admin'?'1 = 1':'assignee_id = ?'} ORDER BY next_step_at LIMIT ?`,now.toISOString(),...(role==='sales'?['u_sales']:[]),limit);
  const now=new Date(),past=(days:number)=>new Date(now.getTime()-days*DAY_MS).toISOString(),future=(days:number)=>new Date(now.getTime()+days*DAY_MS).toISOString();
  const seed=async(id:string,due:string,assignee='u_sales',stage='qualified',opt=0,deleted:string|null=null,erased:string|null=null,merged:string|null=null)=>{
   await env.DB.prepare("INSERT INTO families(id,source_key,stage_key,next_step,next_step_at,assignee_id,contact_opt_out,deleted_at,anonymized_at,merged_into_id,created_at,updated_at) VALUES(?1,'other',?2,'Fake step',?3,?4,?5,?6,?7,?8,?9,?9)").bind(id,stage,due,assignee,opt,deleted,erased,merged,past(30)).run();
  };
  await seed('demo_other_overdue',past(6),'u_admin');await seed('demo_inactive_overdue',past(5),'u_sales2');
  await seed('demo_own_overdue',past(4));await seed('demo_paid_overdue',past(3),'u_sales','paid');await seed('demo_active_overdue',past(2),'u_sales','active');
  await seed('demo_inactive_future',future(2),'u_sales2');await seed('demo_future',future(1));
  await seed('demo_lost',past(7),'u_sales','lost');await seed('demo_disqualified',past(8),'u_sales','disqualified');
  await seed('demo_optout',past(9),'u_sales','qualified',1);await seed('demo_deleted',past(10),'u_sales','qualified',0,past(1));
  await seed('demo_erased',past(11),'u_sales','qualified',1,null,past(1));await seed('demo_merged',past(12),'u_sales','qualified',0,past(1),null,'demo_own_overdue');
  await env.DB.prepare("UPDATE users SET active=0 WHERE id='u_sales2'").run();
  const pairs=(rs:Record<string,unknown>[])=>rs.map(r=>[r.id,r.lost_reason]);
  const expected=[['demo_other_overdue','next_step_overdue'],['demo_inactive_overdue','assignee_inactive'],['demo_own_overdue','next_step_overdue'],['demo_paid_overdue','next_step_overdue'],['demo_active_overdue','next_step_overdue'],['demo_inactive_future','assignee_inactive']];
  for(const role of ['admin','sales'] as const){
   const auth=authorize({kind:'user',userId:'u_'+role,role},'families.read')!,before=await legacy(role,now);
   expect(pairs(before)).toEqual(role==='admin'?expected:expected.filter(x=>['demo_own_overdue','demo_paid_overdue','demo_active_overdue'].includes(x[0]!)));
   expect(await listLost(env.DB,auth,now)).toEqual(before);expect(await listLost(env.DB,auth,now,2)).toEqual(await legacy(role,now,2));
   const res=await req('GET','/families/lost',role);expect(res.status).toBe(200);expect(res.json).toEqual({families:before});
  }
  await seed('demo_exact',now.toISOString());await seed('demo_one_ms',new Date(now.getTime()-1).toISOString());
  const auth=authorize({kind:'user',userId:'u_admin',role:'admin'},'families.read')!,actual=await listLost(env.DB,auth,now);
  expect(actual).toEqual(await legacy('admin',now));expect(actual.some(r=>r.id==='demo_exact')).toBe(false);expect(actual.some(r=>r.id==='demo_one_ms')).toBe(true);
 });
 it('FB-009 /families/lost independently excludes erased, deleted and opted-out families',async()=>{
  const now=new Date(),stamp=now.toISOString(),due=new Date(now.getTime()-DAY_MS).toISOString();
  // Defense-in-depth fixture: an anonymized card with no contact opt-out flag. No personal data or guard changes.
  const cases=[['demo_live',null,null,0],['demo_erased_only',null,stamp,0],['demo_deleted_only',stamp,null,0],['demo_optout_only',null,null,1]] as const;
  await env.DB.batch(cases.map(([id,deleted,erased,opt])=>env.DB.prepare("INSERT INTO families(id,source_key,stage_key,next_step,next_step_at,assignee_id,created_at,updated_at,deleted_at,anonymized_at,contact_opt_out) VALUES(?1,'other','qualified',?2,?3,'u_sales',?3,?4,?5,?6,?7)").bind(id,erased?'[REDACTED]':'Fake step',due,stamp,deleted,erased,opt)));
  const flags=await rows("SELECT id,deleted_at,anonymized_at,contact_opt_out FROM families WHERE id LIKE 'demo_%' ORDER BY id");
  expect(flags).toEqual(cases.map(([id,deleted_at,anonymized_at,contact_opt_out])=>({id,deleted_at,anonymized_at,contact_opt_out})).sort((a,b)=>a.id.localeCompare(b.id)));
  for(const role of ['admin','sales'] as const){
   const auth=authorize({kind:'user',userId:'u_'+role,role},'families.read')!;
   expect((await listLost(env.DB,auth,now)).map(r=>r.id)).toEqual(['demo_live']);
   const response=await req('GET','/families/lost',role);expect(response.status).toBe(200);
   expect((response.json.families as {id:string}[]).map(r=>r.id)).toEqual(['demo_live']);
  }
 });
 it('FB-010 deleted successor does not hide the live chain tip in single, batch or synthetic projection',async()=>{
  const f='demo_tip_family',at0=at(3*DAY_MS),at1=at(2*DAY_MS),at2=at(DAY_MS);
  await env.DB.prepare("INSERT INTO families(id,source_key,next_step,next_step_at,assignee_id,created_at,updated_at) VALUES(?1,'other','Fake step',?2,'u_admin',?3,?3)").bind(f,at2,at0).run();
  const insert="INSERT INTO stage_history(id,family_id,from_stage_key,to_stage_key,at,actor,prev_id,created_at,updated_at,deleted_at) VALUES(?1,?2,?3,?4,?5,'user:u_admin',?6,?5,?5,?7)";
  await env.DB.batch([env.DB.prepare(insert).bind('demo_tip_first',f,'new_conversation','qualified',at0,null,null),env.DB.prepare(insert).bind('demo_tip_live',f,'qualified','offer_sent',at1,'demo_tip_first',null),env.DB.prepare(insert).bind('demo_tip_deleted',f,'offer_sent','subscribed_unpaid',at2,'demo_tip_live',at2)]);
  expect(await rows("SELECT prev_id,deleted_at FROM stage_history WHERE id='demo_tip_deleted'")).toEqual([{prev_id:'demo_tip_live',deleted_at:at2}]);
  const expected={stage_key:'offer_sent',last_history_id:'demo_tip_live',since:at1,lost_reason_key:null,disqualify_reason_key:null};
  expect(await computeStage(env.DB,f)).toEqual(expected);expect((await computeStages(env.DB,[f])).get(f)).toEqual(expected);
  const original=backlogFixture('demo_boundary'),history=original.history.map(x=>x.id==='demo_history_deleted'?{...x,prev_id:'demo_history_tip'}:x);
  expect(history.find(x=>x.id==='demo_history_deleted')).toMatchObject({prev_id:'demo_history_tip',deleted_at:BACKLOG_AS_OF});
  expect((await projectBacklog(env.DB,{...original,history})).find(x=>x.id==='demo_history')?.stage_key).toBe('offer_sent');
 });
});
