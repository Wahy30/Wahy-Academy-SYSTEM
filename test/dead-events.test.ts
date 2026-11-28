// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional local D1 fixtures only.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { MAX_EVENT_ATTEMPTS } from '../src/contracts/events';
import { dispatchEvent, outboxAlertKey } from '../src/worker/outbox';
import { buildRuntime } from '../src/worker/registry';
import { ulid } from '../src/shared/ulid';
import { call, count, demo, listener, listenerControl, resetTables, testRuntime } from './support/harness';
import { resetFamilies } from './support/families-harness';
const now=new Date('2026-01-15T12:00:00.000Z'), rt=buildRuntime([demo,listener]), http=testRuntime(), path='/api/system/outbox/dead';
async function event(payload:string,attempts=MAX_EVENT_ATTEMPTS,status='failed',kind:string|null=null,clock=now){
  const id=ulid();await env.DB.prepare("INSERT INTO events(id,name,payload_json,emitted_by,at,updated_at,attempts,status,failure_kind,last_error) VALUES (?1,'family.created',?2,'cron:test',?3,?3,?4,?5,?6,'fake private error')").bind(id,payload,clock.toISOString(),attempts,status,kind).run();return id;
}
const json=()=>JSON.stringify({familyId:ulid(),note:'fake private payload'});
beforeEach(async()=>{await resetTables();await resetFamilies();});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('dead event list is human owner/admin only, bounded and returns fixed codes without raw details; health reports count',async()=>{
  const a=await event(json(),5,'failed','handler_failure'), b=await event('{',5,'failed','invalid_payload'), legacy=await event(json()), retry=await event(json(),4), pending=await event(json(),0,'pending'), done=await event(json(),5,'done');
  const before=await count("SELECT COUNT(*) AS n FROM audit_log");
  expect((await call(http,'GET',path)).status).toBe(401);
  for(const role of ['sales','marketing','coordinator','teacher'] as const)expect((await call(http,'GET',path,{role})).status).toBe(403);
  expect((await call(http,'GET',path,{token:'system.health'})).status).toBe(403);
  const expected=[{id:a,kind:'handler_failure',attempts:5,last_error_code:'handler_failure',created_at:now.toISOString()},{id:b,kind:'invalid_payload',attempts:5,last_error_code:'invalid_payload',created_at:now.toISOString()},{id:legacy,kind:'unknown',attempts:5,last_error_code:'unknown',created_at:now.toISOString()}].sort((x,y)=>x.id.localeCompare(y.id));
  for(const role of ['owner','admin'] as const){const res=await call(http,'GET',path,{role});expect(res.status).toBe(200);expect(await res.json()).toEqual({events:expected,next_cursor:null});}
  expect(await count("SELECT COUNT(*) AS n FROM audit_log")).toBe(before);
  for(let i=0;i<100;i++)await event(json());
  const res=await call(http,'GET',path,{role:'admin'}), page=await res.json<{events:{id:string}[];next_cursor:string}>();
  expect(page.events).toHaveLength(100);expect(page.next_cursor).toBe(page.events[99]!.id);
  const next=await (await call(http,'GET',path+'?after='+page.next_cursor,{role:'admin'})).json<{events:{id:string}[];next_cursor:null}>();
  expect(next.events).toHaveLength(3);expect(next.next_cursor).toBeNull();
  const ids=[...page.events,...next.events].map(e=>e.id);expect(new Set(ids).size).toBe(103);for(const id of [retry,pending,done])expect(ids).not.toContain(id);
  const health=await call(http,'POST','/api/system/health-check',{role:'admin'});expect(health.status).toBe(200);expect(await health.json()).toMatchObject({ok:true,dead_event_count:103});
},120000);

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('reopens a closed same-day alert for a new dead event, keeps count and IDs without raw error text',async()=>{
  listenerControl.alwaysFail=true;
  const a=await event(json(),4), b=await event(json(),4), key=outboxAlertKey('handler_failure',now);
  expect(await dispatchEvent(env,rt,a,now)).toBe('failed');
  const task=()=>env.DB.prepare('SELECT id,status,title FROM tasks WHERE dedupe_key=?1').bind(key).first<{id:string;status:string;title:string}>();
  const first=(await task())!;expect(first.status).toBe('open');expect(first.title.split('\n')).toEqual(['أحداث فشلت نهائيًا: خطأ في المعالجة (1)',a]);
  await env.DB.prepare("UPDATE tasks SET status='done' WHERE id=?1").bind(first.id).run();
  expect(await dispatchEvent(env,rt,b,new Date(now.getTime()+60_000))).toBe('failed');
  expect(await task()).toEqual({id:first.id,status:'open',title:'أحداث فشلت نهائيًا: خطأ في المعالجة (2)\n'+a+'\n'+b});
  expect(await count('SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key=?1',key)).toBe(1);
  expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='tasks' AND entity_id=?1 AND action='reopen'",first.id)).toBe(1);
  expect(await dispatchEvent(env,rt,b,new Date(now.getTime()+120_000))).toBe('skipped');expect((await task())!.title.split('\n').slice(1)).toEqual([a,b]);
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('refuses poison requeue for current and legacy malformed events without changing state or audit',async()=>{
  const current=await event('{',5,'failed','invalid_payload'), legacy=await event('{'), valid=await event(json(),5,'failed','handler_failure');
  const rows=()=>env.DB.prepare('SELECT id,status,attempts,failure_kind,last_error,next_attempt_at FROM events ORDER BY id').all();
  const before=(await rows()).results;
  for(const id of [current,legacy])for(const role of ['owner','admin'] as const){
    const res=await call(http,'POST','/api/system/outbox/'+id+'/requeue',{role});expect(res.status).toBe(409);expect(await res.json()).toEqual({error:{code:'conflict',message:'بيانات الحدث غير صالحة لإعادة التشغيل'}});
    expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='events' AND entity_id=?1 AND action='requeue'",id)).toBe(0);
  }
  expect((await rows()).results).toEqual(before);
  expect((await call(http,'POST','/api/system/outbox/'+valid+'/requeue',{role:'owner'})).status).toBe(200);
});
