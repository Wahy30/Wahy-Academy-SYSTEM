import { env } from 'cloudflare:test';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { addDays, cairoToday, weekdayOf } from '../src/shared/time';
import { GENERATE_JOB } from '../src/modules/subscriptions/keys';
import { CRON_DAILY, handleScheduled } from '../src/worker/cron';
import { JOB_LEASE_MS, runJobBatch } from '../src/worker/jobs';
import { createCard, frt, n, req, resetFamilies } from './support/families-harness';

const trigger='test_dst_generation_poison', sub='sub_dst_poison';
const drop=()=>env.DB.exec('DROP TRIGGER IF EXISTS '+trigger);
beforeEach(async()=>{
  await drop();await resetFamilies();
  await env.DB.prepare(env.TEST_STAGING_SEED.split('\n').filter(l=>!l.startsWith('--')).join('\n')).run();
  for(const table of ['jobs','tasks','lessons','lesson_conflicts'])expect(await n('SELECT COUNT(*) AS n FROM '+table)).toBe(0);
});
afterEach(async()=>{await drop();});

// Independent Intl oracle: do not derive the expected alert key from the production helper.
const format=new Intl.DateTimeFormat('en-US',{timeZone:'Africa/Cairo',calendar:'gregory',numberingSystem:'latn',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function cairoParts(at:Date){
  const parts=format.formatToParts(at), get=(type:string)=>parts.find(p=>p.type===type)!.value;
  return {date:get('year')+'-'+get('month')+'-'+get('day'),time:get('hour')+':'+get('minute')};
}
async function setup(at:Date){
  const t=await req('POST','/teachers','admin',{name:'Fake Teacher',gender:'female',subjects:['tajweed'],languages:['ar'],max_weekly_minutes:600,user_id:'u_teacher'});
  expect(t.status).toBe(201);const teacher=t.json.teacher.id;
  for(let w=0;w<7;w++)expect((await req('POST','/teachers/'+teacher+'/availability','admin',{weekday:w,start_local:'16:00',end_local:'23:00'})).status).toBe(201);
  const f=await createCard('+12025550184');
  const c=await req('POST','/families/'+f.family.id+'/children','admin',{name:'Fake Child'});
  expect(c.status).toBe(201);
  const stamp=at.toISOString(), day=cairoParts(at).date;
  await env.DB.batch([
    env.DB.prepare("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD',?5,'Africa/Cairo',?6,?6)").bind(sub,c.json.children[0].id,f.family.id,teacher,day,stamp),
    ...[1,4].map((d,j)=>env.DB.prepare("INSERT INTO schedules(id,subscription_id,weekday,start_local,tz,created_at,updated_at) VALUES(?1,?2,?3,'19:00','Africa/Cairo',?4,?4)").bind(sub+'_'+j,sub,weekdayOf(addDays(day,d)),stamp)),
  ]);
  // Same real D1 poison-trigger pattern as subscriptions-review.test.ts:759.
  await env.DB.exec("CREATE TRIGGER "+trigger+" BEFORE INSERT ON lessons WHEN NEW.subscription_id='"+sub+"' BEGIN SELECT RAISE(ABORT,'fake generation failure'); END");
}
async function failJob(at:Date){
  await handleScheduled(CRON_DAILY,env,frt,at);
  const jobs=await env.DB.prepare("SELECT id FROM jobs WHERE type=?1 AND status='queued'").bind(GENERATE_JOB).all<{id:string}>();
  expect(jobs.results).toHaveLength(1);const id=jobs.results[0]!.id;
  expect(await runJobBatch(env,frt,id,at)).toBe('advanced');
  expect(await env.DB.prepare('SELECT status,cursor,progress,attempts FROM jobs WHERE id=?1').bind(id).first()).toEqual({status:'running',cursor:sub,progress:0,attempts:0});
  const next=new Date(at.getTime()+JOB_LEASE_MS);
  expect(await runJobBatch(env,frt,id,next)).toBe('done');
  expect(await n('SELECT COUNT(*) AS n FROM lessons WHERE subscription_id=?1',sub)).toBe(0);
  expect(await n('SELECT COUNT(*) AS n FROM lesson_conflicts WHERE subscription_id=?1',sub)).toBe(0);
  expect(await env.DB.prepare('SELECT lessons_generated_until FROM subscriptions WHERE id=?1').bind(sub).first()).toEqual({lessons_generated_until:null});
  return id;
}
const alerts=async()=> (await env.DB.prepare("SELECT dedupe_key,title,scope,type_key FROM tasks WHERE dedupe_key LIKE 'job_item_failed:%' ORDER BY dedupe_key").all()).results;

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it.each([
  {name:'April spring transition',instants:['2026-04-23T21:20:00Z','2026-04-23T21:30:00Z','2026-04-23T22:30:00Z','2026-04-23T22:40:00Z'],times:['23:20','23:30','01:30','01:40']},
  {name:'October fall transition (repeated local hour)',instants:['2026-10-29T20:30:00Z','2026-10-29T21:30:00Z','2026-10-29T22:30:00Z','2026-10-29T22:40:00Z'],times:['23:30','23:30','00:30','00:40']},
  // A summer midnight also distinguishes real DST from a fixed UTC+2 calculation.
  {name:'first summer midnight after April transition',instants:['2026-04-24T20:30:00Z','2026-04-24T20:40:00Z','2026-04-24T21:30:00Z','2026-04-24T21:40:00Z'],times:['23:30','23:40','00:30','00:40']},
])('$name: two independent failures per Cairo day yield one alert per day',async({instants,times})=>{
  const clocks=instants.map(t=>new Date(t)), local=clocks.map(cairoParts), dates=local.map(p=>p.date);
  expect(local.map(p=>p.time)).toEqual(times); // verify the runtime timezone data sees the DST boundary
  expect(dates).toEqual([dates[0],dates[0],dates[2],dates[2]]);
  expect(dates[2]).toBe(addDays(dates[0]!,1));
  await setup(clocks[0]!);
  const seen=new Set<string>(), jobs=new Set<string>();
  for(const [i,at] of clocks.entries()){
    const date=dates[i]!;
    expect(cairoToday(at)).toBe(date);
    const job=await failJob(at);
    expect(jobs.has(job)).toBe(false);jobs.add(job);
    seen.add(date);
    expect(await alerts()).toEqual([...seen].sort().map(d=>({dedupe_key:'job_item_failed:'+d+':'+sub,title:'تعذر توليد حصص اشتراك، راجع الاشتراك '+sub,scope:'system',type_key:'system_alert'})));
  }
  expect(jobs.size).toBe(4);expect(await alerts()).toHaveLength(2);
},120000);
