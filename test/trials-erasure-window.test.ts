// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// T3: fictional historical trial, real family/trial routes, isolated delayed-outbox fixture.
import { env } from 'cloudflare:test';
import { beforeAll,expect,it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { runOutbox } from '../src/worker/outbox';
import { createCard,frt,n,req,resetFamilies } from './support/families-harness';

const plan='Fake erasure window report plan';
type ReadResult=Awaited<ReturnType<typeof req>>;
let pendingDetail:ReadResult,pendingList:ReadResult;

// The normal harness awaits waitUntil. Defer only the test request's outbox claim, not its commit.
// Reuse the Object.create D1 seam from auth-version.test.ts; no trigger or production handler changes.
function deferredDispatch(){
  const real=env.DB,db=Object.create(real) as D1Database;let claims=0;
  db.batch=real.batch.bind(real);
  db.prepare=(sql:string)=>{
    const stmt=real.prepare(sql);
    if(!sql.startsWith('UPDATE events SET locked_until = ?2, updated_at = ?3'))return stmt;
    return Object.assign(Object.create(stmt),{bind:(...args:unknown[])=>{
      const bound=stmt.bind(...args);
      return Object.assign(Object.create(bound),{first:async()=>{claims++;return null;}});
    }});
  };
  return {db,claims:()=>claims};
}

beforeAll(async()=>{
  await resetFamilies();
  // Same fictional row fixture pattern as notification-foundation.test.ts:27–34,129–133.
  const f=(await createCard('+12125550180')).family.id,c=ulid(),t=ulid(),teacher=ulid(),at=new Date(Date.now()-86400000).toISOString();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake Teacher','male',600,?2,?2)").bind(teacher,at),
    env.DB.prepare("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)").bind(c,f,at),
    env.DB.prepare("INSERT INTO trials(id,child_id,family_id,teacher_id,starts_at,duration_min,status,report_level,report_plan,report_lessons_per_week,report_submitted_at,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,30,'attended','beginner',?6,2,?5,?5,?5)").bind(t,c,f,teacher,at,plan),
  ]);
  const detail=()=>req('GET','/trials/'+t,'admin'),list=()=>req('GET','/trials?family_id='+f,'admin');
  const family=()=>env.DB.prepare('SELECT anonymized_at,updated_at FROM families WHERE id=?1').bind(f).first<{anonymized_at:string|null;updated_at:string}>();
  const trial=()=>env.DB.prepare('SELECT status,report_plan FROM trials WHERE id=?1').bind(t).first<{status:string;report_plan:string|null}>();
  const event=()=>env.DB.prepare("SELECT id,status,attempts,locked_until FROM events WHERE name='family.anonymized' AND json_extract(payload_json,'$.familyId')=?1").bind(f).first<{id:string;status:string;attempts:number;locked_until:string|null}>();
  const before=await detail(),beforeList=await list(),original=await family();
  expect(before.status).toBe(200);expect(before.json.trial.report.plan).toBe(plan);
  expect(beforeList.status).toBe(200);expect(beforeList.json.trials).toHaveLength(1);
  expect(beforeList.json.trials[0]).toMatchObject({id:t,report:{plan}});
  expect(original).toMatchObject({anonymized_at:null});
  const delayed=deferredDispatch();
  const erased=await req('POST','/families/'+f+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:original!.updated_at},{DB:delayed.db});
  expect(erased.status).toBe(200);expect(erased.json).toMatchObject({ok:true,family_id:f});
  expect(await family()).toMatchObject({anonymized_at:expect.any(String)});
  expect(delayed.claims()).toBe(1);
  const queued=await event();expect(queued).toMatchObject({status:'pending',attempts:0,locked_until:null});
  const handled=()=>n("SELECT COUNT(*) AS n FROM event_handlers_done WHERE event_id=?1 AND handler='trials.onFamilyAnonymized'",queued!.id);
  expect(await handled()).toBe(0);expect(await trial()).toMatchObject({status:'attended'});
  // Capture both actual HTTP projections before the real handler runs.
  pendingDetail=await detail();pendingList=await list();
  expect([200,404]).toContain(pendingDetail.status);
  if(pendingDetail.status===200)expect(pendingDetail.json.trial.id).toBe(t);
  expect(pendingList.status).toBe(200);expect(Array.isArray(pendingList.json.trials)).toBe(true);
  expect(await handled()).toBe(0);expect(await event()).toEqual(queued);
  // Normal recovery is a positive control; the read fence must not replace cleanup.
  await runOutbox(env,frt,new Date());
  expect(await event()).toMatchObject({status:'done'});expect(await handled()).toBe(1);
  const cleaned=await trial();expect(cleaned?.status).toBe('attended');expect([null,'[REDACTED]']).toContain(cleaned?.report_plan);
  const after=await detail(),afterList=await list();
  expect([200,404]).toContain(after.status);expect(afterList.status).toBe(200);
  expect(JSON.stringify(after.json).includes(plan)).toBe(false);expect(JSON.stringify(afterList.json).includes(plan)).toBe(false);
},120000);

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
const hidden={level_key:'beginner',plan:null,lessons_per_week:2,submitted_at:expect.any(String)};
it('erasure acknowledgement must hide the historical plan in trial detail before outbox cleanup',()=>{
  expect(JSON.stringify(pendingDetail.json).includes(plan)).toBe(false);
  expect(pendingDetail.status).toBe(200);expect(pendingDetail.json.trial).toMatchObject({status:'attended',report:hidden});
});
it('erasure acknowledgement must hide the historical plan in trial list before outbox cleanup',()=>{
  expect(JSON.stringify(pendingList.json).includes(plan)).toBe(false);
  expect(pendingList.json.trials).toHaveLength(1);expect(pendingList.json.trials[0]).toMatchObject({status:'attended',report:hidden});
});
