import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import { compareTeacherReports } from '../src/modules/reports/teacher-reports';
import { teacherTargets } from '../src/modules/subscriptions/academic-report-queries';
import { createCard,req,resetFamilies } from './support/families-harness';
import { ctx,resetAcademicReports,REPORT_MONTH,REPORT_NOW } from './support/academic-reports-harness';
const at='2026-01-01T00:00:00.000Z';
const get=(path:string)=>req('GET',path,'marketing');
async function stops(previous:number,current:number){
 const family=(await createCard('+12125550180')).family.id;
 await env.DB.prepare("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES('demo_teacher','Fake Teacher','male',600,?1,?1)").bind(at).run();
 const statements:D1PreparedStatement[]=[];
 for(const [period,count] of [['2026-02',previous],['2026-03',current]] as const){
  for(let i=0;i<count;i++){
   const id='demo_'+period+'_'+i,child='child_'+id;
   statements.push(env.DB.prepare("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)").bind(child,family,at),
    env.DB.prepare("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,status,start_date,end_date,stop_reason_key,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,'demo_teacher','pkg_m30_w2',0,'USD','stopped','2026-01-01',?4,'other','Africa/Cairo',?5,?5)").bind(id,child,family,period+'-15',at));
  }
 }
 for(let i=0;i<statements.length;i+=20)await env.DB.batch(statements.slice(i,i+20));
}
describe('RM-B23 report sample and calendar boundaries',()=>{
 beforeEach(resetFamilies,60000);
 it.each([[19,true,20,false],[20,false,19,true]] as const)('RM-B23-01/02 previous %i (%s), current %i (%s) independently flag small samples',async(previous,previousSmall,current,currentSmall)=>{
  await stops(previous,current);
  const r=await get('/reports/stop-reasons?month=2026-03');
  expect(r.status).toBe(200);expect(r.json.previous_month).toBe('2026-02');
  expect(r.json.samples).toEqual({current:{count:current,small_sample:currentSmall},previous:{count:previous,small_sample:previousSmall}});
  expect(r.json.reasons).toHaveLength(1);expect(r.json.reasons[0]).toMatchObject({stop_reason_key:'other',count:current,small_sample:currentSmall,previous_count:previous,previous_small_sample:previousSmall,count_delta:current-previous});
 },60000);
 it.each([['1001-01','1000-12'],['9998-12','9998-11']] as const)('RM-B23-03/04 accepts exact month edge %s on both endpoints',async(month,previous)=>{
  const h=await get('/reports/hours?month='+month),r=await get('/reports/stop-reasons?month='+month);
  expect(h.status).toBe(200);expect(h.json).toMatchObject({month,small_sample:true});
  expect(r.status).toBe(200);expect(r.json).toMatchObject({month,previous_month:previous,reasons:[],samples:{current:{count:0,small_sample:true},previous:{count:0,small_sample:true}}});
 });
 it.each(['1000-12','9999-01'])('RM-B23-05/06 rejects adjacent out-of-range month %s on both endpoints',async(month)=>{
  for(const path of ['/reports/hours','/reports/stop-reasons']){
   const r=await get(path+'?month='+month);expect(r.status).toBe(400);expect(r.json).toMatchObject({error:{code:'validation'}});
  }
 });
});
describe('RM-B23 teacher comparison cursor boundary',()=>{
 beforeEach(resetAcademicReports,60000);
 async function teachers(n:number){
  const ids=Array.from({length:n},(_,i)=>'demo_teacher_'+String(i+1).padStart(2,'0'));
  await env.DB.batch(ids.map(id=>env.DB.prepare("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake Teacher','male',600,?2,?2)").bind(id,REPORT_NOW)));
  return ids;
 }
 // compareTeacherReports caps a requested limit of 25 at 10, and teacherTargets LIMITs to size+1.
 it('RM-B23-07 exactly size targets returns null cursor',async()=>{
  const ids=await teachers(10),access={userId:'u_owner',role:'owner'} as const;
  expect((await teacherTargets(env.DB,access,null,'',11)).map(t=>t.id)).toEqual(ids);
  const p=await compareTeacherReports(ctx('owner','reports.read'),{month:REPORT_MONTH,limit:25});
  expect(p.rows.map(r=>r.teacher_id)).toEqual(ids);expect(p.next_cursor).toBeNull();
 },60000);
 it('RM-B23-08 size+1 targets returns last visible id and one final row',async()=>{
  const ids=await teachers(11),access={userId:'u_owner',role:'owner'} as const,c=ctx('owner','reports.read');
  expect((await teacherTargets(env.DB,access,null,'',11)).map(t=>t.id)).toEqual(ids);
  const p=await compareTeacherReports(c,{month:REPORT_MONTH,limit:25});
  expect(p.rows.map(r=>r.teacher_id)).toEqual(ids.slice(0,10));expect(p.next_cursor).toBe(ids[9]);
  const next=await compareTeacherReports(c,{month:REPORT_MONTH,limit:25,after:p.next_cursor!});
  expect(next.rows.map(r=>r.teacher_id)).toEqual(ids.slice(10));expect(next.next_cursor).toBeNull();
 },60000);
});
