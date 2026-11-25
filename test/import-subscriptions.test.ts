import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { runJobBatch } from '../src/worker/jobs';
import { createCard, frt, n, req, resetFamilies } from './support/families-harness';
import { cairoToday } from '../src/shared/time';
beforeEach(async()=>{
  await env.DB.batch(['import_subscription_rows','import_child_rows','import_family_rows','import_teacher_rows','import_rejections'].map(t=>env.DB.prepare('DELETE FROM '+t)));
  await resetFamilies();
});
async function setup(max=600){
  const t=await req('POST','/teachers','admin',{name:'Fake Teacher',gender:'female',user_id:'u_teacher',max_weekly_minutes:max});expect(t.status).toBe(201);
  const teacher=t.json.teacher.id as string;
  for(const weekday of [1,3,5])expect((await req('POST','/teachers/'+teacher+'/availability','admin',{weekday,start_local:'16:00',end_local:'23:00'})).status).toBe(201);
  const family=await createCard('+12125550171'),ch=await req('POST','/families/'+family.family.id+'/children','admin',{name:'Fake Child'});expect(ch.status).toBe(201);
  const cells={child_id:ch.json.children[0].id as string,teacher_id:teacher,package_id:'pkg_m30_w2',agreed_amount:4800,currency:'USD',start_date:'2020-06-01',tz:'Africa/Cairo',schedules:[{weekday:1,start_local:'18:00'},{weekday:3,start_local:'18:00'}]};
  return {family:family.family,cells};
}
async function session(){const r=await req('POST','/imports','admin',{});expect(r.status).toBe(201);return r.json.id as string;}
async function stage(cells:Record<string,unknown>,id?:string,row=1){
  const importId=id??await session(),r=await req('POST','/imports/'+importId+'/subscriptions','admin',{row_number:row,cells});expect(r.status).toBe(202);return {...r.json,importId};
}
async function price(id:string,amount:number,from='2020-01-01',currency='USD',pkg='pkg_m30_w2'){
  await env.DB.prepare('INSERT INTO price_list (id,package_id,currency,amount,effective_from,created_at,updated_at) VALUES (?1,?2,?3,?4,?5,?6,?6)').bind(id,pkg,currency,amount,from,new Date().toISOString()).run();
}
const outcome=(id:string)=>env.DB.prepare('SELECT status,reason_key,agreed_amount,currency,start_date,schedule_tz,schedules_json FROM import_subscription_rows WHERE id=?1').bind(id).first();
const cleared={agreed_amount:null,currency:null,start_date:null,schedule_tz:null,schedules_json:null};

