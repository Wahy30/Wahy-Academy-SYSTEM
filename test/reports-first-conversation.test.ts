// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// P1-T10-01 — fictional data only, independent expected values (no query-under-test as oracle).
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { CAIRO_TZ, zonedToUtc } from '../src/shared/time';
import { MERGE_ACTOR } from '../src/modules/pipeline/keys';
import { writeFunnelSummary } from '../src/modules/reports/daily-stats';
import { module } from '../src/modules/reports/module';
import { buildRuntime } from '../src/worker/registry';
import { runDaily, runEvery5m } from '../src/worker/cron';
import { runJobBatch } from '../src/worker/jobs';
import { createCard, frt, n, req, resetFamilies } from './support/families-harness';
import { call } from './support/harness';
import { statsTx, warmFunnel } from './support/daily-stats-harness';

beforeEach(resetFamilies);
const from='2027-07-01',to='2027-07-02';
const url=(f=from,t=to)=>'/reports/funnel?from='+f+'&to='+t;
const get=(f=from,t=to)=>req('GET',url(f,t)+'&basis=first_conversation','marketing');
const cells=()=>n("SELECT COUNT(*) AS n FROM daily_stats WHERE metric_key LIKE 'funnel.cohort.v1.%'");
async function family(num:number,created:string){
  const id=(await createCard('+121255501'+String(num).padStart(2,'0'))).family.id;
  await env.DB.prepare('UPDATE families SET created_at=?1 WHERE id=?2').bind(created,id).run();
  return id;
}
async function history(id:string,f:string,stage:string,at:string,prev:string|null=null,actor='handler:test',previous='new_conversation'){
  await env.DB.prepare('INSERT INTO stage_history(id,family_id,from_stage_key,to_stage_key,at,actor,prev_id,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?5,?5)').bind(id,f,previous,stage,at,actor,prev).run();
}
// Test-only invocation keeps this suite executable against the old four-argument signature.
const stageCohort=(tx:ReturnType<typeof statsTx>,f=from,t=to):Promise<boolean>=>Reflect.apply(writeFunnelSummary,undefined,[env.DB,tx,f,t,'first_conversation']);
async function warm(f=from,t=to){
  const tx=statsTx(),changed=await stageCohort(tx,f,t);await tx.commit();return changed;
}
const stamp=async(id:string)=>(await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(id).first<{updated_at:string}>())!.updated_at;

