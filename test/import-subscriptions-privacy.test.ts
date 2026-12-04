import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { runJobBatch } from '../src/worker/jobs';
import { createCard, frt, n, req, resetFamilies } from './support/families-harness';
import { runOutbox } from '../src/worker/outbox';
import { runEvery5m } from '../src/worker/cron';
import { TxImpl } from '../src/worker/tx';
import { def as subscriptionsDef } from '../src/modules/subscriptions/module';
import { mergeSubscriptionImports, subscriptionImportCleanup } from '../src/modules/subscriptions/import-privacy';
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

it('expiry boundary clears all temporary booking data without creating a subscription',async()=>{
  const {cells}=await setup(),s=await stage(cells),now=new Date();
  await env.DB.prepare('UPDATE import_subscription_rows SET created_at=?2 WHERE id=?1').bind(s.id,new Date(now.getTime()-86400000).toISOString()).run();
  expect(await runJobBatch(env,frt,s.job_id,now)).toBe('done');expect(await outcome(s.id)).toEqual({status:'failed',reason_key:'job_failed_or_expired',...cleared});
  expect(await n('SELECT COUNT(*) AS n FROM subscriptions')).toBe(0);
});
it('periodic cleanup clears failed subscription staging and leaves fresh rows untouched; audits/jobs carry no booking fields',async()=>{
  const {cells}=await setup(),a=await stage(cells),b=await stage(cells);
  await env.DB.prepare("UPDATE jobs SET status='failed' WHERE id=?1").bind(a.job_id).run();
  expect((await runEvery5m(env,frt,new Date())).failed).toEqual([]);
  expect(await outcome(a.id)).toEqual({status:'failed',reason_key:'job_failed_or_expired',...cleared});
  expect(await outcome(b.id)).toMatchObject({status:'pending',agreed_amount:4800});
  const audits=(await env.DB.prepare("SELECT after_json FROM audit_log WHERE entity='import_subscription_rows' AND entity_id IN (?1,?2)").bind(a.id,b.id).all<{after_json:string|null}>()).results;
  expect(audits.length).toBeGreaterThan(0);
  for(const r of audits)expect(r.after_json??'').not.toMatch(/agreed_amount|schedule_tz|schedules_json|4800|18:00/);
  const job=await env.DB.prepare('SELECT payload_json FROM jobs WHERE id=?1').bind(b.job_id).first<{payload_json:string}>();expect(JSON.parse(job!.payload_json)).toEqual({rowId:b.id});
});
it('merge moves pending staging even when there are no existing subscriptions; next job uses canonical family',async()=>{
  const {cells,family}=await setup(),target=await createCard('+12125550172'),s=await stage(cells);
  const src=(await req('GET','/families/'+family.id,'admin')).json.family;
  const r=await req('POST','/families/'+target.family.id+'/merge','admin',{source_family_id:family.id,expected_updated_at:target.family.updated_at,source_expected_updated_at:src.updated_at});expect(r.status).toBe(200);
  await runOutbox(env,frt);
  expect(await env.DB.prepare('SELECT family_id,status FROM import_subscription_rows WHERE id=?1').bind(s.id).first()).toEqual({family_id:target.family.id,status:'pending'});
  expect(await runJobBatch(env,frt,s.job_id)).toBe('done');
  expect(await env.DB.prepare('SELECT family_id FROM subscriptions').first()).toEqual({family_id:target.family.id});
});
it('erasure event clears staging-only family before job runs and terminal rows cannot reopen',async()=>{
  const {cells,family}=await setup(),s=await stage(cells),card=(await req('GET','/families/'+family.id,'admin')).json.family;
  expect((await req('POST','/families/'+family.id+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:card.updated_at})).status).toBe(200);await runOutbox(env,frt);
  expect(await outcome(s.id)).toEqual({status:'erased',reason_key:'family_erased',...cleared});
  expect(await runJobBatch(env,frt,s.job_id)).toBe('done');expect(await n('SELECT COUNT(*) AS n FROM subscriptions')).toBe(0);
  await expect(env.DB.prepare("UPDATE import_subscription_rows SET status='failed' WHERE id=?1").bind(s.id).run()).rejects.toThrow(/import_terminal/);
});
it('before asynchronous erasure event, job independently refuses an anonymized family and clears staging',async()=>{
  const {cells,family}=await setup(),s=await stage(cells),now=new Date();
  await env.DB.prepare('UPDATE families SET parent_name=NULL,email=NULL,portal_auth_version=portal_auth_version+1,state_city=NULL,notes=NULL,next_step=\'[REDACTED]\',priority_suggested_reason=NULL,anonymized_at=?2 WHERE id=?1').bind(family.id,now.toISOString()).run();
  expect(await runJobBatch(env,frt,s.job_id,now)).toBe('done');expect(await outcome(s.id)).toEqual({status:'failed',reason_key:'family_or_child_invalid',...cleared});
  expect(await n('SELECT COUNT(*) AS n FROM subscriptions')).toBe(0);
  await expect(env.DB.prepare("INSERT INTO import_subscription_rows (id,import_id,row_number,family_id,child_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,schedules_json,created_at,updated_at) VALUES ('fake_closed_stage',?1,2,?2,?3,?4,?5,1,'USD','2020-01-01','Africa/Cairo','[{}]',?6,?6)").bind(s.importId,family.id,cells.child_id,cells.teacher_id,cells.package_id,now.toISOString()).run()).rejects.toThrow(/family_closed/);
});
it('delayed merge into an erased canonical family scrubs pending data before moving references',async()=>{
  const {cells,family}=await setup(),s=await stage(cells),target=await createCard('+12125550172'),now=new Date(),at=now.toISOString();
  // Model an outbox merge handler that has not yet run, followed by target erasure.
  await env.DB.batch([
    env.DB.prepare('UPDATE families SET merged_into_id=?2,deleted_at=?3,updated_at=?3 WHERE id=?1').bind(family.id,target.family.id,at),
    env.DB.prepare('UPDATE children SET family_id=?2 WHERE id=?1').bind(cells.child_id,target.family.id),
    env.DB.prepare('UPDATE families SET parent_name=NULL,email=NULL,portal_auth_version=portal_auth_version+1,state_city=NULL,notes=NULL,next_step=\'[REDACTED]\',priority_suggested_reason=NULL,anonymized_at=?2 WHERE id=?1').bind(target.family.id,at),
  ]);
  const tx=new TxImpl({db:env.DB,module:subscriptionsDef,actor:'cron:every5m',now:()=>now,runtimeCommitOnly:true});
  await mergeSubscriptionImports({env,tx,now},family.id);
  await tx.commitByRuntime();
  expect(await outcome(s.id)).toEqual({status:'erased',reason_key:'family_erased',...cleared});
  expect(await env.DB.prepare('SELECT family_id FROM import_subscription_rows WHERE id=?1').bind(s.id).first()).toEqual({family_id:target.family.id});
  expect(await runJobBatch(env,frt,s.job_id)).toBe('done');expect(await n('SELECT COUNT(*) AS n FROM subscriptions')).toBe(0);
});
it('subscription cleanup snapshot rejects a failed job made runnable before commit',async()=>{
  const {cells}=await setup(),s=await stage(cells),now=new Date();
  await env.DB.prepare("UPDATE jobs SET status='failed' WHERE id=?1").bind(s.job_id).run();
  const tx=new TxImpl({db:env.DB,module:subscriptionsDef,actor:'cron:every5m',now:()=>now,runtimeCommitOnly:true});
  await subscriptionImportCleanup({env,tx,now});
  await env.DB.prepare("UPDATE jobs SET status='queued' WHERE id=?1").bind(s.job_id).run();
  await expect(tx.commitByRuntime()).rejects.toThrow(/record changed/);
  expect(await outcome(s.id)).toMatchObject({status:'pending',agreed_amount:4800});
  expect(await runJobBatch(env,frt,s.job_id)).toBe('done');expect(await outcome(s.id)).toMatchObject({status:'succeeded'});
});
it('subscription cleanup processes at most 50 rows and catches expired rows with no job',async()=>{
  const {cells,family}=await setup(),id=await session(),now=new Date(),old=new Date(now.getTime()-86400000).toISOString();
  await env.DB.prepare("INSERT INTO import_subscription_rows (id,import_id,row_number,family_id,child_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,schedules_json,created_at,updated_at) SELECT 'fake_sub_cleanup_'||value,?1,value,?2,?3,?4,?5,4800,'USD','2020-06-01','Africa/Cairo',?6,?7,?7 FROM json_each(?8)").bind(id,family.id,cells.child_id,cells.teacher_id,cells.package_id,JSON.stringify(cells.schedules),old,JSON.stringify(Array.from({length:51},(_,i)=>i+1))).run();
  expect((await runEvery5m(env,frt,now)).failed).toEqual([]);
  expect(await n("SELECT COUNT(*) AS n FROM import_subscription_rows WHERE status='failed' AND agreed_amount IS NULL AND schedules_json IS NULL")).toBe(50);
  expect(await n("SELECT COUNT(*) AS n FROM import_subscription_rows WHERE status='pending'")).toBe(1);
  expect((await runEvery5m(env,frt,now)).failed).toEqual([]);
  expect(await n("SELECT COUNT(*) AS n FROM import_subscription_rows WHERE status='failed' AND agreed_amount IS NULL AND schedules_json IS NULL")).toBe(51);
});
