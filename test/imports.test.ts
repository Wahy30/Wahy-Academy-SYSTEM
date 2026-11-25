import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { scopeFor } from '../src/contracts/permissions';
import { runJobBatch } from '../src/worker/jobs';
import { call } from './support/harness';
import { frt, n, req, resetFamilies } from './support/families-harness';
export const fakeFamily = (phone='+12125550191') => ({phone,parent_name:'Fake Parent',source_key:'other',assignee_id:'u_sales',next_step:'Fake review',next_step_at:new Date(Date.now()+86400000).toISOString()});
async function session(){const r=await req('POST','/imports','admin',{});expect(r.status).toBe(201);return r.json.id as string;}
beforeEach(async () => {
  // Staging rows reference children, families, teachers, users and jobs; remove them before the shared reset.
  await env.DB.batch(['import_child_rows', 'import_family_rows', 'import_teacher_rows'].map(t => env.DB.prepare('DELETE FROM ' + t)));
  await resetFamilies();
});
describe('Task 8a import foundation',()=>{
  it('only owner/admin may import; service token with the permission is refused',async()=>{
    for(const role of ['sales','marketing','coordinator','teacher'] as const){
      expect(scopeFor(role,'imports.manage')).toBeNull();
      expect((await req('POST','/imports',role,{})).status).toBe(403);
      expect((await req('POST','/imports/fake/families',role,{row_number:1,cells:fakeFamily()})).status).toBe(403);
      expect((await req('GET','/imports/families/fake',role)).status).toBe(403);
    }
    expect(scopeFor('owner','imports.manage')).toBe('all');expect(scopeFor('admin','imports.manage')).toBe('all');
    expect((await req('POST','/imports',null,{})).status).toBe(401);
    const r=await call(frt,'POST','/api/imports',{token:'imports.manage',body:{}});expect(r.status).toBe(403);
    expect((await req('POST','/imports','owner',{})).status).toBe(201);
  });
  it('stages and imports teacher, family and child in owner-owned jobs; replay cannot duplicate',async()=>{
    const id=await session();
    const teacher=await req('POST','/imports/'+id+'/teachers','admin',{row_number:1,cells:{name:'Fake Teacher',gender:'female',user_id:'u_teacher',max_weekly_minutes:60,subjects:['tajweed'],languages:['ar']}});
    expect(teacher.status).toBe(202);expect(await n('SELECT COUNT(*) AS n FROM teachers')).toBe(0);
    expect(await runJobBatch(env,frt,teacher.json.job_id)).toBe('done');
    expect(await n("SELECT COUNT(*) AS n FROM teachers WHERE user_id='u_teacher'")).toBe(1);
    const family=await req('POST','/imports/'+id+'/families','admin',{row_number:1,cells:fakeFamily()});expect(family.status).toBe(202);
    const childCells={family_row_number:1,name:'Fake Child',birth_year:2018};
    expect((await req('POST','/imports/'+id+'/children','admin',{row_number:1,cells:childCells})).status).toBe(409);
    expect(await runJobBatch(env,frt,family.json.job_id)).toBe('done');
    const child=await req('POST','/imports/'+id+'/children','admin',{row_number:1,cells:childCells});expect(child.status).toBe(202);
    expect(await runJobBatch(env,frt,child.json.job_id)).toBe('done');
    expect(await runJobBatch(env,frt,child.json.job_id)).toBe('skipped');
    expect((await req('POST','/imports/'+id+'/children','admin',{row_number:1,cells:childCells})).status).toBe(409);
    expect(await n('SELECT COUNT(*) AS n FROM children')).toBe(1);
    expect(await n('SELECT COUNT(*) AS n FROM families')).toBe(1);
    expect((await env.DB.prepare('PRAGMA foreign_key_check').all()).results).toEqual([]);
    expect((await req('GET','/imports/children/'+child.json.id,'admin')).json.status).toBe('succeeded');
    expect((await req('GET','/imports/children/'+child.json.id,'owner')).status).toBe(404);
  });
  it('rejects unknown columns, invalid teachers and missing family fields without staging',async()=>{
    const id=await session();
    expect((await req('POST','/imports/'+id+'/families','admin',{row_number:1,cells:{...fakeFamily(),unknown:'Fake'}})).status).toBe(400);
    expect((await req('POST','/imports/'+id+'/families','admin',{row_number:1,cells:{phone:'+12125550191'}})).status).toBe(400);
    expect((await req('POST','/imports/'+id+'/teachers','admin',{row_number:1,cells:{name:'Fake Teacher',gender:'female',user_id:'u_sales',max_weekly_minutes:60}})).status).toBe(400);
    expect(await n('SELECT COUNT(*) AS n FROM import_family_rows')).toBe(0);
    expect(await n('SELECT COUNT(*) AS n FROM import_teacher_rows')).toBe(0);
  });
});
it('repeated imports reject ambiguous teacher and child names but allow distinct records',async()=>{
  const familyCells=fakeFamily('+12125550184');
  async function importRows(teacherName:string,childName:string,phoneCells=familyCells){
    const id=await session();
    const teacher=await req('POST','/imports/'+id+'/teachers','admin',{row_number:1,cells:{name:teacherName,gender:'female',max_weekly_minutes:60}});
    const family=await req('POST','/imports/'+id+'/families','admin',{row_number:1,cells:phoneCells});
    expect(teacher.status).toBe(202);expect(family.status).toBe(202);
    expect(await runJobBatch(env,frt,teacher.json.job_id)).toBe('done');
    expect(await runJobBatch(env,frt,family.json.job_id)).toBe('done');
    const child=await req('POST','/imports/'+id+'/children','admin',{row_number:1,cells:{family_row_number:1,name:childName,birth_year:2018}});
    expect(child.status).toBe(202);expect(await runJobBatch(env,frt,child.json.job_id)).toBe('done');
    return {teacher:teacher.json.id as string,child:child.json.id as string};
  }
  const first=await importRows('Fake Teacher','Fake Child');
  const repeated=await importRows('Fake Teacher','Fake Child');
  const normalized=await importRows('  fake teacher  ','  fake child  ');
  const distinct=await importRows('Fake Other Teacher','Fake Other Child');
  for(const [table,key,reason] of [['import_teacher_rows','teacher','duplicate_or_ambiguous_teacher'],['import_child_rows','child','duplicate_or_ambiguous_child']] as const){
    for(const id of [first[key],distinct[key]])expect(await env.DB.prepare('SELECT status,name FROM '+table+' WHERE id=?1').bind(id).first()).toEqual({status:'succeeded',name:null});
    for(const id of [repeated[key],normalized[key]])expect(await env.DB.prepare('SELECT status,reason_key,name FROM '+table+' WHERE id=?1').bind(id).first()).toEqual({status:'failed',reason_key:reason,name:null});
  }
  expect(await n('SELECT COUNT(*) AS n FROM families')).toBe(1);
  expect(await n('SELECT COUNT(*) AS n FROM children')).toBe(2);
  expect(await n('SELECT COUNT(*) AS n FROM teachers')).toBe(2);
  // Same child name in a different family is not a collision; the global teacher check still applies.
  const other=await importRows('Fake Teacher','Fake Child',fakeFamily('+12125550185'));
  expect(await env.DB.prepare('SELECT status FROM import_child_rows WHERE id=?1').bind(other.child).first()).toEqual({status:'succeeded'});
  expect(await env.DB.prepare('SELECT status,reason_key FROM import_teacher_rows WHERE id=?1').bind(other.teacher).first()).toEqual({status:'failed',reason_key:'duplicate_or_ambiguous_teacher'});
  expect(await n('SELECT COUNT(*) AS n FROM children')).toBe(3);
  expect(await n('SELECT COUNT(*) AS n FROM teachers')).toBe(2);
});
