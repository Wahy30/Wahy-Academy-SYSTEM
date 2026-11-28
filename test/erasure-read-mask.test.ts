// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// E5: fictional historical facts, real routes, delay only the test request's outbox claim.
import { env } from 'cloudflare:test';
import { beforeAll,expect,it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { nonAnonymizedFamilyIds } from '../src/modules/families/queries';
import { runOutbox } from '../src/worker/outbox';
import { createCard,frt,n,req,resetFamilies } from './support/families-harness';

// Same deferred-dispatch seam as trials-erasure-window.test.ts:15–27.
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
const notes={history:'Fake stage note',stop:'Fake stop note',pause:'Fake pause note',lesson:'Fake lesson note',conflict:'Fake conflict note'};
const at='2026-01-01T12:00:00.000Z',start='2026-01-01',end='2026-02-01';
async function fixture(phone:string){
  const f=(await createCard(phone)).family.id,c=ulid(),t=ulid(),s=ulid(),sc=ulid(),l=ulid(),lc=ulid();
  const h=await req('GET','/pipeline/families/'+f+'/history','admin');expect(h.status).toBe(200);
  expect((await req('POST','/pipeline/families/'+f+'/move','admin',{to_stage_key:'qualified',note:notes.history,expected_last_history_id:h.json.current.last_history_id})).status).toBe(200);
  // Historical stopped subscription + held lesson + resolved conflict; no active capacity changes.
  // Reuse the row shapes in privacy-registry.test.ts and subscriptions.test.ts:309–313.
  await env.DB.batch([
    env.DB.prepare("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake Teacher','male',600,?2,?2)").bind(t,at),
    env.DB.prepare("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)").bind(c,f,at),
    env.DB.prepare("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,status,start_date,end_date,stop_reason_key,stop_note,pause_note,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','stopped',?5,?6,'school_busy',?7,?8,'Africa/Cairo',?9,?9)").bind(s,c,f,t,start,end,notes.stop,notes.pause,at),
    env.DB.prepare("INSERT INTO schedules(id,subscription_id,weekday,start_local,tz,created_at,updated_at) VALUES(?1,?2,1,'18:00','Africa/Cairo',?3,?3)").bind(sc,s,at),
    env.DB.prepare("INSERT INTO lessons(id,subscription_id,family_id,teacher_id,starts_at,duration_min,status,note,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,30,'held',?6,?5,?5)").bind(l,s,f,t,at,notes.lesson),
    env.DB.prepare("INSERT INTO lesson_conflicts(id,subscription_id,family_id,schedule_id,local_date,teacher_id,starts_at,duration_min,reason_key,status,opened_at,resolution_key,resolved_at,note,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,30,'teacher_busy','resolved',?7,'dismissed',?7,?8,?7,?7)").bind(lc,s,f,sc,start,t,at,notes.conflict),
  ]);
  return {f,s,l,lc};
}
type Fixture=Awaited<ReturnType<typeof fixture>>;
async function raw(x:Fixture){
  const db=env.DB;
  return {
    history:await db.prepare('SELECT note FROM stage_history WHERE family_id=?1 AND note IS NOT NULL').bind(x.f).first(),
    sub:await db.prepare('SELECT stop_note,pause_note,status,agreed_amount,currency,start_date,end_date FROM subscriptions WHERE id=?1').bind(x.s).first(),
    lesson:await db.prepare('SELECT note,status,starts_at FROM lessons WHERE id=?1').bind(x.l).first(),
    conflict:await db.prepare('SELECT note,status,resolution_key FROM lesson_conflicts WHERE id=?1').bind(x.lc).first(),
  };
}
async function read(x:Fixture){
  const history=await req('GET','/pipeline/families/'+x.f+'/history','admin'),detail=await req('GET','/subscriptions/'+x.s,'admin');
  const list=await req('GET','/subscriptions','admin'),lessons=await req('GET','/lessons','admin'),conflicts=await req('GET','/lesson-conflicts?status=resolved','admin');
  for(const r of [history,detail,list,lessons,conflicts])expect(r.status).toBe(200);
  const pick=(rows:any[],id:string)=>{const r=rows.find(v=>v.id===id);expect(r).toBeDefined();return r;};
  expect(history.json.history).toHaveLength(1);
  return {history:history.json.history[0],detail:detail.json.subscription,sub:pick(list.json.subscriptions,x.s),lesson:pick(lessons.json.lessons,x.l),conflict:pick(conflicts.json.conflicts,x.lc)};
}
function assertView(v:Awaited<ReturnType<typeof read>>,hidden:boolean){
  expect(v.history).toMatchObject({from_stage_key:'new_conversation',to_stage_key:'qualified',note:hidden?null:notes.history});
  for(const s of [v.detail,v.sub])expect(s).toMatchObject({status:'stopped',stop_reason_key:'school_busy',agreed_amount:1000,currency:'USD',start_date:start,end_date:end,stop_note:hidden?null:notes.stop,pause_note:hidden?null:notes.pause});
  expect(v.lesson).toMatchObject({status:'held',starts_at:at,duration_min:30,note:hidden?null:notes.lesson});
  expect(v.conflict).toMatchObject({status:'resolved',resolution_key:'dismissed',reason_key:'teacher_busy',note:hidden?null:notes.conflict});
}
it('E5: mask only erased notes in all five reads before handlers run, retain live controls and history',async()=>{
  await resetFamilies();
  const target=await fixture('+12125550180'),control=await fixture('+12125550181');
  const before=await raw(target),otherBefore=await raw(control);
  assertView(await read(target),false);assertView(await read(control),false);
  const version=await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(target.f).first<{updated_at:string}>();
  const delayed=deferredDispatch(),erased=await req('POST','/families/'+target.f+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:version!.updated_at},{DB:delayed.db});
  expect(erased.status).toBe(200);expect(delayed.claims()).toBe(1);
  const event=()=>env.DB.prepare("SELECT id,status,attempts,locked_until FROM events WHERE name='family.anonymized' AND json_extract(payload_json,'$.familyId')=?1").bind(target.f).first<{id:string;status:string}>();
  const queued=await event();expect(queued).toMatchObject({status:'pending',attempts:0,locked_until:null});
  const handled=()=>n("SELECT COUNT(*) AS n FROM event_handlers_done WHERE event_id=?1 AND handler IN ('pipeline.onFamilyAnonymized','subscriptions.onFamilyAnonymized')",queued!.id);
  expect(await handled()).toBe(0);expect(await raw(target)).toEqual(before);
  expect(await nonAnonymizedFamilyIds(env.DB,[target.f,control.f,control.f,'missing-fictional-family'])).toEqual(new Set([control.f]));
  expect(await nonAnonymizedFamilyIds(env.DB,[])).toEqual(new Set());
  assertView(await read(target),true);assertView(await read(control),false);
  const sales=await req('GET','/subscriptions/'+target.s,'sales');expect(sales.status).toBe(200);expect('stop_note' in sales.json.subscription).toBe(false);expect('pause_note' in sales.json.subscription).toBe(false);
  expect(await handled()).toBe(0);expect(await event()).toEqual(queued);
  expect(await raw(target)).toEqual(before);expect(await raw(control)).toEqual(otherBefore);
  await runOutbox(env,frt,new Date());
  expect(await event()).toMatchObject({status:'done'});expect(await handled()).toBe(2);
  expect(await raw(target)).toEqual({history:null,sub:{...before.sub,stop_note:'[REDACTED]',pause_note:'[REDACTED]'},lesson:{...before.lesson,note:'[REDACTED]'},conflict:{...before.conflict,note:'[REDACTED]'}});
  assertView(await read(target),true);assertView(await read(control),false);expect(await raw(control)).toEqual(otherBefore);
},120000);
