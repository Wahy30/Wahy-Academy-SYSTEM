import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { runJobBatch } from '../src/worker/jobs';
import { runEvery5m } from '../src/worker/cron';
import { TxImpl } from '../src/worker/tx';
import { def as teachersDef } from '../src/modules/teachers/module';
import { cleanupRows } from '../src/modules/imports/common';
import { createCard, frt, n, req, resetFamilies } from './support/families-harness';
beforeEach(async () => {
  // Staging rows reference children, families, teachers, users and jobs; remove them before the shared reset.
  await env.DB.batch(['import_child_rows', 'import_family_rows', 'import_teacher_rows'].map(t => env.DB.prepare('DELETE FROM ' + t)));
  await resetFamilies();
});
const cells=(phone:string)=>({phone,parent_name:'Fake Staged',email:'fake@example.test',source_key:'other',assignee_id:'u_sales',next_step:'Fake review',next_step_at:new Date(Date.now()+86400000).toISOString()});
async function stage(phone:string){const r=await req('POST','/imports','admin',{});const s=await req('POST','/imports/'+r.json.id+'/families','admin',{row_number:1,cells:cells(phone)});expect(s.status).toBe(202);return {...s.json,importId:r.json.id};}
async function erase(id:string){const f=(await req('GET','/families/'+id,'admin')).json.family;expect((await req('POST','/families/'+id+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:f.updated_at})).status).toBe(200);}
it('unlinked pending phone is erased atomically when a family created later is anonymized; replay cannot resurrect',async()=>{
  const s=await stage('+12125550195'), a=await createCard('+12125550195');
  expect(await env.DB.prepare('SELECT family_id FROM import_family_rows WHERE id=?1').bind(s.id).first()).toEqual({family_id:null});
  await erase(a.family.id);
  expect(await env.DB.prepare('SELECT status,parent_name,phone_e164,email,next_step FROM import_family_rows WHERE id=?1').bind(s.id).first()).toEqual({status:'erased',parent_name:null,phone_e164:null,email:null,next_step:null});
  expect(await runJobBatch(env,frt,s.job_id)).toBe('done');
  expect(await n('SELECT COUNT(*) AS n FROM families')).toBe(1);
  await expect(env.DB.prepare("UPDATE import_family_rows SET status='pending',parent_name='Fake again' WHERE id=?1").bind(s.id).run()).rejects.toThrow(/family_anonymized/);
});
it('linked pending child cannot survive erasure; payloads and staging audit contain no personal fields',async()=>{
  const s=await stage('+12125550196');
  expect(await runJobBatch(env,frt,s.job_id)).toBe('done');
  const f=await env.DB.prepare('SELECT family_id,parent_name,phone_e164 FROM import_family_rows WHERE id=?1').bind(s.id).first<{family_id:string;parent_name:string|null;phone_e164:string|null}>();
  expect(f).toMatchObject({parent_name:null,phone_e164:null});
  const ch=await req('POST','/imports/'+s.importId+'/children','admin',{row_number:1,cells:{family_row_number:1,name:'Fake Staged Child'}});expect(ch.status).toBe(202);
  expect(await n("SELECT COUNT(*) AS n FROM jobs WHERE payload_json LIKE '%Fake%' OR payload_json LIKE '%5550196%'")).toBe(0);
  expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity LIKE 'import_%' AND (after_json LIKE '%Fake%' OR after_json LIKE '%5550196%')")).toBe(0);
  await erase(f!.family_id);
  expect(await env.DB.prepare('SELECT status,name FROM import_child_rows WHERE id=?1').bind(ch.json.id).first()).toEqual({status:'erased',name:null});
  expect(await runJobBatch(env,frt,ch.json.job_id)).toBe('done');
  expect(await n('SELECT COUNT(*) AS n FROM children')).toBe(0);
});
it('manual removal of a formerly staged contact clears its pending import before erasure can lose the phone reference',async()=>{
  const s=await stage('+12125550188'), a=await createCard('+12125550187');
  const add=await req('POST','/families/'+a.family.id+'/contacts','admin',{phone:'+12125550188',relation:'other'});expect(add.status).toBe(201);
  const contact=add.json.contacts.find((c:{phone_e164:string})=>c.phone_e164==='+12125550188');
  expect(contact).toBeTruthy();
  const rem=await req('DELETE','/families/'+a.family.id+'/contacts/'+contact.id,'admin',{expected_updated_at:contact.updated_at});expect(rem.status).toBe(200);
  expect(await env.DB.prepare('SELECT status,reason_key,phone_e164,parent_name FROM import_family_rows WHERE id=?1').bind(s.id).first()).toEqual({status:'failed',reason_key:'contact_removed',phone_e164:null,parent_name:null});
  await erase(a.family.id);expect(await runJobBatch(env,frt,s.job_id)).toBe('done');
  expect(await n('SELECT COUNT(*) AS n FROM families')).toBe(1);
});
it('revoked import administrator cannot process staged personal data',async()=>{
  const s=await stage('+12125550186');
  await env.DB.prepare("UPDATE users SET active=0 WHERE id='u_admin'").run();
  expect(await runJobBatch(env,frt,s.job_id)).toBe('done');
  expect(await env.DB.prepare('SELECT status,reason_key,phone_e164 FROM import_family_rows WHERE id=?1').bind(s.id).first()).toEqual({status:'failed',reason_key:'importer_inactive',phone_e164:null});
  expect(await n('SELECT COUNT(*) AS n FROM families')).toBe(0);
});
it('merge moves pending family and child rows and completed links before either import job runs',async()=>{
  const source=await createCard('+12125550181'),target=await createCard('+12125550182');
  const complete=await stage('+12125550181');expect(await runJobBatch(env,frt,complete.job_id)).toBe('done');
  const pending=await stage('+12125550181');
  const child=await req('POST','/imports/'+complete.importId+'/children','admin',{row_number:1,cells:{family_row_number:1,name:'Fake Merge Child'}});expect(child.status).toBe(202);
  const merge=await req('POST','/families/'+target.family.id+'/merge','admin',{source_family_id:source.family.id,expected_updated_at:target.family.updated_at,source_expected_updated_at:source.family.updated_at});
  expect(merge.status).toBe(200);
  for(const [table,id,status] of [['import_family_rows',complete.id,'succeeded'],['import_family_rows',pending.id,'pending'],['import_child_rows',child.json.id,'pending']] as const){
    expect(await env.DB.prepare('SELECT family_id,status FROM '+table+' WHERE id=?1').bind(id).first()).toEqual({family_id:target.family.id,status});
  }
  expect(await runJobBatch(env,frt,pending.job_id)).toBe('done');
  expect(await runJobBatch(env,frt,child.json.job_id)).toBe('done');
  expect(await env.DB.prepare('SELECT family_id FROM children WHERE deleted_at IS NULL').first()).toEqual({family_id:target.family.id});
});
it('job expiry at exactly 24 hours prevents creation and clears personal data; one millisecond earlier is allowed',async()=>{
  const session=await req('POST','/imports','admin',{});expect(session.status).toBe(201);
  async function teacher(row:number,name:string){
    const r=await req('POST','/imports/'+session.json.id+'/teachers','admin',{row_number:row,cells:{name,gender:'female',max_weekly_minutes:60}});expect(r.status).toBe(202);return r.json;
  }
  const expired=await teacher(1,'Fake Expired Teacher'),fresh=await teacher(2,'Fake Fresh Teacher'),now=new Date(),boundary=now.getTime()-24*60*60*1000;
  await env.DB.batch([env.DB.prepare('UPDATE import_teacher_rows SET created_at=?2 WHERE id=?1').bind(expired.id,new Date(boundary).toISOString()),env.DB.prepare('UPDATE import_teacher_rows SET created_at=?2 WHERE id=?1').bind(fresh.id,new Date(boundary+1).toISOString())]);
  expect(await runJobBatch(env,frt,expired.job_id,now)).toBe('done');
  expect(await env.DB.prepare('SELECT status,reason_key,name,teacher_id FROM import_teacher_rows WHERE id=?1').bind(expired.id).first()).toEqual({status:'failed',reason_key:'job_failed_or_expired',name:null,teacher_id:null});
  expect(await n('SELECT COUNT(*) AS n FROM teachers')).toBe(0);
  expect(await runJobBatch(env,frt,fresh.job_id,now)).toBe('done');
  expect(await env.DB.prepare('SELECT status,name FROM import_teacher_rows WHERE id=?1').bind(fresh.id).first()).toEqual({status:'succeeded',name:null});
  expect(await n('SELECT COUNT(*) AS n FROM teachers')).toBe(1);
});
it('periodic cleanup clears 50 eligible rows per table, all personal fields, no fresh or terminal rows, with bounded id-only audits',async()=>{
  const failed=await stage('+12125550180'),parent=await stage('+12125550179');
  expect(await runJobBatch(env,frt,parent.job_id)).toBe('done');
  const child=await req('POST','/imports/'+parent.importId+'/children','admin',{row_number:1,cells:{family_row_number:1,name:'Fake Expired Child'}});expect(child.status).toBe(202);
  const session=await req('POST','/imports','admin',{});expect(session.status).toBe(201);
  const fresh=await req('POST','/imports/'+session.json.id+'/teachers','admin',{row_number:100,cells:{name:'Fake Fresh Teacher',gender:'female',max_weekly_minutes:60}});expect(fresh.status).toBe(202);
  const now=new Date(),old=new Date(now.getTime()-25*60*60*1000).toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE jobs SET status='failed' WHERE id=?1").bind(failed.job_id),
    env.DB.prepare('UPDATE import_family_rows SET phone2_e164=?2,phone3_e164=?3,phone4_e164=?4,phone5_e164=?5 WHERE id=?1').bind(failed.id,'+12125550175','+12125550176','+12125550177','+12125550178'),
    env.DB.prepare('UPDATE import_child_rows SET created_at=?2 WHERE id=?1').bind(child.json.id,old),
    // Old rows whose jobs are absent still expire; bounded fixtures avoid dozens of API requests.
    env.DB.prepare("INSERT INTO import_teacher_rows (id,import_id,row_number,name,created_at,updated_at) SELECT 'fake_cleanup_'||value,?1,value,'Fake Expired Teacher',?2,?2 FROM json_each(?3)").bind(session.json.id,old,JSON.stringify(Array.from({length:51},(_,i)=>i+1))),
  ]);
  expect((await runEvery5m(env,frt,now)).failed).toEqual([]);
  expect(await env.DB.prepare('SELECT status,reason_key,parent_name,email,next_step,phone_e164,phone2_e164,phone3_e164,phone4_e164,phone5_e164 FROM import_family_rows WHERE id=?1').bind(failed.id).first()).toEqual({status:'failed',reason_key:'job_failed_or_expired',parent_name:null,email:null,next_step:null,phone_e164:null,phone2_e164:null,phone3_e164:null,phone4_e164:null,phone5_e164:null});
  expect(await env.DB.prepare('SELECT status,reason_key,name FROM import_child_rows WHERE id=?1').bind(child.json.id).first()).toEqual({status:'failed',reason_key:'job_failed_or_expired',name:null});
  expect(await n("SELECT COUNT(*) AS n FROM import_teacher_rows WHERE status='failed' AND name IS NULL AND reason_key='job_failed_or_expired'")).toBe(50);
  expect(await n("SELECT COUNT(*) AS n FROM import_teacher_rows WHERE status='pending' AND name='Fake Expired Teacher'")).toBe(1);
  expect(await env.DB.prepare('SELECT status,name FROM import_teacher_rows WHERE id=?1').bind(fresh.json.id).first()).toEqual({status:'pending',name:'Fake Fresh Teacher'});
  expect(await env.DB.prepare('SELECT status,parent_name FROM import_family_rows WHERE id=?1').bind(parent.id).first()).toEqual({status:'succeeded',parent_name:null});
  expect(await n('SELECT COUNT(*) AS n FROM teachers')).toBe(0);expect(await n('SELECT COUNT(*) AS n FROM children')).toBe(0);
  const audit=await env.DB.prepare("SELECT after_json FROM audit_log WHERE entity='import_teacher_rows' AND action='import_cleanup' AND entity_id LIKE 'fake_cleanup_%'").all<{after_json:string}>();
  expect(audit.results).toHaveLength(1);
  const detail=JSON.parse(audit.results[0]!.after_json);
  expect(Object.keys(detail).sort()).toEqual(['reason_key','row_ids']);
  expect(detail.reason_key).toBe('job_failed_or_expired');expect(detail.row_ids).toHaveLength(50);
  expect(new Set(detail.row_ids).size).toBe(50);
  expect(detail.row_ids.every((id:unknown)=>typeof id==='string'&&/^fake_cleanup_\d+$/.test(id))).toBe(true);
  expect((await runEvery5m(env,frt,now)).failed).toEqual([]);
  expect(await n("SELECT COUNT(*) AS n FROM import_teacher_rows WHERE status='failed' AND name IS NULL")).toBe(51);
  expect((await runEvery5m(env,frt,now)).failed).toEqual([]);
  expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity='import_teacher_rows' AND action='import_cleanup' AND entity_id LIKE 'fake_cleanup_%'")).toBe(2);
});
it('cleanup commit guard rolls back the whole batch if a selected failed job becomes eligible to run again',async()=>{
  const session=await req('POST','/imports','admin',{});expect(session.status).toBe(201);
  async function teacher(row:number,name:string){
    const r=await req('POST','/imports/'+session.json.id+'/teachers','admin',{row_number:row,cells:{name,gender:'female',max_weekly_minutes:60}});expect(r.status).toBe(202);return r.json;
  }
  const a=await teacher(1,'Fake Retry Teacher'),b=await teacher(2,'Fake Failed Teacher'),now=new Date();
  await env.DB.prepare("UPDATE jobs SET status='failed' WHERE id IN (?1,?2)").bind(a.job_id,b.job_id).run();
  const tx=new TxImpl({db:env.DB,module:teachersDef,actor:'cron:every5m',now:()=>now,runtimeCommitOnly:true});
  await cleanupRows({env,tx,now},'import_teacher_rows');
  await env.DB.prepare("UPDATE jobs SET status='queued' WHERE id=?1").bind(a.job_id).run();
  await expect(tx.commitByRuntime()).rejects.toThrow(/record changed/);
  expect(await env.DB.prepare('SELECT status,name FROM import_teacher_rows WHERE id=?1').bind(a.id).first()).toEqual({status:'pending',name:'Fake Retry Teacher'});
  expect(await env.DB.prepare('SELECT status,name FROM import_teacher_rows WHERE id=?1').bind(b.id).first()).toEqual({status:'pending',name:'Fake Failed Teacher'});
  expect((await runEvery5m(env,frt,now)).failed).toEqual([]);
  expect(await env.DB.prepare('SELECT status,name FROM import_teacher_rows WHERE id=?1').bind(a.id).first()).toEqual({status:'pending',name:'Fake Retry Teacher'});
  expect(await env.DB.prepare('SELECT status,name FROM import_teacher_rows WHERE id=?1').bind(b.id).first()).toEqual({status:'failed',name:null});
});
