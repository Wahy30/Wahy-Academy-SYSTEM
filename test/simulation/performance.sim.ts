import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildRuntime } from '../../src/worker/registry';
import { MODULES } from '../../src/worker/modules';
import { TxImpl } from '../../src/worker/tx';
import { runOutbox } from '../../src/worker/outbox';
import { runJobBatch } from '../../src/worker/jobs';
import { def as families } from '../../src/modules/families/module';
import { def as subscriptions } from '../../src/modules/subscriptions/module';
import { daily } from '../../src/modules/subscriptions/handlers';
import { cairoToday } from '../../src/shared/time';
import { ulid } from '../../src/shared/ulid';
import { startClock } from './clock';
import { createSimulationApi, seedAcademy, SEED, type Academy, type SimulationApi } from './seed';

// Local elapsed-time smoke limits only: Date is virtual, performance.now is not faked.
// These are deliberately generous and are NOT Cloudflare CPU, rows-read, or quota measurements.
const MIN=60_000,READ_LIMIT_MS=30_000,WRITE_LIMIT_MS=60_000,BATCH_LIMIT_MS=120_000,SEED_LIMIT_MS=540_000;
const db=()=>env.DB;
type Clock=ReturnType<typeof startClock>;
type Row={id:string;[key:string]:unknown};
type Job={status:string;cursor:string|null;progress:number;attempts:number;error:string|null;locked_until:string|null};
type Metrics=Record<string,unknown>;
async function rows<T=Row>(sql:string,...args:unknown[]):Promise<T[]>{return (await db().prepare(sql).bind(...args).all<T>()).results;}
async function one<T>(sql:string,...args:unknown[]):Promise<T>{const r=await db().prepare(sql).bind(...args).first<T>();if(!r)throw Error('missing row: '+sql);return r;}
const count=async(sql:string,...args:unknown[])=>(await one<{n:number}>(sql,...args)).n;
const ids=(rs:readonly {id:string}[])=>rs.map(r=>r.id).sort();
const elapsed=(start:number)=>Math.max(0,Math.round(performance.now()-start));
function stats(samples:readonly number[]){const s=[...samples].sort((a,b)=>a-b);return {n:s.length,min_ms:s[0]??0,p50_ms:s[Math.max(0,Math.ceil(s.length*.5)-1)]??0,p95_ms:s[Math.max(0,Math.ceil(s.length*.95)-1)]??0,max_ms:s[s.length-1]??0};}
async function timed<T>(samples:number[],fn:()=>Promise<T>):Promise<T>{const start=performance.now();try{return await fn();}finally{samples.push(elapsed(start));}}
async function ok<T>(api:SimulationApi,method:string,path:string,actor:string,status:number,body?:unknown):Promise<T>{const r=await api<T>(method,path,actor,body);expect(r.status,method+' '+path+': '+JSON.stringify(r.body)).toBe(status);return r.body;}
const jobRow=(id:string)=>one<Job>('SELECT status,cursor,progress,attempts,error,locked_until FROM jobs WHERE id=?',id);
const duplicates=()=>count('SELECT COUNT(*) AS n FROM (SELECT schedule_id,local_date FROM lessons WHERE schedule_id IS NOT NULL AND deleted_at IS NULL GROUP BY schedule_id,local_date HAVING COUNT(*)>1)');
describe.sequential('F6 local performance and bounded work',()=>{
  let academy:Academy,packageId:string;
  beforeAll(async()=>{
    const clock=startClock(),start=performance.now();
    try{
      expect(env.APP_ENV).toBe('local');
      academy=await seedAcademy(createSimulationApi(clock.now),clock.now);
      packageId=(await one<{id:string}>("SELECT id FROM packages WHERE key='m30_w2' AND active=1 AND deleted_at IS NULL")).id;
      const stamp=clock.now().toISOString();
      await db().prepare("INSERT INTO price_list(id,package_id,currency,amount,effective_from,created_at,created_by,updated_at) VALUES(?,?,'USD',4000,'2026-01-01',?,'seed:simulation',?)").bind(ulid(),packageId,stamp,stamp).run();
      const ms=elapsed(start);console.log(JSON.stringify({phase:'F6',seed:SEED,metric:'local_seed_ms',ms,families:academy.families.length,teachers:academy.teachers.length}));expect(ms).toBeLessThan(SEED_LIMIT_MS);
    }finally{clock.restore();}
  },600_000);
  function scenario(id:string,label:string,fn:(api:SimulationApi,clock:Clock,metrics:Metrics)=>Promise<void>){
    it(id+' '+label,async()=>{
      const clock=startClock(),metrics:Metrics={},start=performance.now();
      try{clock.advance(MIN);await fn(createSimulationApi(clock.now),clock,metrics);console.log(JSON.stringify({phase:'F6',seed:SEED,id,local_elapsed_ms:elapsed(start),metrics,findings:[]}));}
      catch(e){console.log(JSON.stringify({phase:'F6',seed:SEED,id,local_elapsed_ms:elapsed(start),metrics,findings:[{id,check:label,evidence:e instanceof Error?e.message:String(e)}]}));throw e;}finally{clock.restore();}
    },600_000);
  }
  scenario('SIM-F-068','bounded family pagination and aggregate reads at seeded scale',async(api,_clock,metrics)=>{
    interface Page {families:Row[];next_cursor:string|null}
    const samples:number[]=[],sizes:number[]=[],bytes:number[]=[],before=await count('SELECT COUNT(*) AS n FROM audit_log');
    async function walk(actor:string,expected:string[],pageSize:number):Promise<number>{
      const seen:string[]=[],cursors=new Set<string>();let cursor:string|null=null,requests=0;
      do{
        const path:string='/families?limit='+pageSize+(cursor?'&cursor='+encodeURIComponent(cursor):'');
        const page:Page=await timed<Page>(samples,():Promise<Page>=>ok<Page>(api,'GET',path,actor,200));requests++;sizes.push(page.families.length);bytes.push(new TextEncoder().encode(JSON.stringify(page)).byteLength);
        expect(page.families.length).toBeLessThanOrEqual(pageSize);expect(requests).toBeLessThanOrEqual(Math.ceil(expected.length/pageSize)+1);
        for(const row of page.families){expect(seen).not.toContain(row.id);if(seen.length)expect(row.id<seen[seen.length-1]!).toBe(true);seen.push(row.id);}
        cursor=page.next_cursor;if(cursor!==null){expect(page.families).toHaveLength(pageSize);expect(cursor).toBe(page.families[page.families.length-1]!.id);expect(cursors.has(cursor)).toBe(false);cursors.add(cursor);}
      }while(cursor!==null);
      expect([...seen].sort()).toEqual([...expected].sort());return requests;
    }
    const all=academy.families.map(x=>x.id),sales=academy.families[0]!.salesId,own=academy.families.filter(x=>x.salesId===sales).map(x=>x.id);
    const adminPages=await walk(academy.admin,all,25),salesPages=await walk(sales,own,10);
    const capped=await timed(samples,()=>ok<Page>(api,'GET','/families?limit=1000',academy.admin,200));expect(capped.families).toHaveLength(100);expect(ids(capped.families)).toEqual([...all].sort());
    const marketing=academy.staff.find(s=>s.role==='marketing')!.id;
    const aggSamples:number[]=[];for(let i=0;i<3;i++)await timed(aggSamples,()=>ok(api,'GET','/reports/funnel?from=2026-01-15&to=2026-01-16',marketing,200));
    metrics.pagination={adminPages,salesPages,adminRows:all.length,salesRows:own.length,returnedSizes:sizes,max_page_bytes:Math.max(...bytes),local_reads:stats(samples),local_aggregate_reads:stats(aggSamples)};
    expect(Math.max(...samples,...aggSamples)).toBeLessThan(READ_LIMIT_MS);expect(await count('SELECT COUNT(*) AS n FROM audit_log')).toBe(before);
  });
  scenario('SIM-F-069','outbox backlog drains in bounded 50-event selections without replay',async(_api,clock,metrics)=>{
    const rt=buildRuntime(MODULES),now=clock.now(),eventIds:string[]=[],samples:number[]=[];
    expect(await count("SELECT COUNT(*) AS n FROM events WHERE status<>'done'")).toBe(0);
    // Synthetic backlog only: real Tx emits valid family.updated events without an HTTP onCommitted callback.
    // Non-contact field avoids artificial writes or chaining; this probes dispatcher selection/receipts, not heavy handlers.
    for(let start=0;start<61;start+=10){
      const tx=new TxImpl({db:db(),module:families,actor:'cron:simulation_f6',now:()=>now,runtimeCommitOnly:true});
      for(let i=start;i<Math.min(start+10,61);i++)eventIds.push(tx.emit('family.updated',{familyId:academy.families[i]!.id,fields:['next_step']}));
      await tx.commitByRuntime();
    }
    expect(new Set(eventIds).size).toBe(61);
    const pending=()=>count("SELECT COUNT(*) AS n FROM events WHERE status='pending' AND id IN (SELECT value FROM json_each(?))",JSON.stringify(eventIds));
    const receipts=()=>count("SELECT COUNT(*) AS n FROM event_handlers_done WHERE handler='tasks.onFamilyUpdated' AND event_id IN (SELECT value FROM json_each(?))",JSON.stringify(eventIds));
    expect(await pending()).toBe(61);expect(await receipts()).toBe(0);
    const first=await timed(samples,()=>runOutbox(env,rt,clock.now()));const remaining=await pending();
    metrics.outbox={first,remaining,local_batches:stats(samples)};expect(first).toEqual({done:50,retry:0,failed:0,skipped:0});expect(remaining).toBe(11);expect(await receipts()).toBe(50);
    clock.advance(MIN);const second=await timed(samples,()=>runOutbox(env,rt,clock.now()));expect(second).toEqual({done:11,retry:0,failed:0,skipped:0});expect(await pending()).toBe(0);expect(await receipts()).toBe(61);
    const third=await timed(samples,()=>runOutbox(env,rt,clock.now()));expect(third).toEqual({done:0,retry:0,failed:0,skipped:0});expect(await receipts()).toBe(61);
    metrics.outbox={first,second,third,remaining,receipts:61,local_batches:stats(samples)};expect(Math.max(...samples)).toBeLessThan(BATCH_LIMIT_MS);
    expect(await count("SELECT COUNT(*) AS n FROM events WHERE status<>'done'")).toBe(0);
  });
  scenario('SIM-F-070','21 subscriptions generate across 10/10/1 cursor batches and no duplicate lessons',async(api,clock,metrics)=>{
    const rt=buildRuntime(MODULES),enrollmentTimes:number[]=[],batchTimes:number[]=[],subIds:string[]=[];
    // All 20 teachers are used once, then teacher 0 gets one adjacent non-overlapping slot.
    for(let i=0;i<21;i++){
      const family=academy.families[70+i]!,teacher_id=academy.teachers[i%20]!.id,time=i===20?'16:30':'16:00';
      const body={child_id:family.children[0]!.id,teacher_id,package_id:packageId,currency:'USD',start_date:'2026-01-19',tz:'Africa/Cairo',schedules:[{weekday:1,start_local:time},{weekday:2,start_local:time}]};
      const r=await timed(enrollmentTimes,()=>ok<{subscription:Row}>(api,'POST','/subscriptions',academy.admin,201,body));subIds.push(r.subscription.id);
    }
    const filter=JSON.stringify(subIds),lessonCount=()=>count('SELECT COUNT(*) AS n FROM lessons WHERE deleted_at IS NULL AND subscription_id IN (SELECT value FROM json_each(?))',filter);
    const initial=await lessonCount();metrics.enrollment={subscriptions:subIds.length,initial_lessons:initial,local_writes:stats(enrollmentTimes)};expect(new Set(subIds).size).toBe(21);expect(initial).toBe(84);expect(Math.max(...enrollmentTimes)).toBeLessThan(WRITE_LIMIT_MS);
    clock.advance(Date.parse('2026-01-29T12:00:00.000Z')-clock.now().getTime());
    const now=clock.now(),tx=new TxImpl({db:db(),module:subscriptions,actor:'cron:simulation_f6',now:()=>now,runtimeCommitOnly:true});
    await daily({env,tx,now,today:cairoToday(now)});await tx.commitByRuntime();
    const job=await one<{id:string}>("SELECT id FROM jobs WHERE type='subscriptions.generateLessons' AND status='queued'");expect(await jobRow(job.id)).toMatchObject({status:'queued',cursor:null,progress:0,attempts:0});
    const batches:{result:string;advanced:number;new_lessons:number;job:Job;local_ms:number}[]=[],ordered=[...subIds].sort();
    let previous=0;
    for(let i=0;i<3;i++){
      const result=await timed(batchTimes,()=>runJobBatch(env,rt,job.id,clock.now())),state=await jobRow(job.id);
      const advanced=await count("SELECT COUNT(*) AS n FROM subscriptions WHERE lessons_generated_until='2026-02-11' AND id IN (SELECT value FROM json_each(?))",filter),newLessons=(await lessonCount())-initial;
      batches.push({result,advanced:advanced-previous,new_lessons:newLessons,job:state,local_ms:batchTimes[batchTimes.length-1]!});metrics.generation={batches,local_batches:stats(batchTimes)};
      expect(result).toBe(i===2?'done':'advanced');expect(advanced-previous).toBe(i===2?1:10);expect(newLessons).toBe(advanced*4);
      expect(state).toMatchObject({status:i===2?'done':'running',cursor:ordered[advanced-1],progress:newLessons,attempts:0,error:null,locked_until:null});
      previous=advanced;clock.advance(MIN);
    }
    expect(await lessonCount()).toBe(168);expect(await duplicates()).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM lesson_conflicts WHERE subscription_id IN (SELECT value FROM json_each(?))',filter)).toBe(0);
    const perSub=await rows<{id:string;n:number}>('SELECT subscription_id AS id,COUNT(*) AS n FROM lessons WHERE deleted_at IS NULL AND subscription_id IN (SELECT value FROM json_each(?)) GROUP BY subscription_id ORDER BY subscription_id',filter);
    expect(perSub).toEqual(ordered.map(id=>({id,n:8})));
    expect(await runJobBatch(env,rt,job.id,clock.now())).toBe('skipped');expect(await lessonCount()).toBe(168);expect(await jobRow(job.id)).toEqual(batches[2]!.job);
    expect(await count("SELECT COUNT(*) AS n FROM events WHERE status<>'done'")).toBe(0);expect(await count("SELECT COUNT(*) AS n FROM jobs WHERE status<>'done'")).toBe(0);
    metrics.generation={batches,total_lessons:168,duplicate_schedule_dates:0,local_batches:stats(batchTimes)};expect(Math.max(...batchTimes)).toBeLessThan(BATCH_LIMIT_MS);
  });
});
