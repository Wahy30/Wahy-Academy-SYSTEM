import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { RECOVERY_SETTINGS,RECOVERY_FLOOR,RECOVERY_BUCKETS,DAY_MS,recoveryConfig,classifyRecovery,protectRecovery,type RecoveryFamily,type RecoveryTrial,type RecoveryProjection } from '../src/modules/assistant/trial-recovery-policy';
import { recoveryFixture,RECOVERY_AS_OF,RECOVERY_FROM,type RecoveryFixture } from '../src/modules/assistant/trial-recovery-fixtures';
import { projectRecovery } from '../src/modules/assistant/trial-recovery-queries';
import { getTrialRecovery } from '../src/modules/assistant/trial-recovery-service';
import { TRIAL_REBOOK_PENDING_SQL } from '../src/modules/trials/queries';
import { resetWeekly,ctx,local,rows,setting } from './support/weekly-summary-harness';
const enable=()=>setting(RECOVERY_SETTINGS.enabled,true);
const get=(key='demo_full',c=ctx())=>getTrialRecovery(local(),c,{fixture_key:key});
const instant=(offset:number)=>new Date(Date.parse(RECOVERY_FROM)+offset).toISOString();
const family:RecoveryFamily={id:'demo_test',deleted_at:null,anonymized_at:null,merged_into_id:null,contact_opt_out:0};
const trial=(id:string,start:number,status:RecoveryTrial['status'],prev:string|null=null,created=0):RecoveryTrial=>({id:'demo_'+id,family_id:family.id,child_id:'demo_child',starts_at:instant(start),created_at:instant(created),status,rescheduled_from_id:prev,deleted_at:null});
const fixture=(trials:RecoveryTrial[],from=RECOVERY_FROM,asOf=RECOVERY_AS_OF):RecoveryFixture=>({from,asOf,families:[family],trials});
const classify=async(f:RecoveryFixture,days=14)=>classifyRecovery(await projectRecovery(env.DB,f),days);
// Both cycle cases must be bounded; TR-003 runs before TR-011 in a full-file mutation run.
function assertCycleConflict(projection:RecoveryProjection){
 let reads=0;const budget=32*projection.trials.length;
 // unique() and next retain these row references. Every graph traversal step reads id.
 const guarded=projection.trials.map(row=>({...row,get id(){if(++reads>budget)throw new Error('test cycle read budget exhausted');return row.id;}}));
 let error:unknown;try{classifyRecovery({...projection,trials:guarded},14);}catch(e){error=e;}
 expect(reads,'cycle traversal exhausted test read budget').toBeLessThanOrEqual(budget);
 expect(error).toMatchObject({code:'conflict'});
}
describe('assistant trial recovery — closed fictional read-only pilot',()=>{
 beforeEach(resetWeekly,60000);
 it('TR-001 long replacement chain, distinct families, unrelated attendance and exclusion',async()=>{
  const f=recoveryFixture('demo_boundary'),result=await classify(f);
  expect(Object.fromEntries(result)).toEqual({demo_long:'recovered',demo_duplicate:'recovered',demo_no_rebook:'no_rebook',demo_expired:'rebooked_not_recovered',demo_upcoming:'rebooked_upcoming',demo_unrelated:'no_rebook',demo_past_booked:'rebooked_not_recovered',demo_deleted_next:'rebooked_not_recovered'});
  expect(f.trials.filter(t=>t.family_id==='demo_long'&&t.rescheduled_from_id!==null)).toHaveLength(40);
  expect(await classify({...f,families:[...f.families].reverse(),trials:[...f.trials].reverse()})).toEqual(result);
 });
 it('TR-002 exact inclusive window, cutoff and cohort bounds',async()=>{
  const root=trial('root',DAY_MS,'no_show'),deadline=15*DAY_MS;
  for(const [offset,expected] of [[-1,'recovered'],[0,'recovered'],[1,'rebooked_not_recovered']] as const){
   const next=trial('next',deadline+offset,'attended',root.id,2*DAY_MS);
   expect((await classify(fixture([root,next]))).get(family.id)).toBe(expected);
  }
  const cut=Date.parse(RECOVERY_AS_OF)-Date.parse(RECOVERY_FROM),a=trial('at_cut',cut,'no_show',null,DAY_MS);
  expect((await classify(fixture([a]))).get(family.id)).toBe('no_rebook');
  await expect(classify(fixture([trial('future',cut+1,'no_show')]))).rejects.toMatchObject({code:'conflict'});
  expect((await classify(fixture([root],instant(DAY_MS)))).size).toBe(1);
  expect((await classify(fixture([root],instant(DAY_MS+1)))).size).toBe(0);
  const r=trial('late_root',cut-DAY_MS,'no_show',null,DAY_MS);
  for(const [offset,expected] of [[0,'rebooked_not_recovered'],[1,'rebooked_upcoming'],[13*DAY_MS,'rebooked_upcoming'],[13*DAY_MS+1,'rebooked_not_recovered']] as const){
   const n=trial('pending',cut+offset,'booked',r.id,cut-DAY_MS);
   expect((await classify(fixture([r,n]))).get(family.id)).toBe(expected);
  }
 });
 it('TR-003 cycles, orphan, branch, cross-child and conflicting replay fail closed',async()=>{
  const a=trial('a',DAY_MS,'no_show','demo_b',DAY_MS),b=trial('b',DAY_MS,'no_show','demo_a',DAY_MS);
  assertCycleConflict(await projectRecovery(env.DB,fixture([a,b])));
  const root=trial('root',DAY_MS,'no_show'),next=trial('next',2*DAY_MS,'attended',root.id,DAY_MS);
  for(const list of [[next],[root,next,{...next,id:'demo_branch'}],[root,{...next,child_id:'demo_other'}],[root,{...root,status:'cancelled' as const}]])await expect(classify(fixture(list))).rejects.toMatchObject({code:'conflict'});
  expect((await classify(fixture([root,root,next,next]))).get(family.id)).toBe('recovered');
  // A booked successor can itself be rescheduled to an earlier future slot; follow links, not start-time sorting.
  const postponed=trial('postponed',10*DAY_MS,'rescheduled',root.id,2*DAY_MS),earlier=trial('earlier',5*DAY_MS,'attended',postponed.id,3*DAY_MS);
  expect((await classify(fixture([earlier,root,postponed]))).get(family.id)).toBe('recovered');
  await expect(classify(fixture([root,{...next,created_at:instant(DAY_MS-1)}]))).rejects.toMatchObject({code:'conflict'});
 });
 it('TR-010 equal-time missed roots choose the lowest id independently of input order',async()=>{
  const a=trial('a_root',DAY_MS,'no_show'),z=trial('z_root',DAY_MS,'no_show'),next=trial('a_success',2*DAY_MS,'attended',a.id,DAY_MS);
  for(const list of [[z,a,next],[a,z,next]])expect((await classify(fixture(list))).get(family.id)).toBe('recovered');
  const other=trial('z_success',2*DAY_MS,'attended',z.id,DAY_MS);
  for(const list of [[z,a,other],[a,z,other]])expect((await classify(fixture(list))).get(family.id)).toBe('no_rebook');
 });
 it('TR-011 cycle rejection is an explicit conflict before a test-only read budget is exhausted',()=>{
  const a=trial('cycle_a',DAY_MS,'no_show','demo_cycle_b',DAY_MS),b=trial('cycle_b',DAY_MS,'no_show',a.id,DAY_MS);
  const f=fixture([a,b]);
  assertCycleConflict({...f,trials:f.trials.map(row=>({...row,rebook_pending:0 as const}))});
 });
 it('TR-004 shared pending predicate matches pre-refactor SQL (identical after whitespace collapse) including deleted successors',async()=>{
  const f=recoveryFixture('demo_boundary'),projection=await projectRecovery(env.DB,f);
  // Original SQL copied from 6a86bfb; identical after whitespace collapse, not byte-identical.
  const legacy="SELECT 1 FROM trials WHERE id = ?1 AND status = 'no_show' AND deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM trials r WHERE r.rescheduled_from_id = ?1)";
  const cte="WITH trials AS (SELECT json_extract(value,'$.id') id,json_extract(value,'$.status') status,json_extract(value,'$.deleted_at') deleted_at,json_extract(value,'$.rescheduled_from_id') rescheduled_from_id FROM json_each(?2)) ";
  const facts=JSON.stringify([...f.trials,{...f.trials[0]!,id:'demo_deleted_no_show',rescheduled_from_id:null,deleted_at:RECOVERY_FROM}]);
  for(const id of [...new Set(f.trials.map(t=>t.id)),'demo_deleted_no_show','demo_missing']){
   const before=await env.DB.prepare(cte+legacy).bind(id,facts).all(),after=await env.DB.prepare(cte+TRIAL_REBOOK_PENDING_SQL).bind(id,facts).all();
   expect(after.results).toEqual(before.results);const row=projection.trials.find(t=>t.id===id);if(row)expect(row.rebook_pending).toBe(before.results.length?1:0);
  }
  expect(projection.trials.find(t=>t.id==='demo_deleted_next_root')?.rebook_pending).toBe(0);
  expect(projection.trials.find(t=>t.id==='demo_no_rebook_root')?.rebook_pending).toBe(1);
 });
 it('TR-005 floor includes denominator, every cell including zero, rate and totals jointly suppressed',async()=>{
  await enable();expect(RECOVERY_FLOOR).toBe(20);
  const full=await get();expect(full).toMatchObject({suppressed:false,total:80,recovery_rate_percent:25,window_days:14});expect(full.cells).toEqual(RECOVERY_BUCKETS.map(bucket=>({bucket,count:20})));
  const sparse=await get('demo_sparse'),boundary=await get('demo_boundary'),empty=protectRecovery(await projectRecovery(env.DB,fixture([])),14);
  const f=recoveryFixture('demo_full'),remove=new Set(['demo_g_0_0']),nineteen={...f,families:f.families.filter(x=>!remove.has(x.id)),trials:f.trials.filter(x=>!remove.has(x.family_id))};
  const oneSmall=protectRecovery(await projectRecovery(env.DB,nineteen),14);expect(oneSmall.suppressed).toBe(true);expect(oneSmall.total).toBeNull();expect(oneSmall.recovery_rate_percent).toBeNull();expect(oneSmall.cells.every(c=>c.count===null)).toBe(true);
  for(const r of [sparse,boundary,empty]){expect(r.suppressed).toBe(true);expect(r.total).toBeNull();expect(r.recovery_rate_percent).toBeNull();expect(r.cells.every(c=>c.count===null)).toBe(true);expect(Object.keys(r).sort()).toEqual(Object.keys(full).sort());}
 });
 it('TR-006 strict configurable window and disabled default',async()=>{
  expect(recoveryConfig({enabled:null,windowDays:null})).toEqual({enabled:false,windowDays:14});await expect(get()).rejects.toMatchObject({code:'forbidden'});await enable();
  await setting(RECOVERY_SETTINGS.windowDays,2);expect(await get()).toMatchObject({window_days:2,suppressed:true,total:null,recovery_rate_percent:null});
  for(const v of [0,91,1.5,'14']){await setting(RECOVERY_SETTINGS.windowDays,v);await expect(get()).rejects.toMatchObject({code:'conflict'});}
  await setting(RECOVERY_SETTINGS.windowDays,90);expect(await get()).toMatchObject({window_days:90,total:80});
  await setting(RECOVERY_SETTINGS.enabled,'true');await expect(get()).rejects.toMatchObject({code:'conflict'});
 });
 it('TR-007 local human role and exact fixture only',async()=>{
  await enable();expect(await get('demo_full',ctx('admin'))).toEqual(await get());
  for(const role of ['sales','marketing','teacher','coordinator'] as const)await expect(get('demo_full',ctx(role))).rejects.toMatchObject({code:'forbidden'});
  await expect(get('demo_full',ctx('owner','u_sales'))).rejects.toMatchObject({code:'forbidden'});
  for(const APP_ENV of ['staging','production'] as const)await expect(getTrialRecovery({APP_ENV,DB:env.DB},ctx(),{fixture_key:'demo_full'})).rejects.toMatchObject({code:'forbidden'});
  const c=ctx();await expect(getTrialRecovery(local(),{...c,auth:{principal:{kind:'service',tokenId:'fake_token',scopes:['reports.read']},permission:'reports.read',scope:'all'}},{fixture_key:'demo_full'})).rejects.toMatchObject({code:'forbidden'});
  for(const v of [{fixture_key:'actual'},{fixture_key:'__proto__'},{fixture_key:'demo_full',as_of:RECOVERY_AS_OF},{fixture_key:'demo_full',trials:[]}])await expect(getTrialRecovery(local(),ctx(),v)).rejects.toMatchObject({code:'validation'});
  await expect(get('demo_full',ctx('owner','u_owner',instant(1)))).rejects.toMatchObject({code:'conflict'});
 });
 it('TR-008 only protected synthetic aggregates, no persistent source reads or side effects',async()=>{
  await enable();const first=await get(),tables=['families','children','trials','stage_history','tasks','events','event_handlers_done','jobs','notification_queue','audit_log','settings','users','payments','family_satisfaction_followups'];
  await env.DB.prepare("INSERT INTO families(id,source_key,next_step,next_step_at,assignee_id,created_at,updated_at) VALUES('demo_g_0_0','other','Fake step',?1,'u_admin',?1,?1)").bind(RECOVERY_FROM).run();
  const before=await Promise.all(tables.map(t=>rows('SELECT * FROM '+t)));
  const real=env.DB,observed:string[]=[],db=Object.create(real) as D1Database;
  db.prepare=(sql:string)=>{observed.push(sql);return real.prepare(sql);};db.batch=(stmts:D1PreparedStatement[])=>real.batch(stmts);
  const c=ctx();expect(await getTrialRecovery({APP_ENV:'local',DB:db},{...c,db},{fixture_key:'demo_full'})).toEqual(first);
  expect(observed).toHaveLength(3);expect(observed.filter(s=>/\btrials\b/.test(s))).toHaveLength(1);expect(observed.find(s=>/\btrials\b/.test(s))).toMatch(/^WITH trials AS \(/);expect(observed.every(s=>!/(?:FROM|JOIN)\s+(?:families|children|tasks|payments)\b/i.test(s))).toBe(true);
  expect(await get()).toEqual(first);expect(JSON.stringify(first)).not.toMatch(/demo_|family_id|child_id|starts_at|rescheduled_from_id/);
  expect(await Promise.all(tables.map(t=>rows('SELECT * FROM '+t)))).toEqual(before);
 });
 it('TR-009 each family exclusion is independent; deleted missed root and attended successor are not counted',async()=>{
  const root=trial('guard_root',DAY_MS,'no_show'),next=trial('guard_next',2*DAY_MS,'attended',root.id,DAY_MS);
  const valid=fixture([root,next]);
  expect((await classify(valid)).get(family.id)).toBe('recovered');
  // Toggle only one eligibility field per case; no overlapping guards can mask a regression.
  const guards:Partial<RecoveryFamily>[]=[{deleted_at:RECOVERY_FROM},{anonymized_at:RECOVERY_FROM},{contact_opt_out:1}];
  for(const guard of guards){
   const blocked={...valid,families:[{...family,...guard}]};
   expect((await classify(blocked)).size).toBe(0);
  }
  const canonical:RecoveryFamily={...family,id:'demo_canonical'};
  expect((await classify({...valid,families:[{...family,merged_into_id:canonical.id},canonical]})).size).toBe(0);
  expect((await classify(fixture([{...root,deleted_at:instant(3*DAY_MS)},next]))).size).toBe(0);
  expect((await classify(fixture([{...root,deleted_at:instant(3*DAY_MS)}]))).size).toBe(0);
  expect((await classify(fixture([root,{...next,deleted_at:instant(3*DAY_MS)}]))).get(family.id)).toBe('rebooked_not_recovered');
  expect((await classify(fixture([root,next]))).get(family.id)).toBe('recovered');
 });
});
