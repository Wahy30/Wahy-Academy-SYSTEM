import { expectErrorBody } from './support/reason-body';
// UNAPPROVED DRAFT, owner to confirm; reviewed by ChatGPT only. E2b fictional fixtures.
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Equal receipts in this older scenario are intentional; acknowledge only the specified writes.
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Role } from '../src/contracts/types';
import { createApp } from '../src/worker/app';
import { createCard, frt, resetFamilies } from './support/families-harness';
import { call, ORIGIN } from './support/harness';
import { ERROR_CODE_TEXT } from '../src/shared/error-text';
const path='/api/billing/payment-requests',mine=path+'/mine',at='2026-01-15T12:00:00.000Z';
const id=(n:number)=>String(n).padStart(26,'0'),hash=(n:number)=>n.toString(16).padStart(64,'0');
type Options=NonNullable<Parameters<typeof call>[3]>;
type Row={id:string;family_id:string;amount:number;currency:string;paid_at:string;status:string;created_at:string;created_by:string;decided_at:string|null;reason_code:string|null;confirmed_payment_id:string|null;allocations:{invoice_id:string;amount:number}[]};
type Page={rows:Row[];next_cursor:string|null};
async function cleanup(){
  const names=['billing_request_allocation_no_delete','billing_request_no_delete'];
  const trgs=await Promise.all(names.map(n=>env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{sql:string}>()));
  await env.DB.batch([...names.map(n=>env.DB.prepare('DROP TRIGGER '+n)),env.DB.prepare('DELETE FROM payment_request_allocations'),env.DB.prepare('DELETE FROM payment_requests'),...trgs.map(t=>env.DB.prepare(t!.sql))]);
}
beforeEach(async()=>{await cleanup();await env.DB.batch(['payment_allocations','invoice_lines','payments','invoices'].map(t=>env.DB.prepare('DELETE FROM '+t)));await resetFamilies();});
afterEach(cleanup);
async function invoice(f:string,i:string,currency:string){
  await env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05',?3,1000,0,1000,'open',?4,?4)").bind(i,f,currency,at).run();
}
async function seedRequest(n:number,f:string,i:string,creator:string,currency:string){
  await env.DB.prepare("INSERT INTO payment_requests(id,family_id,amount,currency,paid_at,idempotency_key_hash,request_hash,txn_ref_hash,status,created_at,created_by,updated_at) VALUES(?1,?2,100,?3,?4,?5,?6,?7,'pending',?4,?8,?4)").bind(id(n),f,currency,at,hash(n),hash(n+100),hash(n+200),creator).run();
  await env.DB.prepare('INSERT INTO payment_request_allocations(id,request_id,invoice_id,currency,amount,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,100,?5,?6,?5)').bind(id(n+100),id(n),i,currency,at,creator).run();
}
async function fixture(){
  const f=(await createCard('+12125550180')).family.id,g=(await createCard('+12125550181')).family.id,i=id(101),j=id(102),k=id(103);
  await invoice(f,i,'USD');await invoice(g,j,'EGP');await invoice(f,k,'USD');
  // Own/foreign IDs interleave, foreign rows also trail the last own ID. Two sales users share a family.
  for(const n of [7,2,9,4,1,10,5,8,6,3]){
    const creator=[2,4,6].includes(n)?'user:u_sales':n===8?'user:u_admin':n===9?'user:u_owner':n===10?'service:t_test':'user:u_sales2';
    const otherFamily=n===5||n===7;
    await seedRequest(n,otherFamily?g:f,otherFamily?j:creator==='user:u_sales'?i:k,creator,otherFamily?'EGP':'USD');
  }
  return {f,g,i,j,k};
}
async function snapshot(){
  const tables=['payment_requests','payment_request_allocations','payments','payment_allocations','invoices','invoice_lines','events','event_handlers_done','stage_history','families','audit_log'];
  return Promise.all(tables.map(async t=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY '+(t==='event_handlers_done'?'event_id, handler':'id')).all()).results));
}
const get=(q='',opts:Options={role:'sales'},url=mine)=>call(frt,'GET',url+q,opts);
async function checkedPage(run:()=>Promise<Response>){
  const before=await snapshot(),r=await run();expect(r.status).toBe(200);const result=await r.json<Page>();expect(await snapshot()).toEqual(before);return result;
}
const page=(q='',opts:Options={role:'sales'},url=mine)=>checkedPage(()=>get(q,opts,url));
async function fail(run:()=>Promise<Response>,status:number,code:string,message:string,reason?:string,field?:string){
  const before=await snapshot(),r=await run();expect(r.status).toBe(status);expectErrorBody(await r.json(),code,message,reason);expect(await snapshot()).toEqual(before);
}
// Separate authenticated salesperson through the normal app middleware, not a query-supplied identity.
async function sales2(q=''){
  const app=createApp(frt,{resolvePrincipal:async()=>({kind:'user',userId:'u_sales2',role:'sales'})}),ctx=createExecutionContext();
  const r=await app.fetch(new Request(ORIGIN+mine+q),env,ctx);await waitOnExecutionContext(ctx);return r;
}
const ids=(p:Page)=>p.rows.map(r=>r.id);
const roles=['owner','admin','sales','marketing','coordinator','teacher'] as const;
const missing=(role:Role,permission:string)=>'role "'+role+'" lacks "'+permission+'"';
describe('E2b mine authorization and ownership',()=>{
  it.each(roles)('%s: mine only own rows; original list unchanged',async role=>{
    await fixture();const opts={role};
    if(role==='owner'||role==='admin'||role==='sales'){
      const p=await page('',opts),expected=role==='owner'?[9]:role==='admin'?[8]:[2,4,6];
      expect(ids(p)).toEqual(expected.map(id));expect(p.next_cursor).toBeNull();
      for(const row of p.rows){expect(row.created_by).toBe('user:u_'+role);expect(row).not.toHaveProperty('decided_by');}
    }else await fail(()=>get('',opts),403,'forbidden',missing(role,'billing.recordPayment'),'not_permitted');
    if(role==='owner'||role==='admin'){
      const all=await page('',opts,path);expect(ids(all)).toEqual(Array.from({length:10},(_,n)=>id(n+1)));
      expect(all.rows.every(r=>Object.prototype.hasOwnProperty.call(r,'decided_by'))).toBe(true);
    }else await fail(()=>get('',opts,path),403,'forbidden',missing(role,'billing.read'),'not_permitted');
  });
  it('anonymous and all service-token combinations cannot read mine',async()=>{
    await fixture();
    await fail(()=>get('',{}),401,'unauthorized','login required');
    for(const token of ['billing.recordPayment','billing.read,billing.recordPayment'])await fail(()=>get('',{token}),403,'forbidden','payment request mine requires a staff user','not_permitted');
    for(const token of ['billing.read','billing.revenueAggregate'])await fail(()=>get('',{token}),403,'forbidden','token lacks "billing.recordPayment"');
  });
  it('two sales users see disjoint sets even on the same family; known foreign IDs cannot override ownership',async()=>{
    const {f,g,i}=await fixture(),a=await page('?family_id='+f),b=await checkedPage(()=>sales2());
    expect(ids(a)).toEqual([2,4,6].map(id));expect(ids(b)).toEqual([1,3,5,7].map(id));
    expect(a.rows.every(r=>r.allocations.length===1&&r.allocations[0]!.invoice_id===i)).toBe(true);
    expect(b.rows.every(r=>r.family_id===null&&r.amount===null&&r.currency===null&&r.allocations.length===0)).toBe(true);
    expect(await checkedPage(()=>sales2('?family_id='+f))).toEqual({rows:[],next_cursor:null});
    expect(await page('?family_id='+g)).toEqual({rows:[],next_cursor:null});
    expect(await checkedPage(()=>sales2('?family_id='+g))).toEqual({rows:[],next_cursor:null});
    expect(ids(await page('?cursor='+id(3)))).toEqual([4,6].map(id));
    expect(await page('?cursor='+id(7))).toEqual({rows:[],next_cursor:null});
    for(const q of ['?id='+id(1),'?request_id='+id(1),'?created_by=user:u_sales2','?user_id=u_sales2','?userId=u_sales2','?scope=all','?family_id='+f+'&family_id='+g]){
      await fail(()=>get(q),400,'validation','invalid query parameters','field_unknown');
    }
    const noDetail=await snapshot(),detail=await call(frt,'GET',mine+'/'+id(1),{role:'sales'});
    expect(detail.status).toBe(404);// 7 ديسمبر 2026: `app.notFound` بقى يبعت النص العربي من القاموس مش «not found» الإنجليزي.
  const detailBody=await detail.json() as {error:{code:string;message:string}};
  expect(detailBody.error.code).toBe('not_found');expect(detailBody.error.message).toBe(ERROR_CODE_TEXT.not_found);expect(await snapshot()).toEqual(noDetail);
  });
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  it('reassignment preserves creator status but masks financial and family details',async()=>{
    const {f,i}=await fixture();
    expect((await page('?family_id='+f)).rows[0]).toMatchObject({family_id:f,amount:100,currency:'USD',allocations:[{invoice_id:i,amount:100}]});
    const card=await call(frt,'GET','/api/families/'+f,{role:'admin'}),{family}=await card.json<{family:{updated_at:string}}>();
    const changed=await call(frt,'PATCH','/api/families/'+f,{role:'admin',body:{assignee_id:'u_sales2',expected_updated_at:family.updated_at}});
    expect(changed.status).toBe(200);
    const p=await page();
    expect(ids(p)).toEqual([2,4,6].map(id));
    for(const r of p.rows)expect(r).toMatchObject({family_id:null,amount:null,currency:null,confirmed_payment_id:null,allocations:[],status:'pending'});
    expect(await page('?family_id='+f)).toEqual({rows:[],next_cursor:null});
    expect(ids(await checkedPage(()=>sales2('?family_id='+f)))).toEqual([1,3].map(id));
    for(const role of ['owner','admin'] as const)expect((await page('?family_id='+f,{role},path)).rows.find(r=>r.id===id(2))).toMatchObject({family_id:f,amount:100,currency:'USD',allocations:[{invoice_id:i,amount:100}]});
  });
  it('mine pagination is over own rows only, including last cursor with trailing foreign rows',async()=>{
    await fixture();const seen:string[]=[];
    let cursor:string|null=null;
    for(const n of [2,4,6]){
      const p=await page('?limit=1'+(cursor===null?'':'&cursor='+cursor));
      expect(ids(p)).toEqual([id(n)]);seen.push(...ids(p));expect(p.next_cursor).toBe(n===6?null:id(n));cursor=p.next_cursor;
    }
    expect(seen).toEqual([2,4,6].map(id));expect(new Set(seen).size).toBe(3);
    expect(await page('?limit=1&cursor='+id(6))).toEqual({rows:[],next_cursor:null});
    expect(ids(await page('?limit=100'))).toEqual(seen);
    for(const [q,message,reason,field] of [['?limit=0','invalid page size','field_invalid_format','limit'],['?limit=101','invalid page size','field_invalid_format','limit'],['?cursor=x','invalid family or cursor','field_invalid_format'],['?status=paid','invalid payment request status','field_invalid_format','status'],['?status=pending&status=rejected','invalid query parameters','field_unknown']] as const)await fail(()=>get(q),400,'validation',message,reason,field);
  });
  it('own pending, confirmed and rejected rows expose only approved fields and allocations, never hashes or decider',async()=>{
    const {f,i}=await fixture();
    const confirmed=await call(frt,'POST',path+'/'+id(4)+'/confirm',{role:'admin',body:{duplicate_ack:true}});expect(confirmed.status).toBe(200);
    const c=await confirmed.json<{confirmed_payment_id:string}>();
    const rejected=await call(frt,'POST',path+'/'+id(6)+'/reject',{role:'owner',body:{reason_code:'no_proof'}});expect(rejected.status).toBe(200);
    const foreign=await call(frt,'POST',path+'/'+id(3)+'/reject',{role:'admin',body:{reason_code:'duplicate'}});expect(foreign.status).toBe(200);
    // قرار المنسق ٧ ديسمبر ٢٠٢٦: صف الطلب بقى شايل اسم الأسرة وحالتها (كانت الشاشة بتكتب «مش متاح» في كل صف).
    const all=await page(),common={family_id:f,amount:100,currency:'USD',paid_at:at,created_at:at,created_by:'user:u_sales',family_name:'Fake Parent',family_name_state:'named',allocations:[{invoice_id:i,amount:100,invoice_reference:null}]};
    expect(all.rows).toEqual([
      {...common,id:id(2),status:'pending',decided_at:null,reason_code:null,confirmed_payment_id:null},
      {...common,id:id(4),status:'confirmed',decided_at:expect.any(String),reason_code:null,confirmed_payment_id:c.confirmed_payment_id,confirmed_payment_reference:expect.any(String)},
      {...common,id:id(6),status:'rejected',decided_at:expect.any(String),reason_code:'no_proof',confirmed_payment_id:null}
    ]);
    expect(JSON.stringify(all)).not.toMatch(/txn_ref|request_hash|idempotency_key_hash|decided_by/);
    expect(JSON.stringify(all)).not.toContain(hash(202));
    for(const [status,n] of [['pending',2],['confirmed',4],['rejected',6]] as const)expect(ids(await page('?status='+status))).toEqual([id(n)]);
    const admin=await page('?status=confirmed',{role:'admin'},path);expect(admin.rows).toMatchObject([{id:id(4),decided_by:'user:u_admin'}]);
  });
});
