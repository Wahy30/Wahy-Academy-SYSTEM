// Partial Task 9 — Billing Slice 1 (A), UNREVIEWED. Fixtures only, fictional amounts; no external calls.
import { env } from 'cloudflare:test';
import { beforeEach,describe,expect,it } from 'vitest';
import type { Role } from '../src/contracts/types';
import { ulid } from '../src/shared/ulid';
import { createCard,frt,req,resetFamilies } from './support/families-harness';
import { call,count } from './support/harness';
const path='/api/billing/payments',at='2026-01-15T12:00:00.000Z';
const key=(n=1)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const pay=(family_id:string,allocations:{invoice_id:string;amount:number}[],n=1,currency='USD')=>({family_id,amount:allocations.reduce((s,a)=>s+a.amount,0),currency,paid_at:at,idempotency_key:key(n),allocations});
const post=(body:unknown,role:Role='admin',db=env.DB)=>call(frt,'POST',path,{role,body,envOverride:{DB:db}});
const get=(resource:string,role:Role='owner')=>call(frt,'GET','/api/billing/'+resource,{role});
const audits=()=>count("SELECT COUNT(*) AS n FROM audit_log WHERE entity IN ('payments','payment_allocations','invoices')");
const events=()=>count("SELECT COUNT(*) AS n FROM events WHERE name='payment.recorded'");
const rows=async(table:string)=>(await env.DB.prepare('SELECT * FROM '+table+' ORDER BY id').all()).results;
const snapshot=async()=>({payments:await rows('payments'),allocations:await rows('payment_allocations'),invoices:await rows('invoices'),audit:await audits(),events:await events()});
async function invoice(family:string,total=1000,currency='USD',status='open'){
  const id=ulid();
  await env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05',?3,?4,0,?4,?5,?6,?6)").bind(id,family,currency,total,status,at).run();
  return id;
}
async function fixture(){
  const f=(await createCard('+12125550190')).family.id;
  return {f,i:await invoice(f)};
}
async function reject(body:unknown,status:number,code:string){
  const before=await snapshot(),r=await post(body);expect(r.status).toBe(status);expect(await r.json()).toMatchObject({error:{code}});expect(await snapshot()).toEqual(before);
}
beforeEach(async()=>{await env.DB.batch(['payment_allocations','invoice_lines','payments','invoices'].map(t=>env.DB.prepare('DELETE FROM '+t)));await resetFamilies();});
describe('billing permissions and minimal response',()=>{
  it.each(['owner','admin','sales','marketing','coordinator','teacher'] as const)('%s matrix',async role=>{
    const {f,i}=await fixture(),read=['owner','admin'].includes(role),write=['owner','admin'].includes(role);
    expect((await get('invoices',role)).status).toBe(read?200:403);expect((await get('payments',role)).status).toBe(read?200:403);
    const r=await post(pay(f,[{invoice_id:i,amount:100}]),role);expect(r.status).toBe(write?200:403);
    expect(await count('SELECT COUNT(*) AS n FROM payments')).toBe(write?1:0);
  });
  it('anonymous, token scope, CSRF and absent issuing/refund routes',async()=>{
    const {f,i}=await fixture(),body=pay(f,[{invoice_id:i,amount:100}]);
    expect((await call(frt,'POST',path,{body})).status).toBe(401);
    expect((await call(frt,'POST',path,{body,token:'billing.read'})).status).toBe(403);
    expect((await call(frt,'GET',path,{token:'billing.recordPayment'})).status).toBe(403);
    expect((await call(frt,'GET',path,{token:'billing.revenueAggregate'})).status).toBe(403);
    expect((await call(frt,'POST',path,{body,role:'sales',origin:'https://other.example'})).status).toBe(403);
    expect((await call(frt,'POST','/api/billing/invoices',{body,role:'owner'})).status).toBe(404);
    // Ahmed 29 Nov 2026: refunds got a route (two-person approval); it stays closed while finance.refunds_enabled is off. Was: 404.
    expect((await call(frt,'POST','/api/billing/refunds',{body,role:'owner'})).status).toBe(403);
    expect(await count('SELECT COUNT(*) AS n FROM payments')).toBe(0);
    expect((await call(frt,'POST',path,{body,token:'billing.recordPayment'})).status).toBe(403);
    expect((await call(frt,'GET',path,{token:'billing.read'})).status).toBe(200);
  });
  it('one payment across three invoices, exact admin response and event, no stage change in A',async()=>{
    const {f,i}=await fixture(),j=await invoice(f,500),k=await invoice(f,2000),other=await invoice(f,700),before=await audits();
    const allocations=[{invoice_id:i,amount:1000},{invoice_id:j,amount:500},{invoice_id:k,amount:250}],body=pay(f,allocations);
    // Keep the A-only assertion: isolate just the B consumer, not the payment route or outbox.
    const rt={...frt,handlersByEvent:new Map(frt.handlersByEvent)};
    rt.handlersByEvent.set('payment.recorded',(rt.handlersByEvent.get('payment.recorded')??[]).filter(h=>h.key!=='pipeline.onPaymentRecorded'));
    const r=await call(rt,'POST',path,{role:'admin',body});expect(r.status).toBe(200);const p=await r.json<any>();
    expect(p).toEqual({payment_id:expect.any(String),reference:expect.stringMatching(/^PAY\/\d{4}\/\d{5}$/),amount:1750,currency:'USD',allocations:allocations.map(a=>({...a,status:a.invoice_id===k?'partial':'paid'})).sort((a,b)=>a.invoice_id.localeCompare(b.invoice_id)),ledger_warning:expect.any(String)});
    const inv=await rows('invoices');expect(inv.find(x=>x.id===k)!.status).toBe('partial');expect(inv.find(x=>x.id===other)!.status).toBe('open');
    expect(await audits()-before).toBe(7);expect(await events()).toBe(1);
    const e=await env.DB.prepare("SELECT payload_json FROM events WHERE name='payment.recorded'").first<{payload_json:string}>();
    expect(JSON.parse(e!.payload_json)).toEqual({paymentId:p.payment_id,familyId:f,amountMinor:1750,currency:'USD'});
    expect(await count('SELECT COUNT(*) AS n FROM stage_history WHERE family_id=?1',f)).toBe(0);
  });
});
describe('billing money invariants',()=>{
  it('partial then full, exact replay snapshot survives later allocations',async()=>{
    const {f,i}=await fixture(),body=pay(f,[{invoice_id:i,amount:400}]),first=await post(body);expect(first.status).toBe(200);const saved=await first.json();
    expect((await post(pay(f,[{invoice_id:i,amount:600}],2))).status).toBe(200);
    const before=await snapshot(),replay=await post(body);expect(replay.status).toBe(200);expect(await replay.json()).toEqual(saved);expect(await snapshot()).toEqual(before);
    expect((await rows('invoices'))[0]!.status).toBe('paid');
    await reject(pay(f,[{invoice_id:i,amount:1}],3),409,'conflict');
  });
  it('no over-allocation across multiple invoices and no allocation to foreign family/currency or void',async()=>{
    const {f,i}=await fixture(),g=(await createCard('+12125550191')).family.id,j=await invoice(g),k=await invoice(f,1000,'EGP'),v=await invoice(f,1000,'USD','void');
    for(const id of [j,k,v])await reject(pay(f,[{invoice_id:i,amount:1},{invoice_id:id,amount:1}]),409,'conflict');
    await reject(pay(f,[{invoice_id:i,amount:1001}]),409,'conflict');
    expect((await post(pay(f,[{invoice_id:k,amount:1000}],1,'EGP'))).status).toBe(200);
  });
  it.each([{amount:0},{amount:-1},{amount:1.5},{amount:'100'},{amount:9007199254740992},{currency:undefined},{currency:'EUR'},{paid_at:'2026-02-30T12:00:00.000Z'},{idempotency_key:'unsafe'},{note:'Fake note'},{card_number:'fake'},{txn_ref:'1234567890123456'},{allocations:[]}])('invalid input %j',async over=>{
    const {f,i}=await fixture();await reject({...pay(f,[{invoice_id:i,amount:100}]),...over},400,'validation');
  });
  it('rejects mismatched sums and duplicate invoices, no unallocated balances',async()=>{
    const {f,i}=await fixture(),body=pay(f,[{invoice_id:i,amount:100}]);
    await reject({...body,amount:101},400,'validation');await reject({...body,amount:99},400,'validation');
    await reject(pay(f,[{invoice_id:i,amount:50},{invoice_id:i,amount:50}]),400,'validation');
  });
  it('key replay order independent; changed payload and duplicate reference fail without writes',async()=>{
    const {f,i}=await fixture(),j=await invoice(f),body={...pay(f,[{invoice_id:i,amount:100},{invoice_id:j,amount:100}]),txn_ref:key(99)};
    const r=await post(body);expect(r.status).toBe(200);const first=await r.json();
    const before=await snapshot(),again=await post({...body,allocations:[...body.allocations].reverse()});expect(again.status).toBe(200);expect(await again.json()).toEqual(first);expect(await snapshot()).toEqual(before);
    await reject({...body,paid_at:'2026-01-16T12:00:00.000Z'},409,'conflict');await reject({...body,idempotency_key:key(2)},409,'conflict');
    const stored=JSON.stringify(await rows('payments'));expect(stored).not.toContain(key());expect(stored).not.toContain(key(99));
  });
  it.each([false,true])('interleaved commit, identical key=%s',async same=>{
    const {f,i}=await fixture(),body=pay(f,[{invoice_id:i,amount:800}]),real=env.DB,proxy=Object.create(real) as D1Database,before=await audits();
    proxy.prepare=real.prepare.bind(real);let raced=false,winner:unknown;
    proxy.batch=async stmts=>{if(!raced){raced=true;const r=await post(same?body:pay(f,[{invoice_id:i,amount:800}],2));expect(r.status).toBe(200);winner=await r.json();}return real.batch(stmts);};
    const r=await post(body,'admin',proxy);expect(raced).toBe(true);expect(r.status).toBe(same?200:409);if(same)expect(await r.json()).toEqual(winner);
    expect(await count('SELECT COUNT(*) AS n FROM payments')).toBe(1);expect(await events()).toBe(1);expect(await audits()-before).toBe(3);
  });
  it('rollback payment, allocation, invoice status, audit and outbox when later write fails',async()=>{
    const {f,i}=await fixture(),j=await invoice(f),before=await snapshot();
    await env.DB.prepare("CREATE TRIGGER test_billing_fail BEFORE INSERT ON events WHEN NEW.name='payment.recorded' BEGIN SELECT RAISE(ABORT,'test failure'); END").run();
    try{expect((await post(pay(f,[{invoice_id:i,amount:100},{invoice_id:j,amount:100}]))).status).toBe(500);}
    finally{await env.DB.prepare('DROP TRIGGER test_billing_fail').run();}
    expect(await snapshot()).toEqual(before);
  });
});
describe('billing privacy and reads',()=>{
  it('anonymization retains financial records and prevents new payments',async()=>{
    const {f,i}=await fixture(),body=pay(f,[{invoice_id:i,amount:100}]);expect((await post(body)).status).toBe(200);
    const before=await snapshot(),card=await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(f).first<{updated_at:string}>();
    expect((await req('POST','/families/'+f+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:card!.updated_at})).status).toBe(200);
    expect(await snapshot()).toEqual(before);await reject(pay(f,[{invoice_id:i,amount:100}],2),409,'conflict');
  });
  it('closed family cannot receive payment, including race at commit',async()=>{
    const {f,i}=await fixture(),real=env.DB,proxy=Object.create(real) as D1Database,before=await snapshot();proxy.prepare=real.prepare.bind(real);
    let raced=false;proxy.batch=async stmts=>{
      if(!raced){
        raced=true;
        // Simulate the valid family-row anonymization state, not just the timestamp.
        // Otherwise families_anonymized_guard rejects the next resetFamilies() UPDATE.
        await real.prepare("UPDATE families SET anonymized_at=?2,parent_name=NULL,email=NULL,state_city=NULL,notes=NULL,next_step='[REDACTED]',priority_suggested_reason=NULL,contact_opt_out=1,contact_opt_out_at=COALESCE(contact_opt_out_at,?2),portal_auth_version=portal_auth_version+1,updated_at=?2 WHERE id=?1").bind(f,at).run();
      }
      return real.batch(stmts);
    };
    expect((await post(pay(f,[{invoice_id:i,amount:100}]),'admin',proxy)).status).toBe(409);expect(raced).toBe(true);expect(await snapshot()).toEqual(before);
  });
  it('read list bounded, family filter, no hashes or actor fields',async()=>{
    const {f,i}=await fixture(),g=(await createCard('+12125550192')).family.id,j=await invoice(g);
    expect((await post(pay(f,[{invoice_id:i,amount:100}]))).status).toBe(200);
    expect((await post(pay(g,[{invoice_id:j,amount:200}],2))).status).toBe(200);
    const a=await (await get('payments?limit=1')).json<any>();expect(a.rows).toHaveLength(1);expect(a.next_cursor).toBeTruthy();
    const b=await (await get('payments?limit=1&cursor='+a.next_cursor)).json<any>();expect(b.rows).toHaveLength(1);expect(b.rows[0].id).not.toBe(a.rows[0].id);
    const filtered=await (await get('payments?family_id='+f)).json<any>();expect(filtered.rows).toHaveLength(1);expect(filtered.rows[0]).toMatchObject({family_id:f,amount:100});
    expect(JSON.stringify(filtered)).not.toMatch(/hash|created_by|txn_ref|idempotency/);
    // سقف الترقيم على السيرفر (5 ديسمبر 2026): 101 بيتقص لـ100 مش بيترفض.
    const capped=await (await get('payments?limit=101')).json<any>();expect(capped.rows.length).toBeLessThanOrEqual(100);expect((await get('invoices?scope=all')).status).toBe(400);
  });
});
