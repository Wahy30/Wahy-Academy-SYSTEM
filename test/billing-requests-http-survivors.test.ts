// UNAPPROVED DRAFT, owner to confirm; reviewed by ChatGPT only. Fictional fixtures.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCard, frt, resetFamilies } from './support/families-harness';
import { call } from './support/harness';
const path='/api/billing/payment-requests',at='2026-01-15T12:00:00.000Z';
const id=(n:number)=>String(n).padStart(26,'0');
const hash=(n:number)=>n.toString(16).padStart(64,'0');
type Allocation={invoice_id:string;amount:number};
type Page={rows:{id:string;allocations:Allocation[]}[];next_cursor:string|null};
async function cleanup(){
  const names=['billing_request_allocation_no_delete','billing_request_no_delete'];
  const trgs=await Promise.all(names.map(n=>env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{sql:string}>()));
  await env.DB.batch([...names.map(n=>env.DB.prepare('DROP TRIGGER '+n)),env.DB.prepare('DELETE FROM payment_request_allocations'),env.DB.prepare('DELETE FROM payment_requests'),...trgs.map(t=>env.DB.prepare(t!.sql))]);
}
beforeEach(async()=>{await cleanup();await env.DB.batch(['payment_allocations','invoice_lines','payments','invoices'].map(t=>env.DB.prepare('DELETE FROM '+t)));await resetFamilies();});
afterEach(cleanup);
async function invoice(f:string,i:string){
  await env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',1000,0,1000,'open',?3,?3)").bind(i,f,at).run();
}
async function request(f:string,n:number,amount:number){
  await env.DB.prepare("INSERT INTO payment_requests(id,family_id,amount,currency,paid_at,idempotency_key_hash,request_hash,status,created_at,created_by,updated_at) VALUES(?1,?2,?3,'USD',?4,?5,?6,'pending',?4,'user:u_sales',?4)").bind(id(n),f,amount,at,hash(n),hash(n+100)).run();
}
async function allocation(r:string,i:string,n:number,amount:number){
  await env.DB.prepare("INSERT INTO payment_request_allocations(id,request_id,invoice_id,currency,amount,created_at,created_by,updated_at) VALUES(?1,?2,?3,'USD',?4,?5,'user:u_sales',?5)").bind(id(n),r,i,amount,at).run();
}
// Exercise a valid alternative SQLite query plan. An index can accidentally return sorted rows
// without ORDER BY. NOT INDEXED only changes the access path; it does not add, remove or simulate sorting.
// The actual SQL still executes against D1 through the real HTTP route.
function tableScan(table:'payment_requests'|'payment_request_allocations'){
  const real=env.DB,proxy=Object.create(real) as D1Database;proxy.batch=real.batch.bind(real);
  let reads=0;
  proxy.prepare=(sql:string)=>{
    // الجدول بقى بييجي مع alias وjoin، فبنحط NOT INDEXED بعد اسم الجدول وبعد الـ alias لو موجود.
    const re=new RegExp(' FROM '+table+'(?: (?!LEFT|JOIN|WHERE|IN\\b|ORDER)([a-z]+))?');
    if(sql.startsWith('SELECT ')&&re.test(sql)){reads++;return real.prepare(sql.replace(re,(_m,alias)=>alias?' FROM '+table+' '+alias+' NOT INDEXED':' FROM '+table+' NOT INDEXED'));}
    return real.prepare(sql);
  };
  return {db:proxy,reads:()=>reads};
}
async function snapshot(){
  const tables=['payment_requests','payment_request_allocations','payments','payment_allocations','invoices','events','event_handlers_done','stage_history','families','audit_log'];
  return Promise.all(tables.map(async t=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY '+(t==='event_handlers_done'?'event_id, handler':'id')).all()).results));
}
async function page(query='',db=env.DB):Promise<Page>{
  const before=await snapshot(),r=await call(frt,'GET',path+query,{role:'admin',envOverride:{DB:db}});
  expect(r.status).toBe(200);const result=await r.json<Page>();expect(await snapshot()).toEqual(before);return result;
}
describe('E2 HTTP ordering independent of insertion and index scan order',()=>{
  it('ORDER BY id: known out-of-order request IDs paginate without gaps or duplicates',async()=>{
    const f=(await createCard('+12125550180')).family.id,i=id(100);
    await invoice(f,i);
    const insertion=[3,1,4,2],expected=[1,2,3,4].map(id);
    for(const n of insertion){await request(f,n,100);await allocation(id(n),i,n+100,100);}
    // Control: the very same un-ordered list predicate/limit on a table scan exposes non-ascending rows.
    const control=(await env.DB.prepare('SELECT id FROM payment_requests NOT INDEXED WHERE deleted_at IS NULL AND id>?1 AND (?3 IS NULL OR family_id=?3) AND (?4 IS NULL OR status=?4) LIMIT ?2').bind('',2,null,null).all<{id:string}>()).results.map(r=>r.id);
    expect(control).toEqual(insertion.slice(0,2).map(id));expect(control[0]).not.toBe(expected[0]);
    expect((await page()).rows.map(r=>r.id)).toEqual(expected);
    const scan=tableScan('payment_requests'),seen:string[]=[];
    let cursor:string|null=null;
    for(let n=0;n<expected.length;n++){
      const p=await page('?limit=1'+(cursor===null?'':'&cursor='+cursor),scan.db);
      expect(p.rows.map(r=>r.id)).toEqual([expected[n]]);
      seen.push(...p.rows.map(r=>r.id));
      expect(p.next_cursor).toBe(n===expected.length-1?null:expected[n]);cursor=p.next_cursor;
    }
    expect(seen).toEqual(expected);expect(new Set(seen).size).toBe(expected.length);
    expect(await page('?limit=1&cursor='+expected[expected.length-1],scan.db)).toEqual({rows:[],next_cursor:null});
    expect(scan.reads()).toBe(expected.length+1);
  });
  it('ORDER BY request_id,invoice_id: raw reverse allocation insertion returns ascending invoice IDs',async()=>{
    const f=(await createCard('+12125550181')).family.id,r=id(10);
    const expected=[{invoice_id:id(101),amount:20,invoice_reference:null},{invoice_id:id(102),amount:30,invoice_reference:null},{invoice_id:id(103),amount:50,invoice_reference:null}];
    for(const a of expected)await invoice(f,a.invoice_id);
    await request(f,10,100);
    const insertion=[expected[2]!,expected[0]!,expected[1]!];
    for(const [n,a] of insertion.entries())await allocation(r,a.invoice_id,200+n,a.amount);
    // Control: a scan without ORDER BY returns the deliberately unsorted allocation sequence.
    const control=(await env.DB.prepare('SELECT invoice_id,amount FROM payment_request_allocations NOT INDEXED WHERE deleted_at IS NULL AND request_id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify([r])).all<Allocation>()).results;
    expect(control).toEqual(insertion.map(({invoice_id,amount})=>({invoice_id,amount})));expect(control).not.toEqual(expected);
    const ordinary=await page();expect(ordinary.rows).toHaveLength(1);expect(ordinary.rows[0]!.allocations).toEqual(expected);
    const scan=tableScan('payment_request_allocations'),p=await page('?limit=1',scan.db);
    expect(p.rows).toHaveLength(1);expect(p.rows[0]!.id).toBe(r);expect(p.rows[0]!.allocations).toEqual(expected);expect(p.next_cursor).toBeNull();expect(scan.reads()).toBe(1);
  });
});