describe('first-conversation funnel',()=>{
  it('uses Cairo summer creation boundaries, counts subsequent transitions and keeps event-date independent',async()=>{
    const a=await family(10,'2027-06-30T21:00:00.000Z'),b=await family(11,'2027-07-01T20:59:59.999Z'),c=await family(12,'2027-07-01T00:00:00.000Z');
    const before=await family(13,'2027-06-30T20:59:59.999Z'),after=await family(14,'2027-07-01T21:00:00.000Z');
    await history('a1',a,'paid','2027-07-03T12:00:00.000Z');
    await history('a2',a,'active','2027-07-04T12:00:00.000Z','a1','handler:test','paid');
    await history('b1',b,'subscribed_unpaid','2027-07-01T20:59:59.999Z');
    await history('outside1',before,'qualified','2027-07-01T12:00:00.000Z');
    await history('outside2',after,'paid','2027-07-02T12:00:00.000Z');
    await history('synthetic',c,'trial_attended','2027-07-05T12:00:00.000Z',null,MERGE_ACTOR);
    await warmFunnel(from,to);
    const original=await req('GET',url(),'marketing'),missing=await get();
    expect(missing.status).toBe(200);expect(missing.json).toMatchObject({summary_status:'unavailable',entered:null,converted:null,cohort_size:null,conversion_percent:null});
    expect(original.json).toMatchObject({basis:'event_date',entered:{qualified:1,subscribed_unpaid:1},converted:0});
    expect(await warm()).toBe(true);expect(await warm()).toBe(false);
    const r=await get();expect(r.status).toBe(200);
    expect(r.json).toMatchObject({basis:'first_conversation',summary_status:'available',cohort_size:3,converted:1,conversion_percent:33.33,samples:{cohort:{count:3,small_sample:true}}});
    expect(r.json.entered).toEqual({new_conversation:3,paid:1,active:1,subscribed_unpaid:1});
    expect((await req('GET',url(),'marketing')).json).toEqual(original.json);
    expect((await req('GET',url()+'&basis=event_date','marketing')).json).toEqual(original.json);
    expect((await env.DB.prepare("SELECT DISTINCT currency FROM daily_stats WHERE metric_key LIKE 'funnel.cohort.v1.%'").all()).results).toEqual([{currency:null}]);
  });
  it('uses the actual 23-hour Cairo spring-transition day',async()=>{
    const f='2027-04-30',t='2027-05-01';
    expect(zonedToUtc(f,'00:00',CAIRO_TZ).toISOString()).toBe('2027-04-29T22:00:00.000Z');
    expect(zonedToUtc(t,'00:00',CAIRO_TZ).toISOString()).toBe('2027-04-30T21:00:00.000Z');
    await family(20,'2027-04-29T21:59:59.999Z');await family(21,'2027-04-29T22:00:00.000Z');
    await family(22,'2027-04-30T20:59:59.999Z');await family(23,'2027-04-30T21:00:00.000Z');
    await warm(f,t);const r=await get(f,t);expect(r.status).toBe(200);
    expect(r.json).toMatchObject({cohort_size:2,entered:{new_conversation:2},converted:0,conversion_percent:0});
  });
  it('distinguishes unavailable from measured empty; GET writes nothing and zero denominator is null',async()=>{
    const before=await cells(),r=await get();expect(r.status).toBe(200);
    expect(r.json).toMatchObject({summary_status:'unavailable',cohort_size:null,converted:null,conversion_percent:null,samples:{cohort:null}});
    expect(await cells()).toBe(before);
    await warm();const empty=await get();expect(empty.json).toMatchObject({summary_status:'available',entered:{},cohort_size:0,converted:0,conversion_percent:null,samples:{cohort:{count:0,small_sample:true}}});
    const after=await cells();await get();expect(await cells()).toBe(after);
  });
  it('uses the earliest merged creation and deduplicates paid/active; erasure retains anonymous counts',async()=>{
    const a=await family(30,'2027-07-01T12:00:00.000Z'),b=await family(31,'2027-07-02T12:00:00.000Z');
    await history('ma',a,'paid','2027-07-03T12:00:00.000Z');await history('mb',b,'active','2027-07-04T12:00:00.000Z');
    await warm();expect((await get()).json).toMatchObject({cohort_size:1,converted:1});
    // Deliberately hold back only the pipeline merge handler to test the synchronous family merge fence.
    const delayed={...frt,handlersByEvent:new Map(frt.handlersByEvent)};
    delayed.handlersByEvent.set('family.merged',(delayed.handlersByEvent.get('family.merged')??[]).filter(h=>h.key!=='pipeline.onFamilyMerged'));
    const merged=await call(delayed,'POST','/api/families/'+b+'/merge',{role:'admin',body:{source_family_id:a,expected_updated_at:await stamp(b),source_expected_updated_at:await stamp(a)}});
    expect(merged.status).toBe(200);expect(await n("SELECT COUNT(*) AS n FROM stage_history WHERE id='ma' AND family_id=?1",a)).toBe(1);expect((await get()).json.summary_status).toBe('unavailable');
    await warm();const r=await get();expect(r.json).toMatchObject({cohort_size:1,converted:1,conversion_percent:100,entered:{new_conversation:1,paid:1,active:1}});
    await warm(to,'2027-07-03');expect((await get(to,'2027-07-03')).json.cohort_size).toBe(0);
    const erased=await req('POST','/families/'+b+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:await stamp(b)});
    expect(erased.status).toBe(200);expect((await get()).json).toEqual(r.json);
  });
  it('invalidates on a later stage entry and fences a new family during publication',async()=>{
    const a=await family(40,'2027-07-01T12:00:00.000Z');
    await warm();expect((await get()).json).toMatchObject({cohort_size:1,converted:0});
    await history('late',a,'paid','2027-08-01T12:00:00.000Z');
    expect((await get()).json.summary_status).toBe('unavailable');
    const before=await cells(),tx=statsTx();expect(await stageCohort(tx)).toBe(true);
    await family(41,'2027-07-01T13:00:00.000Z');
    await expect(tx.commit()).rejects.toMatchObject({code:'conflict'});expect(await cells()).toBe(before);
    await warm();expect((await get()).json).toMatchObject({cohort_size:2,converted:1,conversion_percent:50});
  });
  it('uses independent existing cron/job runtime paths, including a family with no history',async()=>{
    await family(50,'2027-01-01T12:00:00.000Z');await family(51,'2027-07-01T12:00:00.000Z');
    const rt=buildRuntime([module]),now=new Date('2027-07-02T03:00:00.000Z');
    expect((await runDaily(env,rt,now)).failed).toEqual([]);expect((await runDaily(env,rt,now)).failed).toEqual([]);
    const jobs=(await env.DB.prepare("SELECT id,type,payload_json FROM jobs WHERE type IN ('reports.dailyStats','reports.firstConversationStats')").all<{id:string;type:string;payload_json:string}>()).results;
    expect(jobs).toHaveLength(2);const job=jobs.find(j=>j.type==='reports.firstConversationStats')!;
    expect(JSON.parse(job.payload_json)).toEqual({first:'2027-01-01',last:'2027-07-01'});
    await runJobBatch(env,rt,job.id,now);expect((await get()).json).toMatchObject({summary_status:'available',cohort_size:1});
    expect((await runEvery5m(env,rt,now)).failed).toEqual([]);expect((await get(from,'2027-07-03')).json).toMatchObject({summary_status:'available',cohort_size:1});
  });
  it('keeps the existing report permission boundary and rejects unknown or repeated basis',async()=>{
    const path='/api'+url()+'&basis=first_conversation';
    for(const role of ['owner','admin','marketing','sales','coordinator','teacher'] as const){
      const r=await call(frt,'GET',path,{role});expect(r.status).toBe(['owner','admin','marketing'].includes(role)?200:403);
    }
    expect((await call(frt,'GET',path)).status).toBe(401);
    expect((await call(frt,'GET',path,{token:'families.read'})).status).toBe(403);
    expect((await call(frt,'GET',path,{token:'reports.read'})).status).toBe(200);
    for(const suffix of ['&basis=unknown','&basis=','&basis=first_conversation&basis=event_date'])expect((await req('GET',url()+suffix,'marketing')).status).toBe(400);
  });
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  it('T10-01-M01: repeated entry into a stage counts the family once',async()=>{
    const a=await family(60,'2027-08-01T12:00:00.000Z');
    await history('repeat1',a,'qualified','2027-08-02T12:00:00.000Z');
    await history('repeat2',a,'trial_booked','2027-08-03T12:00:00.000Z','repeat1','handler:test','qualified');
    await history('repeat3',a,'qualified','2027-08-04T12:00:00.000Z','repeat2','handler:test','trial_booked');
    const f='2027-08-01',t='2027-08-02';await warm(f,t);const r=await get(f,t);expect(r.status).toBe(200);
    expect(r.json).toMatchObject({summary_status:'available',cohort_size:1,converted:0,conversion_percent:0});
    expect(r.json.entered).toEqual({new_conversation:1,qualified:1,trial_booked:1});
  });
  it('T10-01-M02: autumn Cairo cohort includes both repeated hours and the full 25-hour day',async()=>{
    const f='2026-10-29',t='2026-10-30';
    expect(zonedToUtc(f,'00:00',CAIRO_TZ).toISOString()).toBe('2026-10-28T21:00:00.000Z');
    expect(zonedToUtc(t,'00:00',CAIRO_TZ).toISOString()).toBe('2026-10-29T22:00:00.000Z');
    const before=await family(61,'2026-10-28T20:59:59.999Z'),start=await family(62,'2026-10-28T21:00:00.000Z');
    const first=await family(63,'2026-10-29T20:30:00.000Z'),second=await family(64,'2026-10-29T21:30:00.000Z');
    await family(65,'2026-10-29T21:59:59.999Z');const after=await family(66,'2026-10-29T22:00:00.000Z');
    await history('fall-before',before,'offer_sent','2026-10-30T12:00:00.000Z');
    await history('fall-start',start,'qualified','2026-10-30T12:00:00.000Z');
    await history('fall-first',first,'trial_booked','2026-10-30T12:00:00.000Z');
    await history('fall-second',second,'paid','2026-10-30T12:00:00.000Z');
    await history('fall-after',after,'trial_attended','2026-10-30T12:00:00.000Z');
    await warm(f,t);const r=await get(f,t);expect(r.status).toBe(200);
    expect(r.json).toMatchObject({summary_status:'available',cohort_size:4,converted:1,conversion_percent:25});
    expect(r.json.entered).toEqual({new_conversation:4,qualified:1,trial_booked:1,paid:1});
  });
});
