// Regression coverage for the existing cron-resilience-2 fallback; fictional fixtures only.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addDays, cairoToday, weekdayOf } from '../src/shared/time';
import { GENERATE_JOB } from '../src/modules/subscriptions/keys';
import { SUBSCRIPTION_UNCHANGED_SQL } from '../src/modules/subscriptions/queries';
import { CRON_DAILY, handleScheduled } from '../src/worker/cron';
import { JOB_LEASE_MS, runJobBatch } from '../src/worker/jobs';
import { isGuardViolation } from '../src/worker/tx';
import { createCard, frt, n, req, resetFamilies } from './support/families-harness';

const clock = new Date('2026-11-25T03:00:00.000Z'), day = cairoToday(clock);
const ids = ['sub_iso_a', 'sub_iso_b', 'sub_iso_c'] as const;
type SubId = typeof ids[number];
const trigger = 'test_isolation_second_insert';
const drop = () => env.DB.exec('DROP TRIGGER IF EXISTS '+trigger);
const advance = (at:Date, ticks=1) => new Date(at.getTime()+ticks*JOB_LEASE_MS);
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// The shared harness intentionally preserves append-only audit_log; compare each test's own delta.
const lessonAuditCount=(id:SubId)=>n("SELECT COUNT(*) AS n FROM audit_log WHERE entity='lessons' AND json_extract(after_json,'$.subscription_id')=?1",id);
const auditBefore=new Map<SubId,number>();
beforeEach(async()=>{
  await drop(); await resetFamilies();
  await env.DB.prepare(env.TEST_STAGING_SEED.split('\n').filter(l=>!l.startsWith('--')).join('\n')).run();
  for(const table of ['tasks','lessons','lesson_conflicts','jobs']) expect(await n('SELECT COUNT(*) AS n FROM '+table)).toBe(0);
  auditBefore.clear();
  for(const id of ids) auditBefore.set(id,await lessonAuditCount(id));
});
afterEach(async()=>{await drop();});

// Same fixture pattern as subscriptions-review.test.ts (raw schedules before any generation).
async function setup() {
  const t=await req('POST','/teachers','admin',{name:'Fake Teacher',gender:'female',subjects:['tajweed'],languages:['ar'],max_weekly_minutes:600,user_id:'u_teacher'});
  expect(t.status).toBe(201);
  const teacher=t.json.teacher.id;
  for(let w=0;w<7;w++) expect((await req('POST','/teachers/'+teacher+'/availability','admin',{weekday:w,start_local:'16:00',end_local:'23:00'})).status).toBe(201);
  for(const [i,id] of ids.entries()){
    const f=await createCard('+120255501'+String(40+i));
    const c=await req('POST','/families/'+f.family.id+'/children','admin',{name:'Fake Child'});
    expect(c.status).toBe(201);
    const at=clock.toISOString(), time=String(17+i)+':00';
    await env.DB.batch([
      env.DB.prepare("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD',?5,'Africa/Cairo',?6,?6)").bind(id,c.json.children[0].id,f.family.id,teacher,day,at),
      ...[1,4].map((d,j)=>env.DB.prepare("INSERT INTO schedules(id,subscription_id,weekday,start_local,tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'Africa/Cairo',?5,?5)").bind(id+'_'+j,id,weekdayOf(addDays(day,d)),time,at)),
    ]);
  }
}
const lessons=(id:SubId)=>n('SELECT COUNT(*) AS n FROM lessons WHERE subscription_id=?1',id);
const conflicts=(id:SubId)=>n('SELECT COUNT(*) AS n FROM lesson_conflicts WHERE subscription_id=?1',id);
const watermark=(id:SubId)=>env.DB.prepare('SELECT lessons_generated_until FROM subscriptions WHERE id=?1').bind(id).first();
const jobRow=(id:string)=>env.DB.prepare('SELECT status,cursor,progress,attempts FROM jobs WHERE id=?1').bind(id).first();
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
const key=(date:string,id:SubId)=>'job_item_failed:'+date+':'+id;
const alerts=(date:string,id:SubId)=>n("SELECT COUNT(*) AS n FROM tasks WHERE scope='system' AND type_key='system_alert' AND dedupe_key=?1",key(date,id));
const allAlerts=()=>n("SELECT COUNT(*) AS n FROM tasks WHERE type_key='system_alert' AND dedupe_key LIKE 'job_item_failed:%'");
async function daily(at:Date){
  await handleScheduled(CRON_DAILY,env,frt,at);
  const rows=await env.DB.prepare("SELECT id FROM jobs WHERE type=?1 AND status IN ('queued','running')").bind(GENERATE_JOB).all<{id:string}>();
  expect(rows.results.length).toBeLessThanOrEqual(1);
  return rows.results[0]?.id??null;
}
async function enqueue(at:Date){
  const id=await daily(at); expect(id).not.toBeNull(); return id!;
}
async function drain(job:string,at:Date,db=env.DB){
  for(let tick=0;tick<8;tick++){
    const result=await runJobBatch({...env,DB:db},frt,job,advance(at,tick));
    if(result==='done')return;
    expect(result).toBe('advanced');
  }
  throw new Error('generation job did not finish within eight ticks');
}
async function poison(id:SubId){
  // Fail after one insert within the same D1 transaction, proving that partial writes roll back.
  await env.DB.exec("CREATE TRIGGER "+trigger+" BEFORE INSERT ON lessons WHEN NEW.subscription_id='"+id+"' AND EXISTS(SELECT 1 FROM lessons WHERE subscription_id=NEW.subscription_id) BEGIN SELECT RAISE(ABORT,'fake second lesson insert failure'); END");
}

