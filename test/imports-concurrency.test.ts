import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { runJobBatch } from '../src/worker/jobs';
import { createCard, frt, n, req, resetFamilies } from './support/families-harness';
beforeEach(async () => {
  // Staging rows reference children, families, teachers, users and jobs; remove them before the shared reset.
  await env.DB.batch(['import_child_rows', 'import_family_rows', 'import_teacher_rows'].map(t => env.DB.prepare('DELETE FROM ' + t)));
  await resetFamilies();
});
const cells=(phone:string)=>({phone,parent_name:'Fake Parent',source_key:'other',assignee_id:'u_sales',next_step:'Fake review',next_step_at:new Date(Date.now()+86400000).toISOString()});
async function stage(phone:string){const r=await req('POST','/imports','admin',{});expect(r.status).toBe(201);const s=await req('POST','/imports/'+r.json.id+'/families','admin',{row_number:1,cells:cells(phone)});expect(s.status).toBe(202);return s.json;}
it('two jobs validate the same normalized phone before either commit; loser retries without a second family',async()=>{
  const a=await stage('+1 (212) 555-0192'), b=await stage('12125550192'), real=env.DB;
  const proxy=Object.create(real) as D1Database;
  proxy.prepare=real.prepare.bind(real);
  let entered=false;
  proxy.batch=async stmts=>{
    if(!entered){entered=true;expect(await runJobBatch(env,frt,b.job_id)).toBe('done');}
    return real.batch(stmts);
  };
  expect(await runJobBatch({...env,DB:proxy},frt,a.job_id)).toBe('error');
  expect(await runJobBatch(env,frt,a.job_id)).toBe('done');
  expect(await n('SELECT COUNT(*) AS n FROM families')).toBe(1);
  expect(await n("SELECT COUNT(*) AS n FROM family_contacts WHERE phone_e164='+12125550192'")).toBe(1);
  expect(await n("SELECT COUNT(*) AS n FROM events WHERE name='family.created'")).toBe(1);
  expect(await n("SELECT COUNT(*) AS n FROM import_family_rows WHERE status='succeeded'")).toBe(2);
  expect(await n('SELECT COUNT(DISTINCT family_id) AS n FROM import_family_rows')).toBe(1);
});
it('reuses an existing family without overwriting; all contacts checked, ambiguous match rejected',async()=>{
  const a=await createCard('+12125550193',{parent_name:'Fake Original'}), b=await createCard('+12125550194');
  const s=await stage('12125550193');expect(await runJobBatch(env,frt,s.job_id)).toBe('done');
  const row=await env.DB.prepare('SELECT family_id,reason_key FROM import_family_rows WHERE id=?1').bind(s.id).first();
  expect(row).toEqual({family_id:a.family.id,reason_key:'existing_family_differs'});
  expect(await env.DB.prepare('SELECT parent_name FROM families WHERE id=?1').bind(a.family.id).first()).toEqual({parent_name:'Fake Original'});
  const r=await req('POST','/imports','admin',{});
  expect((await req('POST','/imports/'+r.json.id+'/families','admin',{row_number:1,cells:{...cells('+12125550193'),phone2:'+12125550194'}})).status).toBe(409);
  expect(await n('SELECT COUNT(*) AS n FROM families')).toBe(2);
  expect(b.family.id).not.toBe(a.family.id);
});
it('database UNIQUE rejects a second normalized contact even if application checks are bypassed',async()=>{
  const a=await createCard('+12125550197'), b=await createCard('+12125550198'), at=new Date().toISOString();
  await expect(env.DB.prepare("INSERT INTO family_contacts (id,family_id,phone_e164,relation,created_at,updated_at) VALUES ('fake_duplicate',?1,'+12125550197','other',?2,?2)").bind(b.family.id,at).run()).rejects.toThrow(/UNIQUE constraint failed: family_contacts.phone_e164/i);
  expect(await n("SELECT COUNT(*) AS n FROM family_contacts WHERE phone_e164='+12125550197'")).toBe(1);
  expect(a.family.id).not.toBe(b.family.id);
});
it('commit-time phone ownership snapshot prevents a stale existing-family reuse',async()=>{
  const a=await createCard('+12125550199'), b=await createCard('+12125550189'), s=await stage('+12125550199'), real=env.DB;
  const proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
  let raced=false;
  proxy.batch=async stmts=>{
    if(!raced){raced=true;await real.prepare("UPDATE family_contacts SET family_id=?1,is_primary=0 WHERE phone_e164='+12125550199'").bind(b.family.id).run();}
    return real.batch(stmts);
  };
  expect(await runJobBatch({...env,DB:proxy},frt,s.job_id)).toBe('error');
  expect(await runJobBatch(env,frt,s.job_id)).toBe('done');
  expect(await env.DB.prepare('SELECT status,reason_key,family_id FROM import_family_rows WHERE id=?1').bind(s.id).first()).toEqual({status:'failed',reason_key:'family_contact_conflict',family_id:a.family.id});
  expect(await n('SELECT COUNT(*) AS n FROM families')).toBe(2);
});
it.each(['teachers','children'] as const)('concurrent %s import cannot pass the commit-time name guard twice',async kind=>{
  const phone='+12125550183';
  async function stageSame(){
    const r=await req('POST','/imports','admin',{});expect(r.status).toBe(201);
    const id=r.json.id as string;
    if(kind==='children'){
      const family=await req('POST','/imports/'+id+'/families','admin',{row_number:1,cells:cells(phone)});
      expect(family.status).toBe(202);expect(await runJobBatch(env,frt,family.json.job_id)).toBe('done');
    }
    const input=kind==='teachers'?{name:'Fake Concurrent Teacher',gender:'female',max_weekly_minutes:60}:{family_row_number:1,name:'Fake Concurrent Child'};
    const result=await req('POST','/imports/'+id+'/'+kind,'admin',{row_number:1,cells:input});expect(result.status).toBe(202);return result.json;
  }
  const a=await stageSame(),b=await stageSame(),real=env.DB;
  const proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
  let entered=false;
  proxy.batch=async stmts=>{
    if(!entered){entered=true;expect(await runJobBatch(env,frt,b.job_id)).toBe('done');}
    return real.batch(stmts);
  };
  expect(await runJobBatch({...env,DB:proxy},frt,a.job_id)).toBe('error');
  expect(await runJobBatch(env,frt,a.job_id)).toBe('done');
  const table=kind==='teachers'?'import_teacher_rows':'import_child_rows',reason=kind==='teachers'?'duplicate_or_ambiguous_teacher':'duplicate_or_ambiguous_child';
  expect(await n('SELECT COUNT(*) AS n FROM '+kind)).toBe(1);
  expect(await env.DB.prepare('SELECT status,reason_key,name FROM '+table+' WHERE id=?1').bind(a.id).first()).toEqual({status:'failed',reason_key:reason,name:null});
  expect(await env.DB.prepare('SELECT status,name FROM '+table+' WHERE id=?1').bind(b.id).first()).toEqual({status:'succeeded',name:null});
});
