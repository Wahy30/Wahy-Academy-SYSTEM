// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional local fixtures only; manual API creates, not import overrides.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { createCard, n, req, resetFamilies } from './support/families-harness';
beforeEach(resetFamilies);
// قرار المالك 8 ديسمبر: الرسالة عربية للموظف، والإشارة `possible_duplicate` في `reason` عشان أي واجهة تسأل «متأكد؟».
const duplicate={status:409,json:{error:{code:'conflict',reason:'possible_duplicate',message:'فيه سجل موجود بنفس البيانات. راجع الاسم أو الرقم قبل ما تحفظ.'}}};
async function confirmation(entity:'teachers'|'children',id:string) {
  const row=await env.DB.prepare("SELECT actor,json_extract(after_json,'$.confirm_duplicate') AS confirmed FROM audit_log WHERE entity=?1 AND entity_id=?2 AND action='create'").bind(entity,id).first();
  expect(row).toEqual({actor:'user:u_admin',confirmed:1});
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('manual teacher creation requires explicit confirmation for the same import name, including legacy Unicode',async()=>{
  const input={name:'Fake Café',gender:'female',max_weekly_minutes:600};
  const create=(name:string,extra:Record<string,unknown>={})=>req('POST','/teachers','admin',{...input,name,...extra});
  const first=await create(input.name);expect(first.status).toBe(201);
  // Legacy pre-NFC name, as covered by the import comparison.
  await env.DB.prepare('UPDATE teachers SET name=?2 WHERE id=?1').bind(first.json.teacher.id,'Fake Cafe\u0301').run();
  const before=await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity='teachers' AND action='create'");
  expect(await create('  FAKE CAFé  ')).toEqual(duplicate);
  expect(await create('Fake Café',{confirm_duplicate:false})).toEqual(duplicate);
  expect((await create('Fake Café',{confirm_duplicate:'true'})).status).toBe(400);
  expect(await n('SELECT COUNT(*) AS n FROM teachers')).toBe(1);
  expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity='teachers' AND action='create'")).toBe(before);
  const confirmed=await create('Fake Café',{confirm_duplicate:true});expect(confirmed.status).toBe(201);
  expect(confirmed.json.teacher.id).not.toBe(first.json.teacher.id);await confirmation('teachers',confirmed.json.teacher.id);
  const different=await create('Fake Distinct Teacher');expect(different.status).toBe(201);
  // No teacher-delete route exists; persist a genuine deleted row in the test DB.
  await env.DB.prepare('UPDATE teachers SET deleted_at=?2,updated_at=?2 WHERE id=?1').bind(different.json.teacher.id,new Date().toISOString()).run();
  expect((await create('Fake Distinct Teacher')).status).toBe(201);
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('manual child creation requires confirmation only within the same live family name set',async()=>{
  const a=await createCard('+12125550186'),b=await createCard('+12125550187'),path='/families/'+a.family.id+'/children';
  const create=(name:string,extra:Record<string,unknown>={})=>req('POST',path,'admin',{name,...extra});
  const first=await create('Fake Child');expect(first.status).toBe(201);
  const child=first.json.children[0];
  const before=await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity='children' AND action='create'");
  expect(await create('  FAKE CHILD  ')).toEqual(duplicate);
  expect(await create('Fake Child',{confirm_duplicate:false})).toEqual(duplicate);
  expect((await create('Fake Child',{confirm_duplicate:'true'})).status).toBe(400);
  expect(await n('SELECT COUNT(*) AS n FROM children WHERE family_id=?1',a.family.id)).toBe(1);
  expect(await n("SELECT COUNT(*) AS n FROM audit_log WHERE entity='children' AND action='create'")).toBe(before);
  const confirmed=await create('Fake Child',{confirm_duplicate:true});expect(confirmed.status).toBe(201);
  const other=confirmed.json.children.find((x:{id:string})=>x.id!==child.id);expect(other).toBeDefined();await confirmation('children',other.id);
  expect((await req('POST','/families/'+b.family.id+'/children','admin',{name:'Fake Child'})).status).toBe(201);
  const distinct=await create('Fake Distinct Child');expect(distinct.status).toBe(201);
  const removed=distinct.json.children.find((x:{name:string})=>x.name==='Fake Distinct Child');
  expect((await req('DELETE',path+'/'+removed.id,'admin',{expected_updated_at:removed.updated_at})).status).toBe(200);
  expect(await env.DB.prepare('SELECT deleted_at FROM children WHERE id=?1').bind(removed.id).first()).toMatchObject({deleted_at:expect.any(String)});
  expect((await create('Fake Distinct Child')).status).toBe(201);
});
