// B3f extra lease-fence regression probes. Fictional jobs, real local D1 batches, no external effects.
import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import type { JobRunner,ModuleImpl } from '../src/contracts/module';
import type { Env } from '../src/worker/env';
import { buildRuntime } from '../src/worker/registry';
import { JOB_LEASE_MS,MAX_JOB_ATTEMPTS,runJobBatch,type JobTickResult } from '../src/worker/jobs';
import { TxImpl } from '../src/worker/tx';
import { ulid } from '../src/shared/ulid';

const t0=new Date('2026-02-01T12:00:00.000Z'),staleAt=new Date(t0.getTime()+1000),winnerAt=new Date(staleAt.getTime()+JOB_LEASE_MS+1000);
const type='b3fExtra.page',table='demo_b3f_extra',timeout=60000;
interface JobState{status:string;cursor:string|null;progress:number;attempts:number;error:string|null;lease_token:string|null;locked_until:string|null;updated_at:string}
const state=(id:string)=>env.DB.prepare('SELECT status,cursor,progress,attempts,error,lease_token,locked_until,updated_at FROM jobs WHERE id=?1').bind(id).first<JobState>();
const rows=async(sql:string,...args:unknown[])=>(await env.DB.prepare(sql).bind(...args).all()).results;
const effects=(id:string)=>rows('SELECT n,worker FROM '+table+' WHERE job_id=?1 ORDER BY n,worker',id);
const audits=(id:string)=>rows("SELECT actor,action,after_json FROM audit_log WHERE entity=?1 AND entity_id=?2 ORDER BY id",table,id);
const alerts=(id:string)=>rows("SELECT id,status,dedupe_key FROM tasks WHERE dedupe_key=?1",'job_failed:'+id);
const alertAudits=(id:string)=>rows("SELECT entity_id,actor,action,after_json FROM audit_log WHERE entity='tasks' AND actor='cron:jobs' AND json_extract(after_json,'$.dedupe_key')=?1",'job_failed:'+id);
const snapshot=async(id:string)=>({state:await state(id),effects:await effects(id),audits:await audits(id),alerts:await alerts(id),alertAudits:await alertAudits(id)});
const seedAttempts=(id:string,n:number)=>env.DB.prepare('UPDATE jobs SET attempts=?2,error=?3 WHERE id=?1').bind(id,n,'earlier fictional failure').run();
function stage(job:Parameters<JobRunner>[0],ctx:Parameters<JobRunner>[1],n:number,worker:string){
 ctx.tx.run('INSERT INTO '+table+'(id,job_id,n,worker) VALUES(?1,?2,?3,?4)',[ulid(),job.id,n,worker],{entity:table,entityId:job.id,action:'create',after:{n,worker}});
}
async function setup(fn:JobRunner){
 const mod:ModuleImpl={def:{name:'b3fExtra',tables:[table],routes:[],emits:[],handles:{}},api:{},jobs:{[type]:fn}};
 const rt=buildRuntime([mod]),tx=new TxImpl({db:env.DB,module:mod.def,actor:'cron:test',now:()=>t0});
 const id=tx.enqueueJob(type,{});await tx.commit();return {id,rt};
}
function latch(){let open!:()=>void;const wait=new Promise<void>(resolve=>{open=resolve;});return {wait,open};}
interface Hooks{afterClaim?:()=>Promise<void>;beforeBatch?:()=>Promise<void>;failureUpdate?:(stmt:D1PreparedStatement)=>void}
// Observe only the stale runner's DB calls. All statements/batches execute on the real test DB.
// The hook creates a deterministic scheduling boundary, never substitutes a query result.
function observed(h:Hooks):Env{
 const real=env.DB;
 const db=new Proxy(real,{get(target,prop){
  if(prop==='batch')return async(statements:D1PreparedStatement[])=>{await h.beforeBatch?.();return real.batch(statements);};
  if(prop==='prepare')return (sql:string)=>{
   const stmt=real.prepare(sql),claim=/^\s*UPDATE\s+jobs\s+SET\s+status\s*=\s*'running'/i.test(sql),failure=/^\s*UPDATE\s+jobs\s+SET\s+attempts\s*=/i.test(sql);
   if(!(claim&&h.afterClaim)&&!(failure&&h.failureUpdate))return stmt;
   return new Proxy(stmt,{get(s,p){
    if(p==='bind')return (...args:unknown[])=>{
     const bound=s.bind(...args);
     if(failure)h.failureUpdate?.(bound);
     if(!claim||!h.afterClaim)return bound;
     return new Proxy(bound,{get(b,k){
      if(k==='first')return async()=>{const result=await b.first();if(result!==null)await h.afterClaim!();return result;};
      const v=Reflect.get(b,k,b);return typeof v==='function'?v.bind(b):v;
     }});
    };
    const v=Reflect.get(s,p,s);return typeof v==='function'?v.bind(s):v;
   }});
  };
  const v=Reflect.get(target,prop,target);return typeof v==='function'?v.bind(target):v;
 }});
 return {...env,DB:db};
}
beforeEach(async()=>{await env.DB.prepare('CREATE TABLE IF NOT EXISTS '+table+' (id TEXT PRIMARY KEY,job_id TEXT NOT NULL,n INTEGER NOT NULL,worker TEXT NOT NULL)').run();});

