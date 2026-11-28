import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { normalizePhone, phoneDefaults } from '../src/shared/phone';
import { runJobBatch } from '../src/worker/jobs';
import { cardInput, createCard, frt, future, n, req, resetFamilies } from './support/families-harness';

// Reuse the fictional Egyptian format fixture from src/shared/phone-localized.test.ts.
const canonical='+201000000001';
const forms=['01000000001','+201000000001','00201000000001','٠١٠٠٠٠٠٠٠٠١','۰۱۰۰۰۰۰۰۰۰۱',' 0100 000-0001 ','+20 (10) 0000-0001','٠٠٢٠ ١٠-٠٠٠٠-٠٠٠١','+20 0100-000-0001'];
const defaults={country:'EG',timezone:'Africa/Cairo',outOfMarket:true};
beforeEach(async()=>{
  await env.DB.batch(['import_child_rows','import_family_rows','import_teacher_rows'].map(t=>env.DB.prepare('DELETE FROM '+t)));
  await resetFamilies();
});
const query=(input:string)=>'?phone='+encodeURIComponent(input);
async function assertLookup(id:string){
  for(const input of forms){
    expect(await req('GET','/families/lookup'+query(input),'admin')).toEqual({status:200,json:{phone_e164:canonical,exists:true,family_id:id}});
    const list=await req('GET','/families'+query(input),'admin');
    expect(list.status).toBe(200);expect(list.json.families).toHaveLength(1);
    expect(list.json.families[0]).toMatchObject({id,primary_phone:canonical});
  }
}

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('legacy Egyptian spellings share one canonical family contact and lookup identity',async()=>{
  for(const input of forms){
    expect(normalizePhone(input)).toBe(canonical);
    expect(phoneDefaults(normalizePhone(input))).toEqual(defaults);
  }
  const f=await createCard(forms[0]!);
  expect(f.family).toMatchObject({country:'EG',timezone:'Africa/Cairo',out_of_market:true});
  expect(f.contacts[0].phone_e164).toBe(canonical);
  await assertLookup(f.family.id);
  for(const input of forms)expect((await req('POST','/families','admin',cardInput(input))).status).toBe(409);
  const repeated=await req('POST','/families','admin',cardInput(forms[0]!,{contacts:[{phone:forms[0]},{phone:forms[3]}]}));
  expect(repeated.status).toBe(400);
  expect(await n('SELECT COUNT(*) AS n FROM families')).toBe(1);
  expect(await n('SELECT COUNT(*) AS n FROM family_contacts')).toBe(1);
  expect(await env.DB.prepare('SELECT phone_e164 FROM family_contacts WHERE family_id=?1').bind(f.family.id).first()).toEqual({phone_e164:canonical});
  // Preserve families.test.ts raw-plus contract; callers must percent-encode international +.
  expect((await req('GET','/families/lookup?phone=+201000000001','admin')).status).toBe(400);
},120000);

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('family import normalizes each spelling before staging and reuses the same card after job commit',async()=>{
  const opened=await req('POST','/imports','admin',{});expect(opened.status).toBe(201);
  const path='/imports/'+opened.json.id+'/families',cells={parent_name:'Fake Parent',source_key:'other',assignee_id:'u_sales',next_step:'Fake review',next_step_at:future()};
  let familyId:string|null=null;
  for(const [i,input] of forms.entries()){
    const staged=await req('POST',path,'admin',{row_number:i+1,cells:{...cells,phone:input}});
    expect(staged.status).toBe(202);
    const id=staged.json.id;
    expect(await env.DB.prepare('SELECT phone_e164,family_id FROM import_family_rows WHERE id=?1').bind(id).first()).toEqual({phone_e164:canonical,family_id:familyId});
    expect(await runJobBatch(env,frt,staged.json.job_id)).toBe('done');
    const row=await env.DB.prepare('SELECT family_id,status,phone_e164 FROM import_family_rows WHERE id=?1').bind(id).first<{family_id:string;status:string;phone_e164:string|null}>();
    expect(row).toMatchObject({status:'succeeded',phone_e164:null});
    expect(row?.family_id).toEqual(expect.any(String));
    if(familyId===null)familyId=row!.family_id;
    expect(row?.family_id).toBe(familyId);
    expect(await n('SELECT COUNT(*) AS n FROM families')).toBe(1);
    expect(await n('SELECT COUNT(*) AS n FROM family_contacts')).toBe(1);
  }
  expect(familyId).not.toBeNull();
  await assertLookup(familyId!);
  expect((await req('POST','/families','admin',cardInput(forms[3]!))).status).toBe(409);
  expect((await req('POST',path,'admin',{row_number:forms.length+1,cells:{...cells,phone:forms[0],phone2:forms[2]}})).status).toBe(400);
  expect(await n('SELECT COUNT(*) AS n FROM import_family_rows')).toBe(forms.length);
},120000);
