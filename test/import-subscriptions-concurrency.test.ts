import { env } from 'cloudflare:test';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { runJobBatch } from '../src/worker/jobs';
import { createCard, frt, n, req, resetFamilies } from './support/families-harness';
import { BOOKABLE_TEACHER_SQL } from '../src/modules/teachers/queries';
import { BookingError } from '../src/modules/subscriptions/booking';
import { ApiError } from '../src/contracts/api';
import { STALE_WRITE_MESSAGE as STALE } from '../src/shared/messages'; // الرسالة بقت عربي (7 ديسمبر 2026)
beforeEach(async()=>{
  await env.DB.batch(['import_subscription_rows','import_child_rows','import_family_rows','import_teacher_rows','import_rejections'].map(t=>env.DB.prepare('DELETE FROM '+t)));
  await resetFamilies();
});
// resetFamilies retains seeded packages; restore the active flag even if a race assertion fails.
afterEach(async()=>{await env.DB.prepare("UPDATE packages SET active=1 WHERE id='pkg_m30_w2'").run();});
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
it('later-starting stopped subscription inserted at commit blocks the open-ended historical import',async()=>{
  const {cells,family}=await setup(),s=await stage(cells);
  const proxy=raceAtCommit(async()=>{await env.DB.prepare("INSERT INTO subscriptions (id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,status,start_date,end_date,stop_reason_key,schedule_tz,created_at,updated_at) VALUES ('fake_later_history',?1,?2,?3,?4,1,'USD','stopped','2020-09-01','2020-10-01','other','Africa/Cairo',?5,?5)").bind(cells.child_id,family.id,cells.teacher_id,cells.package_id,new Date().toISOString()).run();});
  expect(await runJobBatch({...env,DB:proxy},frt,s.job_id)).toBe('error');
  expect(await n('SELECT COUNT(*) AS n FROM subscriptions')).toBe(1);
  expect(await runJobBatch(env,frt,s.job_id)).toBe('done');
  expect(await outcome(s.id)).toEqual({status:'failed',reason_key:'duplicate_or_ambiguous_subscription',...cleared});
});
it('job commit checks family liveness before the redundant database insertion trigger',async()=>{
  const {cells,family}=await setup(),s=await stage(cells);
  const proxy=raceAtCommit(async()=>{await env.DB.prepare('UPDATE families SET parent_name=NULL,email=NULL,portal_auth_version=portal_auth_version+1,state_city=NULL,notes=NULL,next_step=\'[REDACTED]\',priority_suggested_reason=NULL,anonymized_at=?2 WHERE id=?1').bind(family.id,new Date().toISOString()).run();});
  expect(await runJobBatch({...env,DB:proxy},frt,s.job_id)).toBe('error');
  // The Tx guard must abort before the SQL family_closed trigger; merely seeing an error is insufficient.
  expect(await env.DB.prepare('SELECT error,attempts FROM jobs WHERE id=?1').bind(s.job_id).first()).toEqual({error:STALE,attempts:1});
  expect(await n('SELECT COUNT(*) AS n FROM subscriptions')).toBe(0);
  expect(await runJobBatch(env,frt,s.job_id)).toBe('done');
  expect(await outcome(s.id)).toEqual({status:'failed',reason_key:'family_or_child_invalid',...cleared});
});
it('package deactivation after job preparation aborts at commit and fails cleanly on retry',async()=>{
  const {cells}=await setup(),s=await stage(cells),proxy=raceAtCommit(async()=>{await env.DB.prepare('UPDATE packages SET active=0 WHERE id=?1').bind(cells.package_id).run();});
  expect(await runJobBatch({...env,DB:proxy},frt,s.job_id)).toBe('error');
  expect(await n('SELECT COUNT(*) AS n FROM subscriptions')).toBe(0);expect(await outcome(s.id)).toMatchObject({status:'pending'});
  expect(await runJobBatch(env,frt,s.job_id)).toBe('done');expect(await outcome(s.id)).toEqual({status:'failed',reason_key:'dependency_failed',...cleared});
});
it.each(['package','family'] as const)('staging commit checks %s snapshot before insertion',async kind=>{
  const {cells,family}=await setup(),id=await session(),real=env.DB,proxy=Object.create(real) as D1Database;let writing=false,raced=false,rawError='';
  proxy.prepare=sql=>{if(sql.startsWith('INSERT INTO import_subscription_rows'))writing=true;return real.prepare(sql);};
  proxy.batch=async stmts=>{
    if(writing&&!raced){raced=true;
      if(kind==='package')await real.prepare('UPDATE packages SET active=0 WHERE id=?1').bind(cells.package_id).run();
      else await real.prepare('UPDATE families SET parent_name=NULL,email=NULL,portal_auth_version=portal_auth_version+1,state_city=NULL,notes=NULL,next_step=\'[REDACTED]\',priority_suggested_reason=NULL,anonymized_at=?2 WHERE id=?1').bind(family.id,new Date().toISOString()).run();
    }
    try{return await real.batch(stmts);}catch(e){rawError=String(e);throw e;}
  };
  const r=await req('POST','/imports/'+id+'/subscriptions','admin',{row_number:1,cells},{DB:proxy});
  expect(r.status).toBe(409);expect(rawError).toMatch(/tx_guards/);
  expect(await n('SELECT COUNT(*) AS n FROM import_subscription_rows')).toBe(0);
});
it.each(['error','internal'] as const)('unexpected preparation %s retries with sanitized error, not a terminal rejection',async kind=>{
  const {cells}=await setup(),s=await stage(cells),real=env.DB,proxy=Object.create(real) as D1Database;let reads=0;
  proxy.batch=real.batch.bind(real);
  proxy.prepare=sql=>{if(sql===BOOKABLE_TEACHER_SQL&&++reads===2)throw kind==='error'?Error('Fake infrastructure detail'):new ApiError('internal','Fake infrastructure detail');return real.prepare(sql);};
  expect(await runJobBatch({...env,DB:proxy},frt,s.job_id)).toBe('error');
  expect(await outcome(s.id)).toMatchObject({status:'pending',agreed_amount:4800});
  expect(await env.DB.prepare('SELECT attempts,error,status FROM jobs WHERE id=?1').bind(s.job_id).first()).toEqual({attempts:1,error:'subscription import preparation failed',status:'running'});
  for(const table of ['subscriptions','schedules','lessons'])expect(await n('SELECT COUNT(*) AS n FROM '+table)).toBe(0);
  expect(await runJobBatch(env,frt,s.job_id)).toBe('done');
  expect(await outcome(s.id)).toMatchObject({status:'succeeded'});
});
it('typed booking reason survives arbitrary wording, even wording resembling a different failure',async()=>{
  const {cells}=await setup(),s=await stage(cells),real=env.DB,proxy=Object.create(real) as D1Database;
  proxy.batch=real.batch.bind(real);proxy.prepare=sql=>{if(sql===BOOKABLE_TEACHER_SQL)throw new BookingError('conflict','teacher_at_capacity: intentionally unrelated test wording','teacher_unavailable');return real.prepare(sql);};
  expect(await runJobBatch({...env,DB:proxy},frt,s.job_id)).toBe('done');
  expect(await outcome(s.id)).toEqual({status:'failed',reason_key:'teacher_unavailable',...cleared});
  expect(await n('SELECT COUNT(*) AS n FROM subscriptions')).toBe(0);
});
it('capacity usage snapshot catches a new reserving schedule without changing reserving subscription IDs',async()=>{
  const {cells,family}=await setup(160),at=new Date().toISOString(),other=await createCard('+12125550173'),ch=await req('POST','/families/'+other.family.id+'/children','admin',{name:'Fake Other Child'});expect(ch.status).toBe(201);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO subscriptions (id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES ('fake_capacity_other',?1,?2,?3,'pkg_m45_w2',1,'USD','2020-01-01','Africa/Cairo',?4,?4)").bind(ch.json.children[0].id,other.family.id,cells.teacher_id,at),
    ...[1,3].map(day=>env.DB.prepare("INSERT INTO schedules (id,subscription_id,weekday,start_local,tz,created_at,updated_at) VALUES (?1,'fake_capacity_other',?2,'20:00','Africa/Cairo',?3,?3)").bind('fake_capacity_slot_'+day,day,at)),
  ]);
  // A direct fixture write changes summed minutes without changing subscription IDs/timestamps.
  // Package dimensions are immutable (0017); a non-overlapping extra slot isolates the minutes guard.
  const s=await stage(cells),proxy=raceAtCommit(async()=>{await env.DB.prepare("INSERT INTO schedules (id,subscription_id,weekday,start_local,tz,created_at,updated_at) VALUES ('fake_capacity_slot_5','fake_capacity_other',5,'20:00','Africa/Cairo',?1,?1)").bind(at).run();});
  expect(await runJobBatch({...env,DB:proxy},frt,s.job_id)).toBe('error');
  expect(await n('SELECT COUNT(*) AS n FROM subscriptions')).toBe(1);
  expect(await runJobBatch(env,frt,s.job_id)).toBe('done');expect(await outcome(s.id)).toEqual({status:'failed',reason_key:'teacher_at_capacity',...cleared});
});
it('same-session dependency success is rechecked at staging commit',async()=>{
  const {cells,family}=await setup(),id=await session(),at=new Date().toISOString(),real=env.DB,proxy=Object.create(real) as D1Database;let writing=false,raced=false;
  await real.batch([
    real.prepare("INSERT INTO import_teacher_rows (id,import_id,row_number,status,teacher_id,created_at,updated_at) VALUES ('fake_dep_teacher',?1,1,'succeeded',?2,?3,?3)").bind(id,cells.teacher_id,at),
    real.prepare("INSERT INTO import_child_rows (id,import_id,row_number,status,family_id,child_id,created_at,updated_at) VALUES ('fake_dep_child',?1,1,'succeeded',?2,?3,?4,?4)").bind(id,family.id,cells.child_id,at),
  ]);
  const {child_id,teacher_id,...rest}=cells;
  proxy.prepare=sql=>{if(sql.startsWith('INSERT INTO import_subscription_rows'))writing=true;return real.prepare(sql);};
  proxy.batch=async stmts=>{if(writing&&!raced){raced=true;await real.prepare("UPDATE import_teacher_rows SET status='failed' WHERE id='fake_dep_teacher'").run();}return real.batch(stmts);};
  expect((await req('POST','/imports/'+id+'/subscriptions','admin',{row_number:1,cells:{...rest,child_row_number:1,teacher_row_number:1}},{DB:proxy})).status).toBe(409);
  expect(await n('SELECT COUNT(*) AS n FROM import_subscription_rows')).toBe(0);
});
it('importer role/activity is checked again at subscription commit',async()=>{
  const {cells}=await setup(),s=await stage(cells),proxy=raceAtCommit(async()=>{await env.DB.prepare("UPDATE users SET active=0 WHERE id='u_admin'").run();});
  expect(await runJobBatch({...env,DB:proxy},frt,s.job_id)).toBe('error');
  expect(await n('SELECT COUNT(*) AS n FROM subscriptions')).toBe(0);
  expect(await runJobBatch(env,frt,s.job_id)).toBe('done');expect(await outcome(s.id)).toEqual({status:'failed',reason_key:'importer_inactive',...cleared});
});