describe('B3f additional lease-fence probes',()=>{
 it.each([MAX_JOB_ATTEMPTS-1,MAX_JOB_ATTEMPTS])('B3F-X01/02 stale final-attempt failure is a no-op (initial attempts %i); catch precheck avoids failure batch',async attempts=>{
  let id='',rt:ReturnType<typeof buildRuntime>,winning:Awaited<ReturnType<typeof snapshot>>|undefined,winnerResult:JobTickResult|undefined,staleBatches=0,staleCalls=0;
  ({id,rt}=await setup(async(job,ctx)=>{
   if(ctx.now.getTime()===staleAt.getTime()){
    staleCalls++;stage(job,ctx,1,'stale');winnerResult=await runJobBatch(env,rt,id,winnerAt);winning=await snapshot(id);throw new Error('fictional stale final failure');
   }
   stage(job,ctx,1,'winner');return {cursor:'1',done:false,processed:1};
  }));
  await seedAttempts(id,attempts);expect(await state(id)).toMatchObject({attempts,status:'queued',error:'earlier fictional failure'});
  const result=await runJobBatch(observed({beforeBatch:async()=>{staleBatches++;}}),rt,id,staleAt);
  expect(winnerResult).toBe('advanced');expect(staleCalls).toBe(1);expect(winning?.state).toMatchObject({attempts:0,status:'running',error:null,cursor:'1',progress:1,lease_token:null});
  expect(result).toBe('lost-lease');expect(staleBatches).toBe(0);expect(await snapshot(id)).toEqual(winning);
  expect(winning?.effects).toEqual([{n:1,worker:'winner'}]);expect(winning?.audits).toHaveLength(1);expect(winning?.alerts).toEqual([]);expect(winning?.alertAudits).toEqual([]);
 },timeout);

 it('B3F-X03 two real claims on one job use distinct nonempty tokens',async()=>{
  let id='',rt:ReturnType<typeof buildRuntime>,first:JobState|null=null,second:JobState|null=null,winnerResult:JobTickResult|undefined;
  ({id,rt}=await setup(async(job,ctx)=>{
   if(ctx.now.getTime()===staleAt.getTime()){first=await state(job.id);winnerResult=await runJobBatch(env,rt,id,winnerAt);throw new Error('fictional stale failure');}
   second=await state(job.id);return {cursor:'1',done:false,processed:1};
  }));
  expect(await runJobBatch(env,rt,id,staleAt)).toBe('lost-lease');
  expect(winnerResult).toBe('advanced');
  const a=first as JobState|null,b=second as JobState|null;
  expect(a?.lease_token).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);expect(b?.lease_token).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  expect(a?.lease_token).not.toBe(b?.lease_token);expect(a?.locked_until).toBe(new Date(staleAt.getTime()+JOB_LEASE_MS).toISOString());expect(b?.locked_until).toBe(new Date(winnerAt.getTime()+JOB_LEASE_MS).toISOString());
  expect(await state(id)).toMatchObject({status:'running',cursor:'1',progress:1,lease_token:null,locked_until:null});
 },timeout);

 it.each([false,true])('B3F-X04/05 failure race after precheck, final=%s: atomic guard, isolated token-qualified UPDATE and valid winner failure',async final=>{
  let id='',rt:ReturnType<typeof buildRuntime>,winnerRun:Promise<JobTickResult>|undefined,captured:D1PreparedStatement|undefined,batches=0,winning:Awaited<ReturnType<typeof snapshot>>|undefined,staleToken:string|null=null;
  const entered=latch(),release=latch(),attempts=final?MAX_JOB_ATTEMPTS-1:1;
  ({id,rt}=await setup(async(job,ctx)=>{
   if(ctx.now.getTime()===t0.getTime()){stage(job,ctx,1,'initial');return {cursor:'1',done:false,processed:1};}
   if(ctx.now.getTime()===staleAt.getTime()){staleToken=(await state(job.id))?.lease_token??null;stage(job,ctx,2,'stale');throw new Error('fictional stale failure');}
   stage(job,ctx,2,'winner');entered.open();await release.wait;throw new Error('fictional winner failure');
  }));
  expect(await runJobBatch(env,rt,id,t0)).toBe('advanced');await seedAttempts(id,attempts);
  const before=await snapshot(id);expect(before.effects).toEqual([{n:1,worker:'initial'}]);expect(before.audits).toHaveLength(1);
  try{
   const staleEnv=observed({failureUpdate:stmt=>{captured=stmt;},beforeBatch:async()=>{
    batches++;if(batches!==1)throw Error('unexpected stale batch');
    winnerRun=runJobBatch(env,rt,id,winnerAt);
    await Promise.race([entered.wait,winnerRun.then(result=>{throw Error('winner returned before its handler: '+result);})]);
    winning=await snapshot(id);
   }});
   // The old runner already passed leaseHeld in catch; takeover happens immediately before its real batch.
   const result=await runJobBatch(staleEnv,rt,id,staleAt);
   expect(batches).toBe(1);expect(winning?.state).toMatchObject({status:'running',cursor:'1',progress:1,attempts,error:'earlier fictional failure',locked_until:new Date(winnerAt.getTime()+JOB_LEASE_MS).toISOString()});
   expect(staleToken).toBeTruthy();expect(winning?.state?.lease_token).toBeTruthy();expect(winning?.state?.lease_token).not.toBe(staleToken);
   expect(result).toBe('lost-lease');expect(await snapshot(id)).toEqual(winning);
   expect(winning?.effects).toEqual(before.effects);expect(winning?.audits).toEqual(before.audits);expect(winning?.alerts).toEqual([]);expect(winning?.alertAudits).toEqual([]);
   // The atomic guard masks removal of the UPDATE predicate in ordinary execution.
   // Execute the exact captured stale UPDATE alone on this fictional winning row.
   // No SQL is rewritten; the predicate must independently leave the row untouched.
   expect(captured).toBeDefined();await captured!.run();expect(await snapshot(id)).toEqual(winning);
  }finally{release.open();if(winnerRun)await winnerRun;}
  expect(await winnerRun).toBe(final?'failed':'error');
  const after=await snapshot(id);
  expect(after.state).toMatchObject({status:final?'failed':'running',cursor:'1',progress:1,attempts:attempts+1,error:'fictional winner failure',lease_token:null,locked_until:null});
  expect(after.effects).toEqual(before.effects);expect(after.audits).toEqual(before.audits);
  expect(after.alerts).toHaveLength(final?1:0);expect(after.alertAudits).toHaveLength(final?1:0);
  if(final){expect(after.alerts[0]).toMatchObject({status:'open',dedupe_key:'job_failed:'+id});expect(after.alertAudits[0]).toMatchObject({actor:'cron:jobs',action:'create'});}
 },timeout);

 it.each([false,true])('B3F-X06/07 stale successful later batch, done=%s: no duplicate effect, audit or cursor change',async done=>{
  let id='',rt:ReturnType<typeof buildRuntime>,winning:Awaited<ReturnType<typeof snapshot>>|undefined,winnerResult:JobTickResult|undefined;
  ({id,rt}=await setup(async(job,ctx)=>{
   const n=Number(job.cursor??'0')+1;
   if(ctx.now.getTime()===t0.getTime()){stage(job,ctx,n,'initial');return {cursor:String(n),done:false,processed:1};}
   if(ctx.now.getTime()===staleAt.getTime()){stage(job,ctx,n,'stale');winnerResult=await runJobBatch(env,rt,id,winnerAt);winning=await snapshot(id);return {cursor:String(n),done,processed:1};}
   stage(job,ctx,n,'winner');return {cursor:String(n),done,processed:1};
  }));
  expect(await runJobBatch(env,rt,id,t0)).toBe('advanced');
  expect(await runJobBatch(env,rt,id,staleAt)).toBe('lost-lease');expect(winnerResult).toBe(done?'done':'advanced');
  expect(winning?.state).toMatchObject({status:done?'done':'running',cursor:'2',progress:2,attempts:0,error:null,lease_token:null,locked_until:null});
  expect(winning?.effects).toEqual([{n:1,worker:'initial'},{n:2,worker:'winner'}]);expect(winning?.audits).toHaveLength(2);expect(winning?.alerts).toEqual([]);expect(winning?.alertAudits).toEqual([]);
  expect(await snapshot(id)).toEqual(winning);
 },timeout);

 // Required behavior not implemented at the pinned base: claim is followed directly by reg.fn.
 // This is a regression expectation, not a passing baseline variant probe.
 it('B3F-X08 pre-handler takeover returns lost-lease without invoking the stale handler',async()=>{
  let id='',rt:ReturnType<typeof buildRuntime>,staleCalls=0,winnerCalls=0,winning:Awaited<ReturnType<typeof snapshot>>|undefined,winnerResult:JobTickResult|undefined,claims=0;
  ({id,rt}=await setup(async(job,ctx)=>{
   if(ctx.now.getTime()===staleAt.getTime()){staleCalls++;stage(job,ctx,1,'stale');}
   else{winnerCalls++;stage(job,ctx,1,'winner');}
   return {cursor:'1',done:false,processed:1};
  }));
  const result=await runJobBatch(observed({afterClaim:async()=>{claims++;winnerResult=await runJobBatch(env,rt,id,winnerAt);winning=await snapshot(id);}}),rt,id,staleAt);
  expect(claims).toBe(1);expect(winnerResult).toBe('advanced');expect(winnerCalls).toBe(1);expect(result).toBe('lost-lease');
  expect(await snapshot(id)).toEqual(winning);expect(winning?.effects).toEqual([{n:1,worker:'winner'}]);expect(winning?.audits).toHaveLength(1);expect(winning?.alerts).toEqual([]);expect(winning?.alertAudits).toEqual([]);
  expect(staleCalls,'lease lost before dispatch: handler must not execute').toBe(0);
 },timeout);
});
