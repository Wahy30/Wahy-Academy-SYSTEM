// Fictional HTTP projection probes. Characterization is not approval of data access.
import { env } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { createCard,req,resetFamilies } from './support/families-harness';

beforeEach(resetFamilies);
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);

it('R24-01 characterization: marketing family detail currently returns the full family row but omits contact phones',async()=>{
 const phone='+12025550171',email='fictional.r24@example.test',notes='Fictional R24 private note';
 const card=await createCard(phone,{email}),id=card.family.id;
 const patched=await req('PATCH','/families/'+id,'admin',{notes,expected_updated_at:card.family.updated_at});
 expect(patched.status).toBe(200);
 const stored=await stmt('SELECT * FROM families WHERE id=?1',id).first<Record<string,unknown>>();
 expect(stored).not.toBeNull();expect(stored).toMatchObject({id,email,notes});
 const admin=await req('GET','/families/'+id,'admin'),marketing=await req('GET','/families/'+id,'marketing');
 expect(admin.status).toBe(200);expect(marketing.status).toBe(200);
 const family={...stored,out_of_market:stored!.out_of_market===1,contact_opt_out:stored!.contact_opt_out===1};
 expect(admin.json.family).toEqual(family);expect(marketing.json.family).toEqual(family);
 expect(marketing.json.family).toMatchObject({id,email,notes});
 expect(admin.json.contacts).toHaveLength(1);expect(admin.json.contacts[0].phone_e164).toBe(phone);
 expect(marketing.json.contacts).toHaveLength(1);
 const {phone_e164,...contact}=admin.json.contacts[0];
 expect(phone_e164).toBe(phone);expect(marketing.json.contacts[0]).toEqual(contact);
 expect(marketing.json.contacts[0]).not.toHaveProperty('phone_e164');
 expect(JSON.stringify(marketing.json)).not.toContain(phone);
 // Owner decision pending: update this characterization if a narrower projection is approved.
});

it('R24-02 regression: sales and coordinator subscription detail omit all three financial fields',async()=>{
 const f=await createCard('+12025550172'),familyId=f.family.id;
 const child=await req('POST','/families/'+familyId+'/children','admin',{name:'Fictional R24 child'});
 expect(child.status).toBe(201);
 const childId=child.json.children[0].id as string,teacherId=ulid(),priceId=ulid(),subId=ulid(),at='2026-02-01T12:00:00.000Z',amount=4321;
 await env.DB.batch([
  stmt("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fictional R24 teacher','female',600,?2,?2)",teacherId,at),
  stmt("INSERT INTO price_list(id,package_id,currency,amount,effective_from,created_at,updated_at) VALUES(?1,'pkg_m30_w2','USD',?2,'2026-02-01',?3,?3)",priceId,amount,at),
  stmt("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,price_list_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',?5,?6,'USD','2026-02-01','Africa/Cairo',?7,?7)",subId,childId,familyId,teacherId,priceId,amount,at)
 ]);
 const path='/subscriptions/'+subId,admin=await req('GET',path,'admin');
 expect(admin.status).toBe(200);expect(admin.json.subscription).toMatchObject({id:subId,child_id:childId,family_id:familyId,teacher_id:teacherId,agreed_amount:amount,price_list_id:priceId,currency:'USD'});
 for(const role of ['sales','coordinator'] as const){
  const response=await req('GET',path,role);
  expect(response.status,role).toBe(200);expect(response.json.subscription,role).toMatchObject({id:subId,child_id:childId,family_id:familyId,teacher_id:teacherId,status:'active'});
  for(const key of ['agreed_amount','price_list_id','currency'])expect(response.json.subscription,role).not.toHaveProperty(key);
 }
});
