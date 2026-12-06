// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fictional fixtures only; no change to existing tests.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { createCard, req, resetFamilies } from './support/families-harness';
beforeEach(resetFamilies);

it('rejects malformed and empty family cursors, accepts the cursor returned by page one',async()=>{
  const a=await createCard('+12125550190'),b=await createCard('+12125550191'),ids=[a.family.id,b.family.id].sort().reverse();
  for(const cursor of ['','junk','A'.repeat(26),'0'+'I'.repeat(25),'0'+'a'.repeat(25),ids[0]+'\n']){
    expect(await req('GET','/families?cursor='+encodeURIComponent(cursor),'admin')).toMatchObject({status:400,json:{error:{code:'validation',message:'مؤشر الصفحة مش صالح. ارجع لأول القائمة وافتح الصفحة تاني.'}}});
  }
  const first=await req('GET','/families?limit=1','admin');expect(first.status).toBe(200);
  expect(first.json.families.map((x:{id:string})=>x.id)).toEqual([ids[0]]);expect(first.json.next_cursor).toBe(ids[0]);
  const second=await req('GET','/families?limit=1&cursor='+first.json.next_cursor,'admin');expect(second.status).toBe(200);
  expect(second.json.families.map((x:{id:string})=>x.id)).toEqual([ids[1]]);
  // بند 5 من دفعة الأرقام: إجمالي حقيقي بنفس الفلاتر — المؤشر مبيأثرش، وفلتر المرحلة بيأثر.
  expect(first.json.total).toBe(2);expect(second.json.total).toBe(2);
  const filtered=await req('GET','/families?stage=no_such_stage','admin');expect(filtered.status).toBe(200);expect(filtered.json.total).toBe(0);expect(filtered.json.families).toEqual([]);
});

const lookup=(phone:string)=>req('GET','/families/lookup?phone='+encodeURIComponent(phone),'admin');
const absent=(phone:string)=>({status:200,json:{phone_e164:phone,exists:false,family_id:null}});
const present=(phone:string,id:string)=>({status:200,json:{phone_e164:phone,exists:true,family_id:id}});
const softDelete=(id:string)=>env.DB.prepare('UPDATE families SET deleted_at=?2,updated_at=?2 WHERE id=?1').bind(id,new Date().toISOString()).run();

it('lookup hides a soft-deleted family while its reserved phone remains stored',async()=>{
  const phone='+12125550192',c=await createCard(phone),id=c.family.id;
  expect(await lookup(phone)).toEqual(present(phone,id));
  // No family-delete HTTP route exists; persist the actual soft-delete state.
  await softDelete(id);
  expect(await env.DB.prepare('SELECT deleted_at FROM families WHERE id=?1').bind(id).first()).toMatchObject({deleted_at:expect.any(String)});
  expect(await env.DB.prepare('SELECT family_id FROM family_contacts WHERE phone_e164=?1').bind(phone).first()).toEqual({family_id:id});
  expect(await lookup(phone)).toEqual(absent(phone));
});

it('real merge never returns the closed source and hides both numbers if the target closes',async()=>{
  const oldPhone='+12125550193',newPhone='+12125550194',s=await createCard(oldPhone),t=await createCard(newPhone);
  const source=(await req('GET','/families/'+s.family.id,'admin')).json.family,target=(await req('GET','/families/'+t.family.id,'admin')).json.family;
  expect((await req('POST','/families/'+target.id+'/merge','admin',{source_family_id:source.id,expected_updated_at:target.updated_at,source_expected_updated_at:source.updated_at})).status).toBe(200);
  expect(await env.DB.prepare('SELECT merged_into_id,deleted_at FROM families WHERE id=?1').bind(source.id).first()).toMatchObject({merged_into_id:target.id,deleted_at:expect.any(String)});
  expect(await env.DB.prepare('SELECT family_id FROM family_contacts WHERE phone_e164=?1').bind(oldPhone).first()).toEqual({family_id:target.id});
  expect(await lookup(oldPhone)).toEqual(present(oldPhone,target.id));expect(await lookup(newPhone)).toEqual(present(newPhone,target.id));
  await softDelete(target.id);
  expect(await lookup(oldPhone)).toEqual(absent(oldPhone));expect(await lookup(newPhone)).toEqual(absent(newPhone));
});

it('lookup hides an actually anonymized family after the real erase route',async()=>{
  const phone='+12125550195',c=await createCard(phone),id=c.family.id;
  expect(await lookup(phone)).toEqual(present(phone,id));
  const fresh=(await req('GET','/families/'+id,'admin')).json.family;
  expect((await req('POST','/families/'+id+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:fresh.updated_at})).status).toBe(200);
  expect(await env.DB.prepare('SELECT anonymized_at FROM families WHERE id=?1').bind(id).first()).toMatchObject({anonymized_at:expect.any(String)});
  expect(await lookup(phone)).toEqual(absent(phone));
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('lookup follows a raw merge chain to the live final card, then hides it after soft deletion',async()=>{
  const phone='+12125550198',a=await createCard('+12125550196',{assignee_id:'u_sales2'}),b=await createCard('+12125550197'),c=await createCard(phone);
  const markMerged=(src:string,tgt:string)=>env.DB.prepare('UPDATE families SET deleted_at=?3,merged_into_id=?2,updated_at=?3 WHERE id=?1').bind(src,tgt,new Date().toISOString()).run();
  await markMerged(c.family.id,b.family.id);await markMerged(b.family.id,a.family.id);
  expect(await env.DB.prepare('SELECT family_id FROM family_contacts WHERE phone_e164=?1').bind(phone).first()).toEqual({family_id:c.family.id});
  expect(await lookup(phone)).toEqual(present(phone,a.family.id));
  const salesLookup=()=>req('GET','/families/lookup?phone='+encodeURIComponent(phone),'sales');
  expect(await salesLookup()).toEqual({status:200,json:{phone_e164:phone,exists:true,family_id:null}});
  await softDelete(a.family.id);
  expect(await lookup(phone)).toEqual(absent(phone));expect(await salesLookup()).toEqual(absent(phone));
  expect(await env.DB.prepare('SELECT family_id FROM family_contacts WHERE phone_e164=?1').bind(phone).first()).toEqual({family_id:c.family.id});
});
