import { applyD1Migrations, env } from 'cloudflare:test';
import { expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { createCard, req, resetFamilies } from './support/families-harness';

// Same tracked local D1 migration runner as apply-migrations.ts and migration-idempotent.test.ts.
// No local export/restore helper exists; this is a migration-replay check, NOT a Time Travel or fresh-DB restore.
const tables=['users','settings','families','family_contacts','children','qualification_answers','family_objections','stage_history','teachers','trials','subscriptions','schedules','lessons','tasks','events','jobs','audit_log','invoices','payments','payment_allocations'] as const;
type Row=Record<string,unknown>;
const rows=async(table:typeof tables[number])=>(await env.DB.prepare('SELECT * FROM '+table+' ORDER BY id').all<Row>()).results;
async function snapshot(){
  return Promise.all(tables.map(async table=>{
    const data=await rows(table);
    return {table,count:data.length,rows:data};
  }));
}
const schema=async()=>(await env.DB.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type,name").all()).results;
const fkCheck=async()=>expect((await env.DB.prepare('PRAGMA foreign_key_check').all()).results).toEqual([]);

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('migration replay preserves local fixture counts, rows, schema and family anonymization protections',async()=>{
  await resetFamilies();
  const erased=await createCard('+12125550180',{notes:'Fake erased note'}),live=await createCard('+12125550181',{notes:'Fake live note'});
  for(const f of [erased,live]){
    const child=await req('POST','/families/'+f.family.id+'/children','admin',{name:'Fake Child',notes:'Fake child note'});
    expect(child.status).toBe(201);
  }
  const id=erased.family.id,liveId=live.family.id,stamp=new Date().toISOString();
  await env.DB.prepare("INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,'system.backup.restore_check',?2,?3,?3)").bind(ulid(),JSON.stringify('fictional-local-restore-marker'),stamp).run();
  const card=await req('GET','/families/'+id,'admin');expect(card.status).toBe(200);
  expect((await req('POST','/families/'+id+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:card.json.family.updated_at})).status).toBe(200);
  const f=()=>env.DB.prepare('SELECT anonymized_at,notes,parent_name,email,next_step FROM families WHERE id=?1').bind(id).first();
  const blocked=async()=>{
    const prior=await f();
    expect(prior).toMatchObject({anonymized_at:expect.any(String),notes:null,parent_name:null,email:null,next_step:'[REDACTED]'});
    for(const sql of ["UPDATE families SET notes='Fake restored text' WHERE id=?1","UPDATE families SET parent_name='Fake restored name' WHERE id=?1","UPDATE families SET anonymized_at=NULL WHERE id=?1","UPDATE children SET notes='Fake restored child text' WHERE family_id=?1"])
      await expect(env.DB.prepare(sql).bind(id).run()).rejects.toThrow(/family_anonymized/);
    expect(await f()).toEqual(prior);
    expect(await env.DB.prepare('SELECT name,notes FROM children WHERE family_id=?1').bind(id).first()).toEqual({name:'[REDACTED]',notes:null});
  };
  await blocked();await fkCheck();
  const before=await snapshot(),objects=await schema();
  // users = STAFF في test/support/families-harness (٩) + u_accountant (١). الرقم ده بيثبت إن الفيكستشر موجود مش أكتر؛
  // المقارنة الحقيقية بعد إعادة الـmigrations هي snapshot كامل تحت.
  expect(Object.fromEntries(before.map(t=>[t.table,t.count]))).toMatchObject({users:10,families:2,family_contacts:2,children:2});
  expect(before.find(t=>t.table==='audit_log')!.count).toBeGreaterThan(0);
  expect(objects).toEqual(expect.arrayContaining([expect.objectContaining({type:'trigger',name:'families_anonymized_guard'}),expect.objectContaining({type:'trigger',name:'children_anonymized_update'})]));
  await applyD1Migrations(env.DB,env.TEST_MIGRATIONS);
  expect(await snapshot()).toEqual(before);expect(await schema()).toEqual(objects);await fkCheck();
  await blocked();
  expect(await snapshot()).toEqual(before);
  // Positive control: ordinary text updates on a live family still work.
  await env.DB.prepare("UPDATE families SET notes='Fake allowed text' WHERE id=?1").bind(liveId).run();
  expect(await env.DB.prepare('SELECT notes FROM families WHERE id=?1').bind(liveId).first()).toEqual({notes:'Fake allowed text'});
  await fkCheck();
},120000);
