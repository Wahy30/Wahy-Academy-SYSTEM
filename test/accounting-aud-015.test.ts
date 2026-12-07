// AUD-015 — ported legacy cap probe with real receipt guard, policy race and replay controls. Fictional data only.
import { env } from 'cloudflare:test';
import { expect,it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import type { Ctx } from '../src/modules/billing/service';
import { issueInvoice } from '../src/modules/billing/invoice-issuance';
import { createInvoiceDraft,DISCOUNT_CAP_KEY,OWNER_DISCOUNT_CAP_KEY } from '../src/modules/billing/invoice-drafts';
import { ulid } from '../src/shared/ulid';
import { createCard,resetFamilies } from './support/families-harness';
const at='2026-11-15T12:00:00.000Z',now=new Date(at);
const admin:Principal={kind:'user',userId:'u_admin',role:'admin'},owner:Principal={kind:'user',userId:'u_owner',role:'owner'};
function ctx(p:Principal=admin,db=env.DB):Ctx{return {db,now,auth:authorize(p,'billing.recordPayment')!,tx:new TxImpl({db,module:def,actor:p.kind==='user'?`user:${p.userId}`:`service:${p.tokenId}`,now:()=>now})};}
const stmt=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args);
const run=(sql:string,...args:unknown[])=>stmt(sql,...args).run();
const snapshot=()=>Promise.all(['invoices','invoice_lines','invoice_issuances','invoice_drafts','invoice_draft_lines','invoice_draft_history','audit_log','events'].map(async t=>(await stmt('SELECT * FROM '+t+' ORDER BY id').all()).results));
async function unchanged(fn:()=>Promise<unknown>,code:'validation'|'conflict',message?:string){const before=await snapshot();await expect(fn()).rejects.toMatchObject(message===undefined?{code}:{code,message});expect(await snapshot()).toEqual(before);}
// 7 ديسمبر 2026 (ملاحظة المختبر): الخصم فوق السقف بقى سبب خاص + رسالة فيها السقف الحقيقي،
// فالاختبار بيتحقق من كود السبب بدل النص الإنجليزي القديم — أقوى ومش مربوط بصياغة.
async function capExceeded(fn:()=>Promise<unknown>){const before=await snapshot();await expect(fn()).rejects.toMatchObject({code:'validation',reasonCode:'discount_over_cap'});expect(await snapshot()).toEqual(before);}
async function setCap(key:string,value:unknown){
  const raw=JSON.stringify(value),existing=await stmt('SELECT id FROM settings WHERE key=?1 AND deleted_at IS NULL',key).first<{id:string}>();
  if(existing)await run('UPDATE settings SET value_json=?2,updated_at=?3 WHERE id=?1',existing.id,raw,at);
  else await run('INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)',ulid(),key,raw,at);
}
async function fixture(){
  const f=(await createCard('+12025550191')).family.id,t=ulid(),child=ulid(),sub=ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake QA Teacher','male',600,?2,?2)",t,at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake QA Child',?3,?3)",child,f,at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-01-01','Africa/Cairo',?5,?5)",sub,child,f,t,at);
  return {f,sub};
}
type Fixture=Awaited<ReturnType<typeof fixture>>;
function input(f:Fixture,discount_total:number,period_start='2026-01-01',period_end='2026-02-01',subtotal=1000){return {family_id:f.f,period_start,period_end,due_date:period_start,currency:'USD' as const,subtotal,discount_total,total:subtotal-discount_total,idempotency_key:crypto.randomUUID(),lines:[{subscription_id:f.sub,currency:'USD' as const,amount:subtotal,discount_amount:discount_total}]};}
async function rawIssue(f:Fixture,discount:number,actor:string,subtotal=1000){
  const id=ulid(),v=input(f,discount,'2026-08-01','2026-09-01',subtotal),hash=crypto.randomUUID().replace(/-/g,'').repeat(2);
  await env.DB.batch([
    stmt("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?3,'USD',?5,?6,?7,'open',?8,?9,?8)",id,f.f,v.period_start,v.period_end,v.subtotal,v.discount_total,v.total,at,actor),
    stmt("INSERT INTO invoice_lines(id,invoice_id,subscription_id,currency,amount,discount_amount,created_at,created_by,updated_at) VALUES(?1,?2,?3,'USD',?4,?5,?6,?7,?6)",ulid(),id,f.sub,subtotal,discount,at,actor),
    stmt('INSERT INTO invoice_issuances(id,invoice_id,idempotency_key_hash,request_hash,created_at,created_by) VALUES(?1,?2,?3,?3,?4,?5)',ulid(),id,hash,at,actor)
  ]);return id;
}
async function rawRefused(fn:()=>Promise<unknown>){const before=await snapshot();await expect(fn()).rejects.toThrow(/billing_issuance_conflict/);expect(await snapshot()).toEqual(before);}
it('AUD-015 legacy issuance enforces the same discount cap as drafts without changing historical replay',async()=>{
  await resetFamilies();const f=await fixture(),over=input(f,900),valid=input(f,200,'2026-02-01','2026-03-01');
  await capExceeded(()=>createInvoiceDraft(ctx(),{family_id:f.f,period_start:over.period_start,period_end:over.period_end,due_date:over.due_date,currency:'USD',discount:{mode:'amount',value:900},lines:[{subscription_id:f.sub,currency:'USD',amount:1000,discount:{mode:'amount',value:0}}]}));
  const ok=await issueInvoice(ctx(),valid);
  expect(await stmt('SELECT total,discount_total FROM invoices WHERE id=?1',ok.invoice_id).first()).toEqual({total:800,discount_total:200});
  await capExceeded(()=>issueInvoice(ctx(),over));
  expect(await stmt('SELECT COUNT(*) AS n FROM invoices WHERE family_id=?1 AND period_start=?2',f.f,over.period_start).first()).toEqual({n:0});
  await rawRefused(()=>rawIssue(f,900,'user:u_admin'));
  const max=Number.MAX_SAFE_INTEGER,limit=Number(BigInt(max)*2000n/10000n);
  await rawRefused(()=>rawIssue(f,limit+1,'user:u_admin',max));
  const raw=await rawIssue(f,limit,'user:u_admin',max);
  expect(await stmt('SELECT subtotal,discount_total FROM invoices WHERE id=?1',raw).first()).toEqual({subtotal:max,discount_total:limit});
  await setCap(OWNER_DISCOUNT_CAP_KEY,4000);
  const ownerInput=input(f,400,'2026-03-01','2026-04-01'),ownerIssued=await issueInvoice(ctx(owner),ownerInput);
  expect(await stmt('SELECT discount_total FROM invoices WHERE id=?1',ownerIssued.invoice_id).first()).toEqual({discount_total:400});
  await capExceeded(()=>issueInvoice(ctx(owner),input(f,401)));
  await rawRefused(()=>rawIssue(f,401,'user:u_owner'));
  await rawRefused(()=>rawIssue(f,0,'user:u_sales'));
  await setCap(DISCOUNT_CAP_KEY,1000);await setCap(OWNER_DISCOUNT_CAP_KEY,3000);
  const saved=await snapshot();expect(await issueInvoice(ctx(),valid)).toEqual(ok);expect(await issueInvoice(ctx(owner),ownerInput)).toEqual(ownerIssued);expect(await snapshot()).toEqual(saved);
  await capExceeded(()=>issueInvoice(ctx(),input(f,101)));
  await rawRefused(()=>rawIssue(f,101,'user:u_admin'));
  for(const key of [DISCOUNT_CAP_KEY,OWNER_DISCOUNT_CAP_KEY]){
    const previous=key===DISCOUNT_CAP_KEY?1000:3000;
    for(const bad of ['1000',-1,10001,0.5,null]){
      await setCap(key,bad);
      for(const p of [admin,owner])await unchanged(()=>issueInvoice(ctx(p),input(f,0)),'conflict','invalid invoice discount cap');
      await rawRefused(()=>rawIssue(f,0,'user:u_admin'));await rawRefused(()=>rawIssue(f,0,'user:u_owner'));
    }
    await setCap(key,previous);
  }
  const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);let raced=false;
  proxy.batch=async stmts=>{raced=true;await setCap(DISCOUNT_CAP_KEY,500);return real.batch(stmts);};
  await unchanged(()=>issueInvoice(ctx(admin,proxy),input(f,100)),'conflict');expect(raced).toBe(true);
  await capExceeded(()=>issueInvoice(ctx(),input(f,51)));
  const next=await issueInvoice(ctx(),input(f,50));expect(await stmt('SELECT discount_total FROM invoices WHERE id=?1',next.invoice_id).first()).toEqual({discount_total:50});
},120000);
