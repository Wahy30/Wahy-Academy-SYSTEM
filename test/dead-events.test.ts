// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional local D1 fixtures only.
import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { MAX_EVENT_ATTEMPTS } from '../src/contracts/events';
import { dispatchEvent, outboxAlertKey } from '../src/worker/outbox';
import { buildRuntime } from '../src/worker/registry';
import { createApp } from '../src/worker/app';
import { ulid } from '../src/shared/ulid';
import { call, count, demo, fakeResolver, listener, listenerControl, ORIGIN, resetTables, testRuntime } from './support/harness';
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
    const res=await call(http,'POST','/api/system/outbox/'+id+'/requeue',{role});expect(res.status).toBe(409);expect(await res.json()).toMatchObject({error:{code:'conflict',message:'بيانات الحدث غير صالحة لإعادة التشغيل'}});
    expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='events' AND entity_id=?1 AND action='requeue'",id)).toBe(0);
  }
  expect((await rows()).results).toEqual(before);
  expect((await call(http,'POST','/api/system/outbox/'+valid+'/requeue',{role:'owner'})).status).toBe(200);
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('requeue clears expired locks, rejects live locks without audit, and uses the injected clock',async()=>{
  const expired=await event(json(),5,'failed','handler_failure'), boundary=await event(json(),5,'failed','handler_failure'), live=await event(json(),5,'failed','handler_failure');
  const lock=async(id:string,ms:number)=>env.DB.prepare('UPDATE events SET locked_until=?2 WHERE id=?1').bind(id,new Date(now.getTime()+ms).toISOString()).run();
  await lock(expired,-60_000);await lock(boundary,0);await lock(live,60_000);
  const app=createApp(http,{resolvePrincipal:fakeResolver,now:()=>now});
  const requeue=async(id:string,role:'owner'|'admin')=>{
    const execution=createExecutionContext();
    const res=await app.fetch(new Request(ORIGIN+'/api/system/outbox/'+id+'/requeue',{method:'POST',headers:{Origin:ORIGIN,'x-test-role':role}}),env,execution);
    await waitOnExecutionContext(execution);return res;
  };
  const row=(id:string)=>env.DB.prepare('SELECT status,attempts,locked_until,next_attempt_at,failure_kind,last_error,updated_at FROM events WHERE id=?1').bind(id).first();
  const before=await row(live), auditBefore=await count('SELECT COUNT(*) AS n FROM audit_log');
  for(const role of ['owner','admin'] as const){
    const res=await requeue(live,role);expect(res.status).toBe(409);
    // الرسالة بقت نص عربي مفهوم من السبب؛ النص التقني فضل للسجلات بس.
    expect(await res.json()).toMatchObject({error:{code:'conflict',reason:'worker_locked',message:expect.stringContaining('عملية تانية شغالة')}});
  }
  expect(await row(live)).toEqual(before);expect(await count('SELECT COUNT(*) AS n FROM audit_log')).toBe(auditBefore);
  for(const [id,role] of [[expired,'owner'],[boundary,'admin']] as const){
    const res=await requeue(id,role);expect(res.status).toBe(200);expect(await res.json()).toEqual({ok:true});
    expect(await row(id)).toEqual({status:'pending',attempts:0,locked_until:null,next_attempt_at:null,failure_kind:null,last_error:null,updated_at:now.toISOString()});
    expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='events' AND entity_id=?1 AND action='requeue' AND actor=?2",id,'user:u_'+role)).toBe(1);
  }
  expect(await count('SELECT COUNT(*) AS n FROM audit_log')).toBe(auditBefore+2);
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('dead list and health count agree before and after real requeues and dispatch outcomes',async()=>{
  const resolved=await event(json(),MAX_EVENT_ATTEMPTS-1,'failed'), retried=await event(json(),MAX_EVENT_ATTEMPTS-1,'failed');
  const poison=await event('{',MAX_EVENT_ATTEMPTS-1,'failed'), legacy=await event(json());
  const waiting=await event(json(),0,'pending'), done=await event(json(),0,'pending');
  listenerControl.alwaysFail=true;
  for(const id of [resolved,retried,poison])expect(await dispatchEvent(env,rt,id,now)).toBe('failed');
  expect(await dispatchEvent(env,rt,waiting,now)).toBe('retry');
  listenerControl.alwaysFail=false;
  expect(await dispatchEvent(env,rt,done,now)).toBe('done');
  const check=async(expected:string[])=>{
    const list=await call(http,'GET',path,{role:'admin'});expect(list.status).toBe(200);
    const page=await list.json<{events:{id:string}[];next_cursor:string|null}>();expect(page.next_cursor).toBeNull();
    expect(page.events.map(e=>e.id).sort()).toEqual([...expected].sort());
    const health=await call(http,'POST','/api/system/health-check',{role:'admin'});expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ok:true,dead_event_count:page.events.length});
  };
  await check([resolved,retried,poison,legacy]);
  const requeue=async(id:string)=>{
    const res=await call(http,'POST','/api/system/outbox/'+id+'/requeue',{role:'owner'});expect(res.status).toBe(200);
    expect(await env.DB.prepare('SELECT status,attempts FROM events WHERE id=?1').bind(id).first()).toEqual({status:'pending',attempts:0});
  };
  await requeue(resolved);await check([retried,poison,legacy]);
  expect(await dispatchEvent(env,rt,resolved,new Date())).toBe('done');await check([retried,poison,legacy]);
  await requeue(retried);await check([poison,legacy]);
  listenerControl.alwaysFail=true;
  expect(await dispatchEvent(env,rt,retried,new Date())).toBe('retry');
  expect(await env.DB.prepare('SELECT status,attempts FROM events WHERE id=?1').bind(retried).first()).toEqual({status:'failed',attempts:1});
  await check([poison,legacy]);
},120000);
