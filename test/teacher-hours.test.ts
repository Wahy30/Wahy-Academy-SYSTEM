import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { cairoToday } from '../src/shared/time';
import { ulid } from '../src/shared/ulid';
import { createCard, frt, req, resetFamilies } from './support/families-harness';
import { call } from './support/harness';
import { expectErrorBody } from './support/reason-body';

beforeEach(resetFamilies);
const month='2026-05',at='2026-04-01T00:00:00.000Z';
const path=(id:string,m=month)=>'/teachers/'+id+'/hours?month='+m;
async function teacher(name:string,user_id?:string){
  const r=await req('POST','/teachers','admin',{name,gender:'female',subjects:['tajweed'],languages:['ar'],max_weekly_minutes:600,...(user_id?{user_id}:{})});
  expect(r.status).toBe(201);return r.json.teacher.id as string;
}
async function fixture(){
  const a=await teacher('Fake Teacher A','u_teacher'),b=await teacher('Fake Teacher B','u_teacher2'),empty=await teacher('Fake Empty Teacher');
  const f=await createCard('+12125550180'),child=await req('POST','/families/'+f.family.id+'/children','admin',{name:'Fake Child'});
  expect(child.status).toBe(201);
  const sub=ulid();
  await env.DB.prepare("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-04-01','Africa/Cairo',?5,?5)").bind(sub,child.json.children[0].id,f.family.id,a,at).run();
  const lesson=(teacherId:string,starts:string,minutes:number,status:string,deleted:string|null=null)=>env.DB.prepare("INSERT INTO lessons(id,subscription_id,family_id,teacher_id,starts_at,duration_min,status,changed_by_party,note,created_at,updated_at,deleted_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,'Fake private lesson note',?9,?9,?10)").bind(ulid(),sub,f.family.id,teacherId,starts,minutes,status,status==='cancelled'?'academy':null,at,deleted);
  // May Cairo midnight is 21:00Z on Apr 30 / May 31. Attribution uses actual lesson teacher, not subscription teacher.
  await env.DB.batch([
    lesson(a,'2026-04-30T20:59:59.999Z',60,'held'),
    lesson(a,'2026-04-30T21:00:00.000Z',30,'held'),
    lesson(a,'2026-05-03T10:00:00.000Z',45,'held'),
    lesson(b,'2026-05-04T10:00:00.000Z',60,'held'),
    lesson(a,'2026-05-05T10:00:00.000Z',30,'scheduled'),
    lesson(a,'2026-05-06T10:00:00.000Z',30,'student_absent'),
    lesson(a,'2026-05-07T10:00:00.000Z',30,'teacher_absent'),
    lesson(a,'2026-05-08T10:00:00.000Z',30,'cancelled'),
    lesson(a,'2026-05-09T10:00:00.000Z',60,'held',at),
    lesson(a,'2026-05-31T21:00:00.000Z',60,'held')
  ]);
  return {a,b,empty};
}
const result=(id:string,taught_minutes:number|null,m=month)=>({status:200,json:{teacher_id:id,month:m,taught_minutes}});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('teacher hours expose only integer held minutes for the actual teacher and Cairo month, with own/all scope',async()=>{
  const {a,b,empty}=await fixture();
  const audit=async()=> (await env.DB.prepare('SELECT COUNT(*) AS n FROM audit_log').first<{n:number}>())!.n;
  const before=await audit();
  for(const role of ['owner','admin','coordinator'] as const){
    expect(await req('GET',path(a),role)).toEqual(result(a,75));
    expect(await req('GET',path(b),role)).toEqual(result(b,60));
    expect(await req('GET',path(empty),role)).toEqual(result(empty,null));
  }
  expect(await req('GET',path(a),'teacher')).toEqual(result(a,75));
  const missing=(r:{status:number;json:unknown})=>{expect(r.status).toBe(404);expectErrorBody(r.json,'not_found','teacher not found');};
  missing(await req('GET',path(b),'teacher'));
  missing(await req('GET',path(ulid()),'teacher'));
  missing(await req('GET',path(ulid()),'admin'));
  for(const role of ['sales','marketing'] as const)expect((await req('GET',path(a),role)).status).toBe(403);
  expect((await req('GET',path(a),null)).status).toBe(401);
  expect((await call(frt,'GET','/api'+path(a),{token:'teachers.hours.read'})).status).toBe(403);
  expect(await req('GET',path(a,'2026-04'),'admin')).toEqual(result(a,60,'2026-04'));
  expect(await req('GET',path(a,'2026-06'),'admin')).toEqual(result(a,60,'2026-06'));
  expect(await req('GET',path(a,'2026-07'),'teacher')).toEqual(result(a,null,'2026-07'));
  expect(await audit()).toBe(before);
},120000);

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('defaults to the current Cairo month, rejects invalid or ambiguous filters and does not widen rates access',async()=>{
  const id=await teacher('Fake Teacher','u_teacher');
  const now=cairoToday(new Date()).slice(0,7);
  expect(await req('GET','/teachers/'+id+'/hours','teacher')).toEqual(result(id,null,now));
  for(const query of ['?month=','?month=2026-13','?month=2026-5','?month=0000-01','?month=9999-12','?month=2026-05&month=2026-06','?teacher_id=other'])
    expect((await req('GET','/teachers/'+id+'/hours'+query,'admin')).status).toBe(400);
  expect((await req('GET','/teachers/'+id+'/rates','coordinator')).status).toBe(403);
},120000);