// Reuse the stale-read modelling pattern in subscriptions-review.test.ts: real D1 batch, only
// the timing of a competing version update is modelled. No mock of the job or Tx error.
function persistentGuardRace(id:SubId,at:Date){
  const real=env.DB, proxy=Object.create(real) as D1Database, marked=new WeakSet<object>();
  let races=0, guardAborts=0;
  proxy.prepare=(sql:string)=>{
    const stmt=real.prepare(sql);
    if(sql.includes('INSERT INTO tx_guards')&&sql.includes(SUBSCRIPTION_UNCHANGED_SQL)){
      const bind=stmt.bind.bind(stmt);
      stmt.bind=(...args:unknown[])=>{
        const bound=bind(...args);
        if(args[0]===id)marked.add(bound);
        return bound;
      };
    }
    return stmt;
  };
  proxy.batch=async stmts=>{
    const racing=stmts.some(s=>marked.has(s));
    if(racing){
      const stamp=new Date(at.getTime()+(++races)*1000).toISOString();
      await real.prepare('UPDATE subscriptions SET updated_at=?2 WHERE id=?1').bind(id,stamp).run();
    }
    try{return await real.batch(stmts);}catch(e){
      if(racing&&isGuardViolation(e))guardAborts++;
      throw e;
    }
  };
  return {db:proxy,observed:()=>({races,guardAborts})};
}
async function assertIsolated(job:string,bad:SubId){
  expect(await jobRow(job)).toEqual({status:'done',cursor:ids[2],progress:8,attempts:0});
  for(const id of ids){
    expect(await lessons(id)).toBe(id===bad?0:4);
    expect(await conflicts(id)).toBe(0);
    expect(await alerts(day,id)).toBe(id===bad?1:0);
  }
  expect(await watermark(bad)).toEqual({lessons_generated_until:null});
  expect((await lessonAuditCount(bad))-auditBefore.get(bad)!).toBe(0);
  expect(await env.DB.prepare('SELECT title FROM tasks WHERE dedupe_key=?1').bind(key(day,bad)).first()).toEqual({title:'تعذر توليد حصص اشتراك، راجع الاشتراك '+bad});
  expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key=?1",'job_failed:'+job)).toBe(0);
}

