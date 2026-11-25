import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { runJobBatch } from '../src/worker/jobs';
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
