// A06 — issued invoice amount immutability; fictional data only.
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import { record,type Ctx } from '../src/modules/billing/service';
import { issueInvoice } from '../src/modules/billing/invoice-issuance';
import { DISCOUNT_CAP_KEY } from '../src/modules/billing/invoice-drafts';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';
const at='2026-11-15T12:00:00.000Z',now=new Date(at);
const admin:Principal={kind:'user',userId:'u_admin',role:'admin'},owner:Principal={kind:'user',userId:'u_owner',role:'owner'};
function ctx(p:Principal=admin,db=env.DB):Ctx{return {db,now,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>now})};}
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const run=(sql:string,...args:unknown[])=>stmt(sql,...args).run();
const snapshot=()=>Promise.all(['invoices','invoice_lines','invoice_issuances','invoice_drafts','invoice_draft_lines','invoice_draft_history','audit_log','events'].map(async t=>(await stmt('SELECT * FROM '+t+' ORDER BY id').all()).results));
async function setCap(key:string,value:unknown){
  const raw=JSON.stringify(value),existing=await stmt('SELECT id FROM settings WHERE key=?1 AND deleted_at IS NULL',key).first<{id:string}>();
  if(existing)await run('UPDATE settings SET value_json=?2,updated_at=?3 WHERE id=?1',existing.id,raw,at);
  else await run('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)',ulid(),key,raw,at);
}
async function fixture(){
  const f=(await createCard('+12025550192')).family.id,t=ulid(),child=ulid(),sub=ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake QA Teacher','male',600,?2,?2)",t,at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake QA Child',?3,?3)",child,f,at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-01-01','Africa/Cairo',?5,?5)",sub,child,f,t,at);
  return {f,sub};
}
type Fixture=Awaited<ReturnType<typeof fixture>>;
function input(f:Fixture,discount_total:number,period_start='2026-01-01',period_end='2026-02-01',subtotal=1000){return {family_id:f.f,period_start,period_end,due_date:period_start,currency:'USD' as const,subtotal,discount_total,total:subtotal-discount_total,idempotency_key:crypto.randomUUID(),lines:[{subscription_id:f.sub,currency:'USD' as const,amount:subtotal,discount_amount:discount_total}]};}
it('A06 rejects UPDATE and REPLACE of receipted legacy invoice money, preserving settlement and historical replay',async()=>{
  await resetFamilies();const f=await fixture(),v=input(f,200),r=await issueInvoice(ctx(),v),id=r.invoice_id;
  const before=await snapshot();
  const attempts=[
    stmt('UPDATE invoices SET discount_total=900,total=100 WHERE id=?1',id),
    stmt('INSERT OR REPLACE INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,created_by,updated_at,deleted_at) SELECT id,family_id,period_start,period_end,due_date,currency,subtotal,900,100,status,created_at,created_by,updated_at,deleted_at FROM invoices WHERE id=?1',id),
    stmt('UPDATE invoices SET subtotal=1100,total=900 WHERE id=?1',id),
    stmt('INSERT OR REPLACE INTO invoices SELECT * FROM invoices WHERE id=?1',id)
  ];
  for(const attempt of attempts){
    await expect(attempt.run()).rejects.toThrow(/billing_issuance_immutable/);
    expect(await snapshot()).toEqual(before);
  }
  await setCap(DISCOUNT_CAP_KEY,1000);
  await run('UPDATE invoices SET discount_total=discount_total,updated_at=?2 WHERE id=?1',id,'2026-11-15T13:00:00.000Z');
  const stable=await snapshot();expect(await issueInvoice(ctx(),v)).toEqual(r);expect(await snapshot()).toEqual(stable);
  await record(ctx(),{family_id:f.f,amount:100,currency:'USD',paid_at:at,idempotency_key:crypto.randomUUID(),allocations:[{invoice_id:id,amount:100}]});
  expect(await stmt('SELECT subtotal,discount_total,total,status FROM invoices WHERE id=?1',id).first()).toEqual({subtotal:1000,discount_total:200,total:800,status:'partial'});
},120000);
