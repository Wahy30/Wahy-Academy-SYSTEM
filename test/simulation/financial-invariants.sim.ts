import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { ulid } from '../../src/shared/ulid';
import { startClock } from './clock';
import { createSimulationApi, seedAcademy, SEED, type Academy, type SimulationApi } from './seed';

// Partial billing slice on pilot/simulation-f. Only fixture setup writes SQL; every financial mutation is public HTTP.
type Row={id:string;[key:string]:unknown};
type Currency='USD'|'EGP';
type Clock=ReturnType<typeof startClock>;
type Allocation={invoice_id:string;amount:number};
type RequestView={request_id:string;status:string;confirmed_payment_id?:string|null};
type Page={rows:Row[];next_cursor:string|null};
type Sub=Row&{updated_at:string;agreed_amount:number;currency:Currency;price_list_id:string|null};
const MIN=60_000,REQUEST='/billing/payment-requests',PAYMENT='/billing/payments',INVOICE='/billing/invoices';
const db=()=>env.DB;
async function rows<T=Row>(sql:string,...args:unknown[]):Promise<T[]>{return (await db().prepare(sql).bind(...args).all<T>()).results;}
async function one<T=Row>(sql:string,...args:unknown[]):Promise<T>{const r=await db().prepare(sql).bind(...args).first<T>();if(!r)throw Error('missing row: '+sql);return r;}
const count=async(sql:string,...args:unknown[])=>(await one<{n:number}>(sql,...args)).n;
const domainTables=['invoices','invoice_lines','payments','payment_allocations','payment_requests','payment_request_allocations','families','stage_history','events','event_handlers_done'] as const;
const snapshot=async(includeRequestAudit=true)=>({tables:await Promise.all(domainTables.map(t=>rows('SELECT * FROM '+t+' ORDER BY '+(t==='event_handlers_done'?'event_id,handler':'id')))),audit:await rows('SELECT * FROM audit_log'+(includeRequestAudit?'':" WHERE entity<>'request'")+' ORDER BY id')});
async function ok<T>(api:SimulationApi,method:string,path:string,actor:string,status:number,body?:unknown):Promise<T>{const r=await api<T>(method,path,actor,body);expect(r.status,method+' '+path+': '+JSON.stringify(r.body)).toBe(status);return r.body;}
async function unchanged(api:SimulationApi,path:string,actor:string,status:400|403|409,body:unknown){const before=await snapshot(),r=await ok<{error:{code:string;message:string}}>(api,'POST',path,actor,status,body);expect(r.error.code).toBe(({400:'validation',403:'forbidden',409:'conflict'} as const)[status]);expect(await snapshot()).toEqual(before);return r.error;}
const paymentBody=(family_id:string,paid_at:string,allocations:Allocation[],currency:Currency='USD',extra:Record<string,unknown>={})=>({family_id,paid_at,allocations,currency,amount:allocations.reduce((sum,a)=>sum+a.amount,0),idempotency_key:crypto.randomUUID(),...extra});
const version=async(id:string)=>(await one<{updated_at:string}>('SELECT updated_at FROM families WHERE id=?',id)).updated_at;
function at(clock:Clock,iso:string){clock.advance(Date.parse(iso)-clock.now().getTime());}
const forbiddenKeys=['request_hash','idempotency_key_hash','txn_ref_hash','idempotency_key','txn_ref','reason_note'];
function noSensitive(r:Row){for(const k of forbiddenKeys)expect(r).not.toHaveProperty(k);}
async function invoiceFixture(family:string,amount:number,currency:Currency,stamp:string){
  const id=ulid();
  await db().prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?,?,'2026-01-01','2026-02-01','2026-01-14',?,?,0,?,'open',?,?)").bind(id,family,currency,amount,amount,stamp,stamp).run();
  return id;
}
describe.sequential('F5 financial invariants (existing API only)',()=>{
  let academy:Academy,fixtures:string[][],pkg:string,pkg2:string,oldPrice:string,newPrice:string,otherPrice:string;
  const f=(i:number)=>academy.families[i]!,owner=()=>academy.staff.find(s=>s.role==='owner')!.id,actor=(role:'marketing'|'coordinator'|'teacher')=>academy.staff.find(s=>s.role===role)!.id;
  beforeAll(async()=>{
    const clock=startClock();try{
      academy=await seedAcademy(createSimulationApi(clock.now),clock.now);const stamp=clock.now().toISOString();
      // No invoice issuing or price-write API in this branch; fixed fictitious starting rows only, like F2/F3/F4.
      const specs: {n:number;amount:number;currency:Currency}[][]=[
        [{n:1,amount:1000,currency:'USD'},{n:1,amount:800,currency:'USD'},{n:1,amount:5000,currency:'EGP'}],
        [{n:1,amount:1000,currency:'USD'},{n:1,amount:1000,currency:'EGP'}],
        [{n:1,amount:1000,currency:'USD'}],
        [{n:1,amount:1000,currency:'USD'}],
        [{n:1,amount:1000,currency:'USD'}],
        [],[{n:1,amount:1000,currency:'USD'}],[{n:1,amount:1000,currency:'USD'}],
        [{n:1,amount:1000,currency:'USD'}],[],[{n:11,amount:100,currency:'USD'}]
      ];
      fixtures=[];
      for(let i=0;i<specs.length;i++){const ids:string[]=[];for(const spec of specs[i]!)for(let j=0;j<spec.n;j++)ids.push(await invoiceFixture(f(i).id,spec.amount,spec.currency,stamp));fixtures.push(ids);}
      pkg=(await one<{id:string}>("SELECT id FROM packages WHERE key='m30_w2' AND active=1")).id;pkg2=(await one<{id:string}>("SELECT id FROM packages WHERE key='m45_w2' AND active=1")).id;
      const price=async(packageId:string,amount:number,date:string)=>{const id=ulid();await db().prepare("INSERT INTO price_list(id,package_id,currency,amount,effective_from,created_at,created_by,updated_at) VALUES(?,?,'USD',?,?,?,'seed:simulation',?)").bind(id,packageId,amount,date,stamp,stamp).run();return id;};
      oldPrice=await price(pkg,4000,'2026-01-01');newPrice=await price(pkg,4500,'2026-01-20');otherPrice=await price(pkg2,6000,'2026-01-01');
    }finally{clock.restore();}
  },600_000);
  function scenario(id:string,label:string,fn:(api:SimulationApi,clock:Clock)=>Promise<void>){
    it(id+' '+label,async()=>{
      const clock=startClock();try{clock.advance(MIN);await fn(createSimulationApi(clock.now),clock);console.log(JSON.stringify({phase:'F5',seed:SEED,id,findings:[]}));}
      catch(e){console.log(JSON.stringify({phase:'F5',seed:SEED,id,findings:[{id,check:label,evidence:e instanceof Error?e.message:String(e)}]}));throw e;}finally{clock.restore();}
    },600_000);
  }
  const create=(api:SimulationApi,body:unknown,who:string)=>ok<RequestView>(api,'POST',REQUEST,who,200,body);
  const confirm=(api:SimulationApi,id:string,who=academy.admin)=>ok<RequestView>(api,'POST',REQUEST+'/'+id+'/confirm',who,200,{});
  const page=(api:SimulationApi,path:string,family:string,who=academy.admin)=>ok<Page>(api,'GET',path+'?family_id='+family,who,200);
  const stage=async(family:string)=>(await one<{stage_key:string}>('SELECT stage_key FROM families WHERE id=?',family)).stage_key;
  const financialRows=async(family:string)=>({payments:await rows('SELECT id,kind,amount,currency,paid_at FROM payments WHERE family_id=? ORDER BY id',family),invoices:await rows('SELECT id,total,currency,status FROM invoices WHERE family_id=? ORDER BY id',family),requests:await rows('SELECT id,status,amount,currency,confirmed_payment_id,reason_code FROM payment_requests WHERE family_id=? ORDER BY id',family)});
  scenario('SIM-F-060','partial and split allocations, currency conservation, paid only on confirmed receipt',async(api,clock)=>{
    const a=f(0),[i,j,k]=fixtures[0]!,stamp=clock.now().toISOString(),body=paymentBody(a.id,stamp,[{invoice_id:i!,amount:700},{invoice_id:j!,amount:500}]),r=await create(api,body,a.salesId);
    expect(r.status).toBe('pending');expect((await page(api,PAYMENT,a.id)).rows).toEqual([]);expect(await stage(a.id)).toBe('new_conversation');
    const funnelPath='/reports/funnel?from=2026-01-15&to=2026-01-16',initial=(await ok<{converted:number}>(api,'GET',funnelPath,academy.admin,200)).converted;
    expect((await page(api,INVOICE,a.id)).rows.every(x=>x.status==='open')).toBe(true);
    const pending=await snapshot(false),replay=await create(api,{...body,allocations:[...body.allocations].reverse()},a.salesId);expect(replay).toEqual(r);expect(await snapshot(false)).toEqual(pending);
    const confirmed=await confirm(api,r.request_id);expect(confirmed).toMatchObject({request_id:r.request_id,status:'confirmed',confirmed_payment_id:expect.any(String)});
    expect(await stage(a.id)).toBe('paid');expect((await ok<{converted:number}>(api,'GET',funnelPath,academy.admin,200)).converted).toBe(initial+1);const p=await page(api,PAYMENT,a.id);expect(p.rows).toMatchObject([{id:confirmed.confirmed_payment_id,amount:1200,currency:'USD',kind:'payment',paid_at:stamp}]);noSensitive(p.rows[0]!);
    let invoices=(await page(api,INVOICE,a.id)).rows;expect(invoices.find(x=>x.id===i)).toMatchObject({total:1000,status:'partial',currency:'USD'});expect(invoices.find(x=>x.id===j)).toMatchObject({total:800,status:'partial',currency:'USD'});expect(invoices.find(x=>x.id===k)).toMatchObject({total:5000,status:'open',currency:'EGP'});
    clock.advance(MIN);const r2=await create(api,paymentBody(a.id,clock.now().toISOString(),[{invoice_id:i!,amount:300},{invoice_id:j!,amount:300}]),a.salesId);await confirm(api,r2.request_id);
    clock.advance(MIN);const r3=await create(api,paymentBody(a.id,clock.now().toISOString(),[{invoice_id:k!,amount:5000}],'EGP'),a.salesId);await confirm(api,r3.request_id);
    invoices=(await page(api,INVOICE,a.id)).rows;expect(invoices).toHaveLength(3);expect(invoices.every(x=>x.status==='paid')).toBe(true);
    expect(await rows("SELECT currency,SUM(amount) AS amount,COUNT(*) AS n FROM payments WHERE family_id=? GROUP BY currency ORDER BY currency",a.id)).toEqual([{currency:'EGP',amount:5000,n:1},{currency:'USD',amount:1800,n:2}]);
    expect(await rows("SELECT i.id,i.currency,i.total,SUM(a.amount) AS allocated,COUNT(*) AS n FROM invoices i JOIN payment_allocations a ON a.invoice_id=i.id WHERE i.family_id=? GROUP BY i.id ORDER BY i.id",a.id)).toEqual([{id:i,currency:'USD',total:1000,allocated:1000,n:2},{id:j,currency:'USD',total:800,allocated:800,n:2},{id:k,currency:'EGP',total:5000,allocated:5000,n:1}].sort((a,b)=>a.id!.localeCompare(b.id!)));
    expect(await count("SELECT COUNT(*) AS n FROM stage_history WHERE family_id=? AND to_stage_key='paid'",a.id)).toBe(1);
    expect((await ok<{converted:number}>(api,'GET',funnelPath,academy.admin,200)).converted).toBe(initial+1);
    const mismatched=await count('SELECT COUNT(*) AS n FROM (SELECT p.id FROM payments p LEFT JOIN payment_allocations a ON a.payment_id=p.id AND a.deleted_at IS NULL WHERE p.family_id=? GROUP BY p.id HAVING COALESCE(SUM(a.amount),0)<>p.amount OR SUM(CASE WHEN a.currency<>p.currency THEN 1 ELSE 0 END)>0)',a.id);expect(mismatched).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM events WHERE name='payment.recorded' AND json_extract(payload_json,'$.familyId')=? AND status='done'",a.id)).toBe(3);
    await unchanged(api,REQUEST+'/'+r.request_id+'/confirm',academy.admin,409,{});await unchanged(api,REQUEST,a.salesId,409,paymentBody(a.id,clock.now().toISOString(),[{invoice_id:i!,amount:1}]));
  });
  scenario('SIM-F-061','invalid, foreign-family, wrong-currency and over-allocation requests are atomic',async(api,clock)=>{
    const a=f(1),[i,j]=fixtures[1]!,foreign=fixtures[4]![0]!,stamp=clock.now().toISOString(),body=paymentBody(a.id,stamp,[{invoice_id:i!,amount:100}]);
    for(const invalid of [{...body,amount:0},{...body,amount:-1},{...body,amount:1.5},{...body,amount:Number.MAX_SAFE_INTEGER+1},{...body,currency:'EUR'},{...body,amount:101},{...body,allocations:[]},{...body,allocations:[{invoice_id:i!,amount:50},{invoice_id:i!,amount:50}]},{...body,txn_ref:'SIM arbitrary reference'},{...body,method_key:'card'}])await unchanged(api,REQUEST,a.salesId,400,invalid);
    const wrongCurrency=await unchanged(api,REQUEST,a.salesId,409,paymentBody(a.id,stamp,[{invoice_id:j!,amount:100}]));
    const wrongFamily=await unchanged(api,REQUEST,a.salesId,409,paymentBody(a.id,stamp,[{invoice_id:foreign,amount:100}]));
    const missing=await unchanged(api,REQUEST,a.salesId,409,paymentBody(a.id,stamp,[{invoice_id:ulid(),amount:100}]));
    const excess=await unchanged(api,REQUEST,a.salesId,409,paymentBody(a.id,stamp,[{invoice_id:i!,amount:1001}]));
    expect([wrongFamily,missing,excess]).toEqual([wrongCurrency,wrongCurrency,wrongCurrency]);expect(wrongCurrency.message).toBe('invoice cannot accept allocation');
    expect(await financialRows(a.id)).toMatchObject({payments:[],requests:[],invoices:[expect.objectContaining({status:'open'}),expect.objectContaining({status:'open'})]});
    expect(await stage(a.id)).toBe('new_conversation');
  });
  scenario('SIM-F-062','maker-checker, rejection reason and no conversion from rejected request',async(api,clock)=>{
    const a=f(2),i=fixtures[2]![0]!,body=paymentBody(a.id,clock.now().toISOString(),[{invoice_id:i,amount:300}]),r=await create(api,body,academy.admin),path=REQUEST+'/'+r.request_id;
    await unchanged(api,path+'/confirm',academy.admin,403,{});await unchanged(api,path+'/reject',academy.admin,403,{reason_code:'no_proof'});await unchanged(api,path+'/confirm',a.salesId,403,{});
    await unchanged(api,path+'/reject',owner(),409,{reason_code:'other'});await unchanged(api,path+'/reject',owner(),409,{reason_code:'sim_unknown_reason'});
    const note='SIM-F5-private-rejection-062',rejected=await ok<RequestView>(api,'POST',path+'/reject',owner(),200,{reason_code:'other',reason_note:note});
    expect(rejected).toEqual({request_id:r.request_id,status:'rejected',confirmed_payment_id:null});expect(await stage(a.id)).toBe('new_conversation');
    const listed=(await page(api,REQUEST,a.id)).rows;expect(listed).toMatchObject([{id:r.request_id,status:'rejected',reason_code:'other',confirmed_payment_id:null}]);noSensitive(listed[0]!);expect(JSON.stringify(listed)).not.toContain(note);
    expect(await one('SELECT reason_note FROM payment_requests WHERE id=?',r.request_id)).toEqual({reason_note:note});expect((await page(api,PAYMENT,a.id)).rows).toEqual([]);expect((await page(api,INVOICE,a.id)).rows).toMatchObject([{id:i,total:1000,status:'open'}]);
    await unchanged(api,path+'/confirm',owner(),409,{});await unchanged(api,path+'/reject',owner(),409,{reason_code:'other',reason_note:note});
  });
  scenario('SIM-F-063','admin direct route, exact idempotent replay and key/reference collision protection',async(api,clock)=>{
    const a=f(3),i=fixtures[3]![0]!,stamp=clock.now().toISOString(),body=paymentBody(a.id,stamp,[{invoice_id:i,amount:100}],'USD',{txn_ref:crypto.randomUUID()});
    await unchanged(api,PAYMENT,a.salesId,403,body);
    for(const role of ['marketing','coordinator','teacher'] as const)await unchanged(api,PAYMENT,actor(role),403,body);
    const pay=await ok<{payment_id:string;amount:number;currency:string;allocations:unknown[]}>(api,'POST',PAYMENT,academy.admin,200,body);expect(pay).toEqual({payment_id:expect.any(String),amount:100,currency:'USD',allocations:[{invoice_id:i,amount:100,status:'partial'}]});
    const before=await snapshot(false);expect(await ok(api,'POST',PAYMENT,owner(),200,body)).toEqual(pay);expect(await snapshot(false)).toEqual(before);
    await unchanged(api,PAYMENT,academy.admin,409,{...body,amount:101,allocations:[{invoice_id:i,amount:101}]});
    await unchanged(api,PAYMENT,academy.admin,409,{...body,idempotency_key:crypto.randomUUID()});
    await unchanged(api,REQUEST,a.salesId,409,body);await unchanged(api,PAYMENT,a.salesId,403,body);
    expect((await page(api,PAYMENT,a.id)).rows).toMatchObject([{id:pay.payment_id,amount:100,currency:'USD',paid_at:stamp}]);expect(await count('SELECT COUNT(*) AS n FROM payment_allocations WHERE payment_id=?',pay.payment_id)).toBe(1);
    const stored=await one<{idempotency_key_hash:string;txn_ref_hash:string}>('SELECT idempotency_key_hash,txn_ref_hash FROM payments WHERE id=?',pay.payment_id);expect(stored.idempotency_key_hash).toMatch(/^[0-9a-f]{64}$/);expect(stored.txn_ref_hash).toMatch(/^[0-9a-f]{64}$/);expect(JSON.stringify(stored)).not.toContain(body.idempotency_key);expect(stored.idempotency_key_hash).not.toBe(stored.txn_ref_hash);
  });
  scenario('SIM-F-064','effective prices and subscription lifecycle preserve immutable agreed amounts',async(api,clock)=>{
    const a=f(5),teacher=academy.teachers[0]!.id,body={child_id:a.children[0]!.id,teacher_id:teacher,package_id:pkg,currency:'USD',start_date:'2026-01-19',tz:'Africa/Cairo',schedules:[{weekday:1,start_local:'16:00'},{weekday:2,start_local:'16:00'}]};
    const before=await rows('SELECT * FROM payments ORDER BY id');
    const s=(await ok<{subscription:Sub}>(api,'POST','/subscriptions',academy.admin,201,body)).subscription;expect(s).toMatchObject({agreed_amount:4000,currency:'USD',price_list_id:oldPrice,status:'active'});
    at(clock,'2026-01-21T12:00:00.000Z');const get=async(id:string)=>(await ok<{subscription:Sub}>(api,'GET','/subscriptions/'+id,academy.admin,200)).subscription;
    const packages=await ok<{packages:Row[]}>(api,'GET','/subscriptions/packages',academy.admin,200);expect(packages.packages.find(x=>x.id===pkg)).toMatchObject({prices:[expect.objectContaining({id:newPrice,amount:4500,currency:'USD'})]});expect(await get(s.id)).toMatchObject({agreed_amount:4000,price_list_id:oldPrice});
    const next=(await ok<{subscription:Sub}>(api,'POST','/subscriptions/'+s.id+'/change',academy.admin,201,{expected_updated_at:s.updated_at,schedules:[{weekday:1,start_local:'17:00'},{weekday:2,start_local:'17:00'}]})).subscription;
    expect(next.id).not.toBe(s.id);expect(next).toMatchObject({replaces_subscription_id:s.id,agreed_amount:4000,currency:'USD',price_list_id:oldPrice,status:'active'});expect(await get(s.id)).toMatchObject({status:'stopped',stop_reason_key:'changed',end_date:'2026-01-21',agreed_amount:4000,price_list_id:oldPrice});
    at(clock,'2026-01-22T12:00:00.000Z');const upgraded=(await ok<{subscription:Sub}>(api,'POST','/subscriptions/'+next.id+'/change',academy.admin,201,{expected_updated_at:next.updated_at,package_id:pkg2})).subscription;
    expect(upgraded.id).not.toBe(next.id);expect(upgraded).toMatchObject({replaces_subscription_id:next.id,agreed_amount:6000,currency:'USD',price_list_id:otherPrice,status:'active'});expect(await get(next.id)).toMatchObject({status:'stopped',stop_reason_key:'changed',agreed_amount:4000,price_list_id:oldPrice});
    clock.advance(MIN);const paused=(await ok<{subscription:Sub}>(api,'POST','/subscriptions/'+upgraded.id+'/pause',academy.admin,200,{expected_updated_at:upgraded.updated_at,return_date:'2026-01-27'})).subscription;expect(paused).toMatchObject({id:upgraded.id,status:'paused',agreed_amount:6000,currency:'USD',price_list_id:otherPrice});
    clock.advance(MIN);const resumed=(await ok<{subscription:Sub}>(api,'POST','/subscriptions/'+upgraded.id+'/resume',academy.admin,200,{expected_updated_at:paused.updated_at})).subscription;expect(resumed).toMatchObject({id:upgraded.id,status:'active',agreed_amount:6000,currency:'USD',price_list_id:otherPrice});
    clock.advance(MIN);const stopped=(await ok<{subscription:Sub}>(api,'POST','/subscriptions/'+upgraded.id+'/stop',academy.admin,200,{expected_updated_at:resumed.updated_at,stop_reason_key:'schedule_not_suitable'})).subscription;expect(stopped).toMatchObject({id:upgraded.id,status:'stopped',agreed_amount:6000,currency:'USD',price_list_id:otherPrice});
    expect(await count('SELECT COUNT(*) AS n FROM subscriptions WHERE child_id=?',a.children[0]!.id)).toBe(3);expect(await rows('SELECT * FROM payments ORDER BY id')).toEqual(before);expect((await page(api,PAYMENT,a.id)).rows).toEqual([]);expect(await stage(a.id)).toBe('subscribed_unpaid');
    const newFamily=f(11),newSub=(await ok<{subscription:Sub}>(api,'POST','/subscriptions',academy.admin,201,{...body,child_id:newFamily.children[0]!.id,teacher_id:academy.teachers[1]!.id,start_date:'2026-01-23'})).subscription;
    expect(newSub).toMatchObject({agreed_amount:4500,currency:'USD',price_list_id:newPrice});
  });
  scenario('SIM-F-065','request mine uses creator identity; detailed billing stays administration-only',async(api,clock)=>{
    const a=f(6),b=f(7),i=fixtures[6]![0]!,j=fixtures[7]![0]!,stamp=clock.now().toISOString(),body=paymentBody(a.id,stamp,[{invoice_id:i,amount:100}]),ra=await create(api,body,a.salesId),rb=await create(api,paymentBody(b.id,stamp,[{invoice_id:j,amount:100}]),b.salesId);
    expect(ra.request_id).not.toBe(rb.request_id);const mine=await ok<Page>(api,'GET',REQUEST+'/mine',a.salesId,200);expect(mine.rows.some(x=>x.id===ra.request_id)).toBe(true);expect(mine.rows.every(x=>x.created_by==='user:'+a.salesId)).toBe(true);
    for(const row of mine.rows){noSensitive(row);expect(row).not.toHaveProperty('decided_by');}
    expect((await page(api,REQUEST+'/mine',b.id,a.salesId)).rows).toEqual([]);
    expect((await page(api,REQUEST+'/mine',b.id,b.salesId)).rows).toMatchObject([{id:rb.request_id,status:'pending'}]);
    await ok(api,'GET',REQUEST+'/mine?created_by='+encodeURIComponent('user:'+b.salesId),a.salesId,400);await unchanged(api,REQUEST,b.salesId,409,body);
    for(const who of [a.salesId,actor('marketing'),actor('coordinator'),actor('teacher')])for(const path of [REQUEST,PAYMENT,INVOICE])await ok(api,'GET',path+'?family_id='+a.id,who,403);
    for(const who of [actor('marketing'),actor('coordinator'),actor('teacher')])await ok(api,'GET',REQUEST+'/mine',who,403);
    const admin=(await page(api,REQUEST,a.id)).rows;expect(admin).toMatchObject([{id:ra.request_id,created_by:'user:'+a.salesId,allocations:[{invoice_id:i,amount:100}]}]);noSensitive(admin[0]!);
    expect((await page(api,REQUEST,b.id,owner())).rows).toMatchObject([{id:rb.request_id}]);
  });
  scenario('SIM-F-066','merge and erasure retain financial facts but erase rejection free text',async(api,clock)=>{
    const a=f(8),b=f(9),i=fixtures[8]![0]!,stamp=clock.now().toISOString(),first=await create(api,paymentBody(a.id,stamp,[{invoice_id:i,amount:300}]),a.salesId),paid=await confirm(api,first.request_id),second=await create(api,paymentBody(a.id,stamp,[{invoice_id:i,amount:100}]),a.salesId),secret='SIM-F5-private-erase-payment-066';
    await ok(api,'POST',REQUEST+'/'+second.request_id+'/reject',academy.admin,200,{reason_code:'other',reason_note:secret});
    expect(await one('SELECT reason_note FROM payment_requests WHERE id=?',second.request_id)).toEqual({reason_note:secret});
    const facts=await financialRows(a.id),alloc=await rows('SELECT * FROM payment_allocations WHERE payment_id=? ORDER BY id',paid.confirmed_payment_id),reqAlloc=await rows('SELECT * FROM payment_request_allocations WHERE request_id IN (?,?) ORDER BY id',first.request_id,second.request_id);
    expect(facts.payments).toHaveLength(1);expect(facts.requests).toHaveLength(2);expect(facts.invoices).toMatchObject([{id:i,status:'partial',total:1000,currency:'USD'}]);
    clock.advance(MIN);await ok(api,'POST','/families/'+b.id+'/merge',academy.admin,200,{source_family_id:a.id,expected_updated_at:await version(b.id),source_expected_updated_at:await version(a.id)});
    expect(await financialRows(a.id)).toEqual({payments:[],invoices:[],requests:[]});expect(await financialRows(b.id)).toEqual(facts);
    clock.advance(MIN);await ok(api,'POST','/families/'+b.id+'/anonymize',academy.admin,200,{reason:'erasure_request',expected_updated_at:await version(b.id)});
    expect(await financialRows(b.id)).toEqual(facts);expect(await rows('SELECT * FROM payment_allocations WHERE payment_id=? ORDER BY id',paid.confirmed_payment_id)).toEqual(alloc);expect(await rows('SELECT * FROM payment_request_allocations WHERE request_id IN (?,?) ORDER BY id',first.request_id,second.request_id)).toEqual(reqAlloc);
    expect(await one('SELECT reason_note FROM payment_requests WHERE id=?',second.request_id)).toEqual({reason_note:null});expect(JSON.stringify(await rows('SELECT before_json,after_json FROM audit_log WHERE entity=? AND entity_id=?','payment_requests',second.request_id))).not.toContain(secret);
    expect((await page(api,PAYMENT,b.id)).rows).toMatchObject([{id:paid.confirmed_payment_id,amount:300,currency:'USD',paid_at:stamp}]);expect((await page(api,INVOICE,b.id)).rows).toMatchObject([{id:i,total:1000,status:'partial'}]);expect(JSON.stringify(await page(api,REQUEST,b.id))).not.toContain(secret);
    await unchanged(api,REQUEST,a.salesId,409,paymentBody(b.id,clock.now().toISOString(),[{invoice_id:i,amount:100}]));
  });
  scenario('SIM-F-067','pilot allocation cap and payment timestamp limits reject atomically',async(api,clock)=>{
    const a=f(10),is=fixtures[10]!,stamp=clock.now().toISOString(),allocations=is.map(invoice_id=>({invoice_id,amount:10}));
    expect(allocations).toHaveLength(11);await unchanged(api,REQUEST,a.salesId,400,paymentBody(a.id,stamp,allocations));
    const oneAllocation=allocations.slice(0,1);
    await unchanged(api,REQUEST,a.salesId,400,paymentBody(a.id,new Date(clock.now().getTime()+6*MIN).toISOString(),oneAllocation));
    await unchanged(api,REQUEST,a.salesId,400,paymentBody(a.id,new Date(clock.now().getTime()-8*86400000).toISOString(),oneAllocation));
    const ten=allocations.slice(0,10),accepted=await create(api,paymentBody(a.id,stamp,ten),a.salesId);expect(accepted.status).toBe('pending');
    expect(await count('SELECT COUNT(*) AS n FROM payment_request_allocations WHERE request_id=?',accepted.request_id)).toBe(10);expect((await page(api,PAYMENT,a.id)).rows).toEqual([]);expect(await stage(a.id)).toBe('new_conversation');
  });
});
