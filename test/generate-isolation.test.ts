import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addDays, cairoToday, weekdayOf } from '../src/shared/time';
import { GENERATE_JOB } from '../src/modules/subscriptions/keys';
import { runDaily } from '../src/worker/cron';
import { runJobBatch } from '../src/worker/jobs';
import { createCard, frt, n, req, resetFamilies } from './support/families-harness';

const now = new Date('2026-11-25T03:00:00.000Z'), day = cairoToday(now);
const ids = ['sub_a', 'sub_b', 'sub_c'];
const trigger = 'fictional_generation_abort';
const drop = () => env.DB.prepare('DROP TRIGGER IF EXISTS '+trigger).run();
beforeEach(async () => { await drop(); await resetFamilies(); await env.DB.prepare(env.TEST_STAGING_SEED.split('\n').filter(l=>!l.startsWith('--')).join('\n')).run(); });
afterEach(async()=>{await drop();});
async function setup() {
  const r = await req('POST', '/teachers', 'admin', { name:'Fake Teacher', gender:'female', subjects:['tajweed'], languages:['ar'], max_weekly_minutes:600, user_id:'u_teacher' });
  expect(r.status).toBe(201); const teacher = r.json.teacher.id;
  for (let w=0;w<7;w++) expect((await req('POST','/teachers/'+teacher+'/availability','admin',{weekday:w,start_local:'16:00',end_local:'23:00'})).status).toBe(201);
  for (const [i,id] of ids.entries()) {
    const f=await createCard('+120255501'+String(40+i));
    const c=await req('POST','/families/'+f.family.id+'/children','admin',{name:'Fake Child'});
    expect(c.status).toBe(201);
    const at=now.toISOString(), time=String(16+i)+':00';
    await env.DB.batch([
      env.DB.prepare("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD',?5,'Africa/Cairo',?6,?6)").bind(id,c.json.children[0].id,f.family.id,teacher,day,at),
      ...[1,4].map((d,j)=>env.DB.prepare("INSERT INTO schedules(id,subscription_id,weekday,start_local,tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'Africa/Cairo',?5,?5)").bind(id+'_'+j,id,weekdayOf(addDays(day,d)),time,at)),
    ]);
  }
  return teacher;
}
async function tick(clock:Date) {
  await runDaily(env,frt,clock);
  const job=await env.DB.prepare("SELECT id FROM jobs WHERE type=?1 AND status IN ('queued','running')").bind(GENERATE_JOB).first<{id:string}>();
  expect(job).not.toBeNull();
  const result=await runJobBatch(env,frt,job!.id,clock);
  return {result,row:await env.DB.prepare('SELECT status,progress,attempts,cursor FROM jobs WHERE id=?1').bind(job!.id).first()};
}
const lessons=(id:string)=>n('SELECT COUNT(*) AS n FROM lessons WHERE subscription_id=?1',id);
const alertKey=(id:string,date:string)=>'lesson_generation_failed:'+id+':'+date;
const alerts=(id:string,date:string)=>n("SELECT COUNT(*) AS n FROM tasks WHERE type_key='system_alert' AND dedupe_key=?1",alertKey(id,date));
async function failSecond(id:string) {
  // Model the tx guard's recognized abort at the second lesson write; the real D1 batch must roll back the first write too.
  await env.DB.prepare("CREATE TRIGGER "+trigger+" BEFORE INSERT ON lessons WHEN NEW.subscription_id='"+id+"' AND EXISTS(SELECT 1 FROM lessons WHERE subscription_id=NEW.subscription_id) BEGIN SELECT RAISE(ABORT,'NOT NULL constraint failed: tx_guards.ok'); END").run();
}

describe('daily generation item isolation',()=>{
  it.each(ids)('rolls back the bad subscription %s without starving its neighbors',async bad=>{
    await setup(); await failSecond(bad);
    const outcome=await tick(now);
    expect(outcome).toEqual({result:'done',row:{status:'done',progress:8,attempts:0,cursor:'sub_c'}});
    for(const id of ids) expect(await lessons(id)).toBe(id===bad?0:4);
    expect(await env.DB.prepare('SELECT lessons_generated_until FROM subscriptions WHERE id=?1').bind(bad).first()).toEqual({lessons_generated_until:null});
    expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity='lessons' AND json_extract(after_json,'$.subscription_id')=?1",bad)).toBe(0);
    expect(await n('SELECT COUNT(*) AS n FROM lesson_conflicts WHERE subscription_id=?1',bad)).toBe(0);
    expect(await alerts(bad,day)).toBe(1);
    const a=await env.DB.prepare('SELECT title,scope,assignee_id FROM tasks WHERE dedupe_key=?1').bind(alertKey(bad,day)).first();
    expect(a).toMatchObject({title:'تعذر توليد الحصص للاشتراك '+bad,scope:'system',assignee_id:'role:admin'});
    expect(await n("SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key LIKE 'job_failed:%'")).toBe(0);
  });
  it('deduplicates by Cairo day, retries the bad item next day and recovers when repaired',async()=>{
    await setup(); await failSecond('sub_b');
    expect((await tick(now)).result).toBe('done');
    expect((await tick(new Date(now.getTime()+300000))).result).toBe('done');
    expect(await alerts('sub_b',day)).toBe(1);
    const tomorrow=new Date(now.getTime()+86400000);
    expect((await tick(tomorrow)).result).toBe('done');
    expect(await alerts('sub_b',cairoToday(tomorrow))).toBe(1);
    expect(await lessons('sub_b')).toBe(0);
    await drop();
    expect((await tick(new Date(tomorrow.getTime()+300000))).result).toBe('done');
    expect(await lessons('sub_b')).toBeGreaterThan(0);
    expect(await alerts('sub_b',cairoToday(tomorrow))).toBe(1);
  });
  it('alerts when a teacher is no longer bookable and leaves the watermark unchanged',async()=>{
    const teacher=await setup();
    await env.DB.prepare('UPDATE teachers SET active=0 WHERE id=?1').bind(teacher).run();
    expect((await tick(now)).result).toBe('done');
    for(const id of ids){expect(await lessons(id)).toBe(0);expect(await alerts(id,day)).toBe(1);}
  });
  it('alerts instead of silently advancing a candidate with no schedules',async()=>{
    await setup();
    await env.DB.prepare("DELETE FROM schedules WHERE subscription_id='sub_b'").run();
    expect((await tick(now)).result).toBe('done');
    expect(await lessons('sub_b')).toBe(0);expect(await alerts('sub_b',day)).toBe(1);
    expect(await env.DB.prepare("SELECT lessons_generated_until FROM subscriptions WHERE id='sub_b'").first()).toEqual({lessons_generated_until:null});
    expect(await lessons('sub_a')).toBe(4);expect(await lessons('sub_c')).toBe(4);
  });
  it('does not convert an unknown infrastructure failure into a successful skip',async()=>{
    await setup();
    await env.DB.prepare("CREATE TRIGGER "+trigger+" BEFORE INSERT ON lessons WHEN NEW.subscription_id='sub_b' BEGIN SELECT RAISE(ABORT,'fictional unexpected failure'); END").run();
    const first=await tick(now);
    expect(first).toEqual({result:'error',row:{status:'running',progress:4,attempts:1,cursor:'sub_a'}});
    expect(await lessons('sub_a')).toBe(4);expect(await lessons('sub_b')).toBe(0);expect(await alerts('sub_b',day)).toBe(0);
    await drop();
    expect((await tick(new Date(now.getTime()+300000))).result).toBe('done');
    for(const id of ids)expect(await lessons(id)).toBe(4);
  });
});
