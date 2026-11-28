// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional fixtures. Real HTTP routes via the existing role-injection harness and actual job runner.
import { env } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import { runJobBatch } from '../src/worker/jobs';
import { createCard,frt,n,req,resetFamilies,future } from './support/families-harness';
import { call } from './support/harness';
beforeEach(async()=>{
 await env.DB.batch(['import_subscription_rows','import_child_rows','import_family_rows','import_teacher_rows','import_rejections'].map(t=>env.DB.prepare('DELETE FROM '+t)));
 await resetFamilies();
});
const duplicate='duplicate_or_ambiguous_child',phone='+12125550184';
const familyCells=()=>({phone,parent_name:'Fake Parent',source_key:'other',assignee_id:'u_sales',next_step:'Fake review',next_step_at:future()});
async function session(){const r=await req('POST','/imports','admin',{});expect(r.status).toBe(201);return '/imports/'+r.json.id;}
async function stageFamily(path:string){const r=await req('POST',path+'/families','admin',{row_number:1,cells:familyCells()});expect(r.status).toBe(202);expect(await runJobBatch(env,frt,r.json.job_id)).toBe('done');return r.json.id as string;}
async function stageChild(path:string,row_number:number,name:string){const r=await req('POST',path+'/children','admin',{row_number,cells:{family_row_number:1,name,birth_year:2018}});expect(r.status).toBe(202);return r.json as {id:string;job_id:string;status:string};}
it('child status distinguishes completed jobs from failed rows, with session-kind counts and fixed reasons',async()=>{
 const f=(await createCard(phone)).family.id;
 for(const name of ['Fake Existing One','Fake Existing Two'])expect((await req('POST','/families/'+f+'/children','admin',{name,birth_year:2018})).status).toBe(201);
 const path=await session(),familyId=await stageFamily(path),other=await session();
 await stageFamily(other);const unrelated=await stageChild(other,1,'Fake Existing One');expect(await runJobBatch(env,frt,unrelated.job_id)).toBe('done');
 const staged=await Promise.all(['  fake existing one  ','FAKE EXISTING TWO','Fake New Child'].map((name,i)=>stageChild(path,i+1,name)));
 const firstPath='/imports/children/'+staged[0]!.id;
 expect(await req('GET',firstPath,'admin')).toEqual({status:200,json:{id:staged[0]!.id,row_number:1,status:'pending',reason_key:null,succeeded_count:0,failed_count:0,failed_reasons:{}}});
 for(const row of staged){
  expect(await runJobBatch(env,frt,row.job_id)).toBe('done');
  expect(await env.DB.prepare('SELECT status FROM jobs WHERE id=?1').bind(row.job_id).first()).toEqual({status:'done'});
 }
 for(const [i,row] of staged.entries()){
  const p='/imports/children/'+row.id,r=await req('GET',p,'admin');
  expect(r).toEqual({status:200,json:{id:row.id,row_number:i+1,status:i<2?'failed':'succeeded',reason_key:i<2?duplicate:null,succeeded_count:1,failed_count:2,failed_reasons:{[duplicate]:2}}});
  expect((await req('GET',p,'owner')).status).toBe(404);
 }
 expect((await call(frt,'GET','/api'+firstPath,{token:'imports.manage'})).status).toBe(403);
 expect((await req('GET','/imports/families/'+familyId,'admin')).json).toMatchObject({status:'succeeded',succeeded_count:1,failed_count:0,failed_reasons:{}});
 expect((await req('GET','/imports/children/'+unrelated.id,'admin')).json).toMatchObject({status:'failed',succeeded_count:0,failed_count:1,failed_reasons:{[duplicate]:1}});
 const report=await req('GET',path+'/report','admin');expect(report.status).toBe(200);
 expect(report.json.by_kind.children).toMatchObject({total:3,succeeded:1,failed:2,pending:0,duplicates_rejected:2});
 expect(report.json.rows.filter((r:{kind:string})=>r.kind==='children')).toEqual([
  {kind:'children',row_number:1,status:'failed',reason_key:duplicate,origin:'server'},
  {kind:'children',row_number:2,status:'failed',reason_key:duplicate,origin:'server'},
  {kind:'children',row_number:3,status:'succeeded',reason_key:null,origin:'server'}
 ]);
 expect(await n('SELECT COUNT(*) AS n FROM children WHERE family_id=?1 AND deleted_at IS NULL',f)).toBe(3);
},120000);