describe('existing generation isolation: position, guard and daily replay',()=>{
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  it.each(ids)('isolates a second-insert abort at ordered candidate %s',async bad=>{
    await setup(); await poison(bad);
    const job=await enqueue(clock);
    await drain(job,clock); await assertIsolated(job,bad);
    expect(await runJobBatch(env,frt,job,advance(clock,9))).toBe('skipped');
    expect(await allAlerts()).toBe(1);
  },120000);

  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  it.each(ids)('isolates a persistent optimistic guard abort at ordered candidate %s',async bad=>{
    await setup();
    const job=await enqueue(clock), race=persistentGuardRace(bad,clock);
    await drain(job,clock,race.db);
    const observed=race.observed();
    expect(observed.guardAborts).toBeGreaterThanOrEqual(2); // whole page and isolated candidate
    expect(observed.guardAborts).toBe(observed.races);
    // TxImpl maps this real tx_guards NOT NULL failure to the reload conflict.
    await assertIsolated(job,bad);
  },120000);

  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  it('repeated ticks of one job do not duplicate its alert; next Cairo day gets a new key',async()=>{
    await setup(); await poison(ids[1]);
    const first=await enqueue(clock);
    expect(await daily(advance(clock))).toBe(first); // repeated daily hook while queued
    await drain(first,advance(clock)); await assertIsolated(first,ids[1]);
    expect(await runJobBatch(env,frt,first,advance(clock,9))).toBe('skipped');
    expect(await allAlerts()).toBe(1);
    const tomorrow=new Date(clock.getTime()+86400000);
    expect(cairoToday(tomorrow)).toBe(addDays(day,1));
    const second=await enqueue(tomorrow);
    expect(second).not.toBe(first);
    await drain(second,tomorrow);
    expect(await lessons(ids[1])).toBe(0);
    expect(await alerts(day,ids[1])).toBe(1);expect(await alerts(cairoToday(tomorrow),ids[1])).toBe(1);
    expect(await allAlerts()).toBe(2);
    expect(await runJobBatch(env,frt,second,advance(tomorrow,9))).toBe('skipped');
    expect(await allAlerts()).toBe(2);
  },120000);

  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Repeated daily hooks may enqueue different jobs, but alerts deduplicate by Cairo date.
  it('does not duplicate an item alert when the daily hook itself repeats after completion on the same Cairo day',async()=>{
    await setup(); await poison(ids[1]);
    const first=await enqueue(clock); await drain(first,clock);
    expect(await allAlerts()).toBe(1);
    const repeatAt=advance(clock,10);
    expect(cairoToday(repeatAt)).toBe(day);
    const repeat=await enqueue(repeatAt);
    expect(repeat).not.toBe(first);
    await drain(repeat,repeatAt);
    expect(await alerts(day,ids[1])).toBe(1);
    expect(await allAlerts()).toBe(1);
  },120000);

  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Engineer decision: no live schedules means there is nothing to generate, not an error.
  it('a subscription with no live schedules generates nothing and raises no alert (intended)',async()=>{
    await setup();const bad=ids[1];
    await env.DB.prepare('DELETE FROM schedules WHERE subscription_id=?1').bind(bad).run();
    expect(await n('SELECT COUNT(*) AS n FROM schedules WHERE subscription_id=?1 AND deleted_at IS NULL',bad)).toBe(0);
    expect(await watermark(bad)).toEqual({lessons_generated_until:null});
    const job=await enqueue(clock);await drain(job,clock);
    expect(await lessons(ids[0])).toBe(4);expect(await lessons(ids[2])).toBe(4);
    expect(await lessons(bad)).toBe(0);
    expect(await conflicts(bad)).toBe(0);expect(await alerts(day,bad)).toBe(0);
    expect(await allAlerts()).toBe(0);
    expect(await jobRow(job)).toMatchObject({status:'done',cursor:ids[2],progress:8,attempts:0});
  },120000);
});