it('keeps the imported historical amount and source, links the applicable price and generates only future scheduled lessons',async()=>{
  const {cells}=await setup();await price('fake_historical',4800);await price('fake_later',9900,'2021-01-01');
  const s=await stage(cells);const now=new Date();expect(await runJobBatch(env,frt,s.job_id,now)).toBe('done');
  expect(await env.DB.prepare('SELECT source,agreed_amount,currency,price_list_id,start_date,status FROM subscriptions').first()).toEqual({source:'import',agreed_amount:4800,currency:'USD',price_list_id:'fake_historical',start_date:cells.start_date,status:'active'});
  expect(await outcome(s.id)).toEqual({status:'succeeded',reason_key:null,...cleared});
  expect(await n('SELECT COUNT(*) AS n FROM lessons')).toBeGreaterThan(0);
  expect(await n("SELECT COUNT(*) AS n FROM lessons WHERE starts_at<=?1 OR status<>'scheduled'",now.toISOString())).toBe(0);
  expect(await n("SELECT COUNT(*) AS n FROM events WHERE name='subscription.created'")).toBe(1);
  expect(await n("SELECT COUNT(*) AS n FROM events WHERE name LIKE 'payment.%' OR name LIKE 'invoice.%' OR name IN ('lesson.held','lesson.absent')")).toBe(0);
  expect(await runJobBatch(env,frt,s.job_id)).toBe('skipped');expect(await n('SELECT COUNT(*) AS n FROM subscriptions')).toBe(1);
  expect((await env.DB.prepare('PRAGMA foreign_key_check').all()).results).toEqual([]);
});
it.each([0,4200])('explicit %i amount is preserved without a list-price match, not replaced or rejected',async agreed_amount=>{
  const {cells}=await setup();await price('fake_old_match',4200,'2019-01-01');await price('fake_effective',4800);await price('fake_other_currency',4200,'2020-01-01','EGP');await price('fake_other_package',4200,'2020-01-01','USD','pkg_m45_w2');
  const s=await stage({...cells,agreed_amount});expect(await runJobBatch(env,frt,s.job_id)).toBe('done');
  expect(await env.DB.prepare('SELECT agreed_amount,price_list_id,source FROM subscriptions').first()).toEqual({agreed_amount,price_list_id:null,source:'import'});
  expect(await outcome(s.id)).toEqual({status:'succeeded',reason_key:'no_list_price',...cleared});
  const report=await req('GET','/imports/'+s.importId+'/report','admin');expect(report.json).toMatchObject({total:1,succeeded:1,failed:0,no_list_price:1,duplicates_rejected:0});
});
it('no list at all still succeeds with the agreed snapshot',async()=>{
  const {cells}=await setup(),s=await stage(cells);expect(await runJobBatch(env,frt,s.job_id)).toBe('done');
  expect(await env.DB.prepare('SELECT agreed_amount,price_list_id FROM subscriptions').first()).toEqual({agreed_amount:4800,price_list_id:null});
  expect(await outcome(s.id)).toEqual({status:'succeeded',reason_key:'no_list_price',...cleared});
});
it('rejects missing, fractional, negative, unsafe and string amounts; ambiguous date/currency, paused state and override before staging',async()=>{
  const {cells}=await setup(),id=await session(),path='/imports/'+id+'/subscriptions';
  for(const agreed_amount of [undefined,1.5,-1,Number.MAX_SAFE_INTEGER+1,'48.00',null])expect((await req('POST',path,'admin',{row_number:1,cells:{...cells,agreed_amount}})).status).toBe(400);
  for(const over of [{start_date:'01/06/2020'},{start_date:'2020-02-30'},{currency:'$'},{status:'paused'},{capacity_override_reason_key:'owner_approved'},{source:'manual'},{schedules:[{weekday:1,start_local:'18:00',note:'Fake'}]}])expect((await req('POST',path,'admin',{row_number:1,cells:{...cells,...over}})).status).toBe(400);
  expect(await n('SELECT COUNT(*) AS n FROM import_subscription_rows')).toBe(0);expect(await n('SELECT COUNT(*) AS n FROM subscriptions')).toBe(0);
});
it('same child/package is rejected across sessions even with different amount, teacher or schedule; different package remains possible',async()=>{
  const {cells}=await setup(),a=await stage(cells);expect(await runJobBatch(env,frt,a.job_id)).toBe('done');
  const other=await req('POST','/teachers','admin',{name:'Fake Other Teacher',gender:'male',user_id:'u_teacher2',max_weekly_minutes:600});expect(other.status).toBe(201);
  const otherId=other.json.teacher.id as string;
  for(const weekday of [1,3])expect((await req('POST','/teachers/'+otherId+'/availability','admin',{weekday,start_local:'16:00',end_local:'23:00'})).status).toBe(201);
  const b=await stage({...cells,teacher_id:otherId,agreed_amount:100,start_date:cairoToday(new Date()),schedules:[{weekday:1,start_local:'20:00'},{weekday:3,start_local:'20:00'}]});
  expect(await runJobBatch(env,frt,b.job_id)).toBe('done');expect(await outcome(b.id)).toEqual({status:'failed',reason_key:'duplicate_or_ambiguous_subscription',...cleared});
  const c=await stage({...cells,package_id:'pkg_m45_w2',schedules:[{weekday:1,start_local:'20:00'},{weekday:3,start_local:'20:00'}]});
  expect(await runJobBatch(env,frt,c.job_id)).toBe('done');expect(await outcome(c.id)).toMatchObject({status:'succeeded'});
  expect(await n('SELECT COUNT(*) AS n FROM subscriptions')).toBe(2);
});
it('capacity rejection and availability rejection leave no business records',async()=>{
  const {cells}=await setup(30),a=await stage(cells);expect(await runJobBatch(env,frt,a.job_id)).toBe('done');
  expect(await outcome(a.id)).toEqual({status:'failed',reason_key:'teacher_at_capacity',...cleared});
  await env.DB.prepare("UPDATE teachers SET max_weekly_minutes=600 WHERE id=?1").bind(cells.teacher_id).run();
  const b=await stage({...cells,schedules:[{weekday:1,start_local:'09:00'},{weekday:3,start_local:'09:00'}]});
  expect(await runJobBatch(env,frt,b.job_id)).toBe('done');expect(await outcome(b.id)).toEqual({status:'failed',reason_key:'teacher_unavailable',...cleared});
  for(const table of ['subscriptions','schedules','lessons'])expect(await n('SELECT COUNT(*) AS n FROM '+table)).toBe(0);
});
it('a failed or missing dependency cannot become a subscription; successful same-session rows can',async()=>{
  const {cells,family}=await setup(),id=await session(),path='/imports/'+id+'/subscriptions';
  const {child_id,teacher_id,...rest}=cells,refs={...rest,child_row_number:1,teacher_row_number:1};
  expect((await req('POST',path,'admin',{row_number:1,cells:refs})).status).toBe(409);
  const at=new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO import_teacher_rows (id,import_id,row_number,status,teacher_id,created_at,updated_at) VALUES ('fake_t_ref',?1,1,'failed',?2,?3,?3)").bind(id,teacher_id,at),
    env.DB.prepare("INSERT INTO import_child_rows (id,import_id,row_number,status,family_id,child_id,created_at,updated_at) VALUES ('fake_c_ref',?1,1,'succeeded',?2,?3,?4,?4)").bind(id,family.id,child_id,at),
  ]);
  expect((await req('POST',path,'admin',{row_number:1,cells:refs})).status).toBe(409);
  // A separate successful row avoids mutating the failed fixture.
  await env.DB.prepare("INSERT INTO import_teacher_rows (id,import_id,row_number,status,teacher_id,created_at,updated_at) VALUES ('fake_t_ok',?1,2,'succeeded',?2,?3,?3)").bind(id,teacher_id,at).run();
  const s=await stage({...refs,teacher_row_number:2},id);expect(await runJobBatch(env,frt,s.job_id)).toBe('done');
  expect(await env.DB.prepare('SELECT child_id,teacher_id FROM subscriptions').first()).toEqual({child_id,teacher_id});
});
it('different package cannot evade child/teacher recurring conflict validation',async()=>{
  const {cells}=await setup(),a=await stage(cells);expect(await runJobBatch(env,frt,a.job_id)).toBe('done');
  const b=await stage({...cells,package_id:'pkg_m45_w2'});expect(await runJobBatch(env,frt,b.job_id)).toBe('done');
  expect(await outcome(b.id)).toEqual({status:'failed',reason_key:'schedule_conflict',...cleared});
  expect(await n('SELECT COUNT(*) AS n FROM subscriptions')).toBe(1);
});
// The imported interval is [start, infinity); a stopped record starting later still overlaps.
it.each([['2020-09-01','2020-10-01',true],['2020-05-01','2020-06-01',false],['2020-04-01','2020-07-01',true],['2020-06-01','2020-06-01',true]] as const)('open-ended import versus historical interval %s to %s (duplicate=%s)',async(start,end,duplicate)=>{
  const {cells,family}=await setup(),at=new Date().toISOString();
  await env.DB.prepare("INSERT INTO subscriptions (id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,status,start_date,end_date,stop_reason_key,schedule_tz,created_at,updated_at) VALUES ('fake_history',?1,?2,?3,?4,1,'USD','stopped',?5,?6,'other','Africa/Cairo',?7,?7)").bind(cells.child_id,family.id,cells.teacher_id,cells.package_id,start,end,at).run();
  const s=await stage(cells);expect(await runJobBatch(env,frt,s.job_id)).toBe('done');
  expect(await outcome(s.id)).toEqual({status:duplicate?'failed':'succeeded',reason_key:duplicate?'duplicate_or_ambiguous_subscription':'no_list_price',...cleared});
  expect(await n('SELECT COUNT(*) AS n FROM subscriptions')).toBe(duplicate?1:2);
});
it('job rejects a child whose actual family differs from the staged family, rather than retrying a doomed write',async()=>{
  const {cells}=await setup(),s=await stage(cells),other=await createCard('+12125550173');
  await env.DB.prepare('UPDATE import_subscription_rows SET family_id=?2 WHERE id=?1').bind(s.id,other.family.id).run();
  expect(await runJobBatch(env,frt,s.job_id)).toBe('done');
  expect(await outcome(s.id)).toEqual({status:'failed',reason_key:'family_or_child_invalid',...cleared});
  expect(await n('SELECT COUNT(*) AS n FROM subscriptions')).toBe(0);
});
it('importer revoked after staging cannot create business records',async()=>{
  const {cells}=await setup(),s=await stage(cells);
  await env.DB.prepare("UPDATE users SET active=0 WHERE id='u_admin'").run();
  expect(await runJobBatch(env,frt,s.job_id)).toBe('done');
  expect(await outcome(s.id)).toEqual({status:'failed',reason_key:'importer_inactive',...cleared});
  expect(await n('SELECT COUNT(*) AS n FROM subscriptions')).toBe(0);
});
