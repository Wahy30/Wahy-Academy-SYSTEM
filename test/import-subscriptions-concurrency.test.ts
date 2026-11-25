import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { runJobBatch } from '../src/worker/jobs';
import { createCard, frt, n, req, resetFamilies } from './support/families-harness';
import { BOOKABLE_TEACHER_SQL } from '../src/modules/teachers/queries';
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

// Only intercept the commit batch, not the read-only batches used by booking/generation.
function raceAtCommit(change:()=>Promise<void>){
  const real=env.DB,proxy=Object.create(real) as D1Database;let writing=false,raced=false;
  proxy.prepare=sql=>{if(/^INSERT INTO subscriptions\b/.test(sql.trim()))writing=true;return real.prepare(sql);};
  proxy.batch=async stmts=>{if(writing&&!raced){raced=true;await change();}return real.batch(stmts);};
  return proxy;
}
it('commit-time duplicate guard catches a same-start stopped subscription that has no reserving schedules',async()=>{
  const {cells,family}=await setup(),s=await stage(cells);
  const proxy=raceAtCommit(async()=>{await env.DB.prepare("INSERT INTO subscriptions (id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,status,start_date,end_date,stop_reason_key,schedule_tz,created_at,updated_at) VALUES ('fake_closed_duplicate',?1,?2,?3,?4,1,'USD','stopped',?5,?5,'other','Africa/Cairo',?6,?6)").bind(cells.child_id,family.id,cells.teacher_id,cells.package_id,cells.start_date,new Date().toISOString()).run();});
  expect(await runJobBatch({...env,DB:proxy},frt,s.job_id)).toBe('error');
  expect(await n('SELECT COUNT(*) AS n FROM subscriptions')).toBe(1);expect(await n('SELECT COUNT(*) AS n FROM schedules')).toBe(0);
  expect(await runJobBatch(env,frt,s.job_id)).toBe('done');expect(await outcome(s.id)).toEqual({status:'failed',reason_key:'duplicate_or_ambiguous_subscription',...cleared});
});
it.each([true,false])('price snapshot at commit rejects a concurrent price change (originally matched=%s)',async matched=>{
  const {cells}=await setup();await price('fake_before',matched?4800:4200);
  const s=await stage(cells),proxy=raceAtCommit(async()=>{await price('fake_after',matched?4200:4800,'2020-06-01');});
  expect(await runJobBatch({...env,DB:proxy},frt,s.job_id)).toBe('error');expect(await n('SELECT COUNT(*) AS n FROM subscriptions')).toBe(0);
  expect(await runJobBatch(env,frt,s.job_id)).toBe('done');
  expect(await env.DB.prepare('SELECT agreed_amount,price_list_id FROM subscriptions').first()).toEqual({agreed_amount:4800,price_list_id:matched?null:'fake_after'});
  expect(await outcome(s.id)).toMatchObject({status:'succeeded',reason_key:matched?'no_list_price':null});
});
it('teacher maximum changes after validation: rollback, then reject at new capacity',async()=>{
  const {cells}=await setup(),s=await stage(cells),proxy=raceAtCommit(async()=>{await env.DB.prepare('UPDATE teachers SET max_weekly_minutes=30 WHERE id=?1').bind(cells.teacher_id).run();});
  expect(await runJobBatch({...env,DB:proxy},frt,s.job_id)).toBe('error');expect(await n('SELECT COUNT(*) AS n FROM subscriptions')).toBe(0);
  expect(await runJobBatch(env,frt,s.job_id)).toBe('done');expect(await outcome(s.id)).toEqual({status:'failed',reason_key:'teacher_at_capacity',...cleared});
});
it('strict generation failure after queued subscription and schedule writes discards the whole preparation buffer',async()=>{
  const {cells}=await setup(),s=await stage(cells),real=env.DB,proxy=Object.create(real) as D1Database;let reads=0;
  proxy.batch=real.batch.bind(real);
  proxy.prepare=sql=>real.prepare(sql===BOOKABLE_TEACHER_SQL&&++reads===2?'SELECT 1 WHERE ?1 IS NULL':sql);
  expect(await runJobBatch({...env,DB:proxy},frt,s.job_id)).toBe('done');expect(reads).toBe(2);
  expect(await outcome(s.id)).toEqual({status:'failed',reason_key:'teacher_not_bookable',...cleared});
  for(const table of ['subscriptions','schedules','lessons'])expect(await n('SELECT COUNT(*) AS n FROM '+table)).toBe(0);
  expect(await n("SELECT COUNT(*) AS n FROM events WHERE name='subscription.created'")).toBe(0);
});
it('new historical price match is guarded even when no list existed at validation',async()=>{
  const {cells}=await setup(),s=await stage(cells),proxy=raceAtCommit(async()=>{await price('fake_new_match',4800);});
  expect(await runJobBatch({...env,DB:proxy},frt,s.job_id)).toBe('error');expect(await n('SELECT COUNT(*) AS n FROM subscriptions')).toBe(0);
  expect(await runJobBatch(env,frt,s.job_id)).toBe('done');
  expect(await env.DB.prepare('SELECT price_list_id FROM subscriptions').first()).toEqual({price_list_id:'fake_new_match'});
});
