// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional local D1 fixtures. No external handlers or providers.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { dispatchEvent, EVENT_LEASE_MS, OUTBOX_BATCH_LIMIT, retryDelayMs, runOutbox } from '../src/worker/outbox';
import { MAX_EVENT_ATTEMPTS } from '../src/contracts/events';
import { buildRuntime } from '../src/worker/registry';
import { ulid } from '../src/shared/ulid';
import { call, count, demo, listener, listenerControl, resetTables, testRuntime } from './support/harness';
import { resetFamilies } from './support/families-harness';
const now=new Date('2026-01-15T12:00:00.000Z'), at=(minutes:number)=>new Date(now.getTime()+minutes*60_000), rt=buildRuntime([demo,listener]);
const state=(id:string)=>env.DB.prepare('SELECT status,attempts,next_attempt_at,failure_kind,locked_until FROM events WHERE id=?1').bind(id).first();
async function event(payload=JSON.stringify({familyId:ulid()}), attempts=0, status='pending', clock=now) {
  const id=ulid();await env.DB.prepare('INSERT INTO events(id,name,payload_json,emitted_by,at,updated_at,attempts,status) VALUES (?1,\'family.created\',?2,\'cron:test\',?3,?3,?4,?5)').bind(id,payload,clock.toISOString(),attempts,status).run();return id;
}
beforeEach(resetTables);
it('backs off on both direct and cron claims, preserves five attempts, and caps delay',async()=>{
  listenerControl.alwaysFail=true;const id=await event();
  expect([1,2,3,4,5,100].map(retryDelayMs)).toEqual([5,10,20,40,60,60].map(m=>m*60_000));
  for(const [i,minutes] of [0,5,15,35,75].entries()){
    const clock=at(minutes);
    if(i>0){const early=new Date(clock.getTime()-1);expect(await dispatchEvent(env,rt,id,early)).toBe('skipped');expect(await runOutbox(env,rt,early)).toEqual({done:0,retry:0,failed:0,skipped:0});}
    expect(await dispatchEvent(env,rt,id,clock)).toBe(i===4?'failed':'retry');
    expect(await state(id)).toEqual({status:'failed',attempts:i+1,next_attempt_at:i===4?null:at([5,15,35,75][i]!).toISOString(),failure_kind:'handler_failure',locked_until:null});
  }
  expect(await dispatchEvent(env,rt,id,at(1000))).toBe('skipped');expect(listenerControl.calls).toBe(5);
});
it('clamps the per-tick limit and counts chained claims inside the same budget',async()=>{
  const chain=buildRuntime([demo,{...listener,def:{...listener.def,emits:['family.created']},handlers:{onCreated:async(event,h)=>{
    h.tx.run('INSERT INTO demo_effects(id,event_id) VALUES (?1,?2)',[ulid(),event.id],{entity:'demo_effects',entityId:event.id,action:'create'});
    if(event.at===now.toISOString())h.tx.emit('family.created',{familyId:ulid()});
  }}}]);
  for(let i=0;i<OUTBOX_BATCH_LIMIT+1;i++)await event();
  await runOutbox(env,chain,now,OUTBOX_BATCH_LIMIT+100);
  expect(await count("SELECT COUNT(*) AS n FROM events WHERE status='done'")).toBe(OUTBOX_BATCH_LIMIT);
  expect(await count('SELECT COUNT(*) AS n FROM demo_effects')).toBe(OUTBOX_BATCH_LIMIT);
  expect(await count("SELECT COUNT(*) AS n FROM events WHERE status='pending'")).toBeGreaterThan(0);
  const before=await count("SELECT COUNT(*) AS n FROM events WHERE status='done'");
  await runOutbox(env,chain,at(5),1);
  expect(await count("SELECT COUNT(*) AS n FROM events WHERE status='done'")).toBe(before+1);
});
it('creates one audited daily alert per fixed failure kind with all dead event IDs and no raw error or payload',async()=>{
  listenerControl.alwaysFail=true;
  const a=await event(undefined,4,'failed'),b=await event(undefined,4,'failed'),bad=await event('{',4,'failed');
  expect(await runOutbox(env,rt,now)).toEqual({done:0,retry:0,failed:3,skipped:0});
  for(const id of [a,b,bad])expect(await state(id)).toMatchObject({status:'failed',attempts:5,next_attempt_at:null});
  const keys=async()=> (await env.DB.prepare("SELECT dedupe_key,title FROM tasks WHERE type_key='system_alert' ORDER BY dedupe_key").all<{dedupe_key:string;title:string}>()).results;
  expect((await keys()).map(x=>x.dedupe_key)).toEqual(['event_failed:handler_failure:2026-01-15','event_failed:invalid_payload:2026-01-15']);
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  const firstDay=await keys();
  expect(firstDay[0]!.title.split('\n').slice(1).sort()).toEqual([a,b].sort());
  expect(firstDay[1]!.title.split('\n').slice(1)).toEqual([bad]);
  // Titles carry event ULIDs only (system ids, no personal data); raw error text and payload JSON stay out.
  for(const row of firstDay)expect(row.title).not.toMatch(/boom|\{/);
  expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='tasks' AND action='append_event' AND entity_id=(SELECT id FROM tasks WHERE dedupe_key='event_failed:handler_failure:2026-01-15')")).toBe(1);
  // A previously dead event can be re-queued and fail again on the same day; its ID must not be appended twice.
  await env.DB.prepare("UPDATE events SET attempts=4 WHERE id=?1").bind(a).run();
  expect(await dispatchEvent(env,rt,a,at(5))).toBe('failed');
  expect(await keys()).toEqual(firstDay);
  expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='tasks' AND action='append_event' AND entity_id=(SELECT id FROM tasks WHERE dedupe_key='event_failed:handler_failure:2026-01-15')")).toBe(1);
  const tomorrow=await event(undefined,4,'failed',at(1440));expect(await runOutbox(env,rt,at(1440))).toMatchObject({failed:1});
  expect((await keys()).find(x=>x.dedupe_key==='event_failed:handler_failure:2026-01-16')!.title.split('\n').slice(1)).toEqual([tomorrow]);
  expect((await keys()).find(x=>x.dedupe_key==='event_failed:handler_failure:2026-01-15')!.title).toBe(firstDay[0]!.title);
  expect((await keys()).map(x=>x.dedupe_key)).toEqual(['event_failed:handler_failure:2026-01-15','event_failed:handler_failure:2026-01-16','event_failed:invalid_payload:2026-01-15']);
  expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='tasks' AND action='create' AND entity_id IN (SELECT id FROM tasks WHERE type_key='system_alert')")).toBe(3);
});
it('owner and admin can requeue only exhausted events, atomically audited, keeping completed handler marks',async()=>{
  await resetFamilies();const http=testRuntime(),id=await event(undefined,MAX_EVENT_ATTEMPTS,'failed'),adminId=await event(undefined,MAX_EVENT_ATTEMPTS,'failed'),pending=await event(),retry=await event(undefined,1,'failed');
  await env.DB.prepare("INSERT INTO event_handlers_done(event_id,handler,at) VALUES (?1,'listener.onCreated',?2)").bind(id,now.toISOString()).run();
  await env.DB.prepare('INSERT INTO demo_effects(id,event_id) VALUES (?1,?2)').bind(ulid(),id).run();
  const path=(x:string)=>'/api/system/outbox/'+x+'/requeue';
  for(const role of ['sales','marketing','coordinator','teacher'] as const)expect((await call(http,'POST',path(id),{role})).status).toBe(403);
  expect((await call(http,'POST',path(id),{token:'system.health'})).status).toBe(403);
  expect((await call(http,'POST',path(id))).status).toBe(401);
  for(const x of [pending,retry])expect((await call(http,'POST',path(x),{role:'owner'})).status).toBe(409);
  expect((await call(http,'POST',path(ulid()),{role:'owner'})).status).toBe(404);
  expect(await state(id)).toMatchObject({status:'failed',attempts:5});
  expect((await call(http,'POST',path(id),{role:'owner'})).status).toBe(200);
  expect((await call(http,'POST',path(adminId),{role:'admin'})).status).toBe(200);
  expect((await call(http,'POST',path(id),{role:'admin'})).status).toBe(409);
  expect(await state(id)).toEqual({status:'pending',attempts:0,next_attempt_at:null,failure_kind:null,locked_until:null});
  expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='events' AND action='requeue' AND entity_id=?1 AND actor='user:u_owner'",id)).toBe(1);
  expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='events' AND action='requeue' AND entity_id=?1 AND actor='user:u_admin'",adminId)).toBe(1);
  expect(await dispatchEvent(env,rt,id,now)).toBe('done');
  expect(await count('SELECT COUNT(*) AS n FROM demo_effects WHERE event_id=?1',id)).toBe(1);expect(listenerControl.calls).toBe(0);
});
it('an expired runner cannot overwrite a newer completed event',async()=>{
  const id=await event();let enter!:()=>void,release!:()=>void,calls=0;
  const started=new Promise<void>(r=>{enter=r;}),gate=new Promise<void>(r=>{release=r;});
  const local=buildRuntime([demo,{...listener,handlers:{onCreated:async(event,h)=>{
    if(++calls===1){enter();await gate;throw Error('fictional old failure');}
    h.tx.run('INSERT INTO demo_effects(id,event_id) VALUES (?1,?2)',[ulid(),event.id],{entity:'demo_effects',entityId:event.id,action:'create'});
  }}}]);
  const first=dispatchEvent(env,local,id,now);
  try{await Promise.race([started,first.then(()=>{throw Error('handler not entered');})]);expect(await dispatchEvent(env,local,id,new Date(now.getTime()+EVENT_LEASE_MS+1))).toBe('done');}
  finally{release();}
  expect(await first).toBe('skipped');expect(await state(id)).toMatchObject({status:'done',attempts:0,next_attempt_at:null});
  expect(await count('SELECT COUNT(*) AS n FROM demo_effects WHERE event_id=?1',id)).toBe(1);
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('rejects invalid batch limits without claiming events and caps large positive integers',async()=>{
  const id=await event();const before=await state(id);
  for(const limit of [1.5,NaN,Infinity,0,-1,Number.MAX_SAFE_INTEGER+1])await expect(runOutbox(env,rt,now,limit)).rejects.toThrow('outbox limit must be a positive safe integer');
  expect(await state(id)).toEqual(before);expect(listenerControl.calls).toBe(0);
  for(let i=0;i<OUTBOX_BATCH_LIMIT;i++)await event();
  expect(await runOutbox(env,rt,now,1e9)).toEqual({done:OUTBOX_BATCH_LIMIT,retry:0,failed:0,skipped:0});
  expect(await count("SELECT COUNT(*) AS n FROM events WHERE status='pending'")).toBe(1);
});
