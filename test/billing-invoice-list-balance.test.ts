// Invoice list shows family name and the amount still due; two equal installments with a human acknowledgment. Fictional data.
import { env } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { createCard,frt,resetFamilies } from './support/families-harness';
import { call } from './support/harness';
import { list as listBilling,type Ctx } from '../src/modules/billing/service';

beforeEach(async()=>{await env.DB.batch(['payment_allocations','invoice_lines','payments','invoices'].map(t=>env.DB.prepare('DELETE FROM '+t)));await resetFamilies();});
const at=new Date(Date.now()-3600000).toISOString();
async function invoice(f:string,total:number){const i=ulid();await env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-11-01','2026-12-01','2026-11-05','USD',?3,0,?3,'open',?4,?4)").bind(i,f,total,at).run();return i;}
const pay=(f:string,i:string,n:number,k:string,ack?:true)=>call(frt,'POST','/api/billing/payments',{role:'admin',body:{family_id:f,amount:n,currency:'USD',paid_at:at,idempotency_key:'00000000-0000-4000-8000-'+k.padStart(12,'0'),txn_ref:null,allocations:[{invoice_id:i,amount:n}],...(ack?{duplicate_ack:true}:{})}});
const list=async(role:'admin'|'owner'='admin',token?:string)=>{const r=await call(frt,'GET','/api/billing/invoices',token?{token}:{role});expect(r.status).toBe(200);return (await r.json<{rows:Record<string,unknown>[]}>()).rows;};

it('QA-I13: 24000 invoice paid in two equal 12000 installments; the second needs an explicit acknowledgment',async()=>{
  const f=(await createCard('+12125550191',{parent_name:'Fictional Parent'})).family.id,i=await invoice(f,24000);
  expect((await pay(f,i,12000,'1')).status).toBe(200);
  let [row]=await list();
  expect(row).toMatchObject({id:i,family_name:'Fictional Parent',total:24000,status:'partial',paid_amount:12000,remaining:12000});
  const warn=await pay(f,i,12000,'2');expect(warn.status).toBe(409);expect(await warn.json()).toEqual({error:{code:'conflict',message:'possible duplicate'}});
  const second=await pay(f,i,12000,'2',true);expect(second.status).toBe(200);
  // Same key, body differs only by duplicate_ack: the 409 wrote nothing, so this is the first write for that key.
  // The fingerprint excludes duplicate_ack, so a later retry of either body replays the same payment.
  const id=(await second.json<{payment_id:string}>()).payment_id;
  for(const ack of [true,undefined] as const){const again=await pay(f,i,12000,'2',ack);expect(again.status).toBe(200);expect((await again.json<{payment_id:string}>()).payment_id).toBe(id);}
  expect((await env.DB.prepare("SELECT COUNT(*) n FROM payments WHERE family_id=?1").bind(f).first<{n:number}>())!.n).toBe(2);
  expect(await env.DB.prepare("SELECT 1 FROM audit_log WHERE entity='payments' AND entity_id=?1 AND after_json LIKE '%duplicate_ack%'").bind(id).first()).not.toBeNull();
  [row]=await list('owner');
  expect(row).toMatchObject({status:'paid',paid_amount:24000,remaining:0});
  expect(row).not.toHaveProperty('allocated');
});

it('service tokens get no family name',async()=>{
  const f=(await createCard('+12125550192',{parent_name:'Fictional Parent'})).family.id;await invoice(f,5000);
  expect((await list('admin','billing.read'))[0]).toMatchObject({family_name:null,remaining:5000,paid_amount:0});
});

it('family_name only for owner/admin, even if another role were given billing.read',async()=>{
  const f=(await createCard('+12125550193',{parent_name:'Fictional Parent'})).family.id;await invoice(f,5000);
  const ctx=(role:'admin'|'sales'):Ctx=>({db:env.DB,now:new Date(),tx:undefined as never,auth:{principal:{kind:'user',userId:'u_'+role,role},permission:'billing.read',scope:'all'}});
  expect((await listBilling(ctx('admin'),'invoices',{})).rows[0]).toMatchObject({family_name:'Fictional Parent'});
  expect((await listBilling(ctx('sales'),'invoices',{})).rows[0]).toMatchObject({family_name:null});
});
