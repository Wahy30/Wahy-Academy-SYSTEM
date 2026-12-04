// 3A: exercise the real migration on populated 0023 and the final D1 schema; fictional fixtures only.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { createCard, frt, req, resetFamilies } from './support/families-harness';
import { call } from './support/harness';
const at='2026-01-15T12:00:00.000Z',later='2026-01-16T12:00:00.000Z',hash=(n:number)=>n.toString(16).padStart(64,'0');
const run=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args).run();
const rows=async(t:string)=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY id').all()).results;
const request=(id:string)=>env.DB.prepare('SELECT * FROM payment_requests WHERE id=?1').bind(id).first();
const fkCheck=async()=>expect((await env.DB.prepare('PRAGMA foreign_key_check').all()).results).toEqual([]);
const objects=async()=>(await env.DB.prepare("SELECT type,name,sql FROM sqlite_master WHERE tbl_name IN ('payment_requests','payment_request_allocations') AND type IN ('index','trigger') AND sql IS NOT NULL ORDER BY name").all<{type:string;name:string;sql:string}>()).results;
const catalog=async()=>(await env.DB.prepare('SELECT code,active,sort_order,requires_note FROM payment_rejection_reasons ORDER BY sort_order').all()).results;
const reasonCodes=['amount_mismatch','no_proof','wrong_account','duplicate','txn_not_received','wrong_currency','incomplete_data','other'];
async function apply(prefix:string){
  const migration=env.TEST_MIGRATIONS.find(m=>m.name.startsWith(prefix));expect(migration).toBeDefined();
  await env.DB.batch(migration!.queries.map(sql=>env.DB.prepare(sql)));
}
async function family(n=0){return (await createCard('+121255501'+String(80+n).padStart(2,'0'))).family.id;}
async function invoice(f:string,currency='USD'){
  const id=ulid();await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05',?3,1000,0,1000,'open',?4,?4)",id,f,currency,at);return id;
}
async function pending(f:string,n:number,invoiceId?:string,currency='USD'){
  const id=ulid();
  await run("INSERT INTO payment_requests(id,family_id,amount,currency,paid_at,idempotency_key_hash,request_hash,txn_ref_hash,status,created_at,created_by,updated_at) VALUES(?1,?2,100,?3,?4,?5,?6,?7,'pending',?4,'user:u_sales',?4)",id,f,currency,at,hash(n),hash(n+100),n%2?hash(n+200):null);
  if(invoiceId)await run("INSERT INTO payment_request_allocations(id,request_id,invoice_id,currency,amount,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,100,?5,'user:u_sales',?5)",ulid(),id,invoiceId,currency,at);
  return id;
}
const reject=(id:string,code:string,note:string|null=null)=>run("UPDATE payment_requests SET status='rejected',reason_code=?2,reason_note=?3,decided_by='user:u_admin',decided_at=?4,updated_at=?4 WHERE id=?1",id,code,note,later);
async function confirmOld(id:string,i:string){
  const p=ulid();
  await run("INSERT INTO payments(id,family_id,kind,amount,currency,paid_at,idempotency_key_hash,request_hash,txn_ref_hash,created_at,created_by,updated_at) SELECT ?1,family_id,'payment',amount,currency,paid_at,idempotency_key_hash,request_hash,txn_ref_hash,?2,'user:u_admin',?2 FROM payment_requests WHERE id=?3",p,later,id);
  await run("INSERT INTO payment_allocations(id,payment_id,invoice_id,currency,amount,invoice_status_after,created_at,created_by,updated_at) SELECT ?1,?2,?3,currency,amount,'partial',?4,'user:u_admin',?4 FROM payments WHERE id=?2",ulid(),p,i,later);
  await run("UPDATE invoices SET status='partial',updated_at=?2 WHERE id=?1",i,later);
  await run("UPDATE payment_requests SET status='confirmed',confirmed_payment_id=?2,decided_by='user:u_admin',decided_at=?3,updated_at=?3 WHERE id=?1",id,p,later);
  return p;
}
// Fixture-only cleanup: D1 batch is atomic; any failed deletion or restoration rolls back the dropped triggers.
const appendOnlyNames=['billing_request_no_delete','billing_request_no_rewrite','billing_request_allocation_no_delete','billing_request_allocation_no_update'] as const;
async function appendOnlyTriggers(){
  const rows=await Promise.all(appendOnlyNames.map(name=>env.DB.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(name).first<{name:string;sql:string}>()));
  for(const row of rows){expect(row).not.toBeNull();expect(row!.sql).toMatch(/^CREATE TRIGGER/i);}
  return rows.map(row=>row!);
}
async function clearBillingFixtures(){
  const original=await appendOnlyTriggers(),deletes=original.filter(row=>row.name==='billing_request_allocation_no_delete'||row.name==='billing_request_no_delete');
  await env.DB.batch([...deletes.map(row=>env.DB.prepare('DROP TRIGGER '+row.name)),...['payment_request_allocations','payment_requests','payment_allocations','invoice_lines','payments','invoices'].map(table=>env.DB.prepare('DELETE FROM '+table)),...deletes.map(row=>env.DB.prepare(row.sql))]);
}
beforeEach(clearBillingFixtures);
beforeEach(resetFamilies);
afterEach(clearBillingFixtures);
describe('0024 populated migration, constraints and historical data',()=>{
  it('fixture cleanup restores the exact four append-only triggers and their protections',async()=>{
    const f=await family(),i=await invoice(f),id=await pending(f,1,i);
    const original=await appendOnlyTriggers();
    expect(original.map(row=>row.name)).toEqual([...appendOnlyNames]);
    expect(await rows('payment_requests')).toHaveLength(1);expect(await rows('payment_request_allocations')).toHaveLength(1);
    await clearBillingFixtures();
    expect(await rows('payment_request_allocations')).toEqual([]);expect(await rows('payment_requests')).toEqual([]);
    expect(await appendOnlyTriggers()).toEqual(original);
    const j=await invoice(f),fresh=await pending(f,2,j);
    await expect(run("UPDATE payment_requests SET amount=101 WHERE id=?1",fresh)).rejects.toThrow(/append_only/);
    await expect(run("UPDATE payment_request_allocations SET amount=1 WHERE request_id=?1",fresh)).rejects.toThrow(/append_only/);
    await expect(run("DELETE FROM payment_request_allocations WHERE request_id=?1",fresh)).rejects.toThrow(/append_only/);
    await expect(run("DELETE FROM payment_requests WHERE id=?1",fresh)).rejects.toThrow(/append_only/);
    expect(await request(fresh)).toMatchObject({amount:100,status:'pending'});
    expect(await rows('payment_request_allocations')).toMatchObject([{request_id:fresh,amount:100}]);await fkCheck();
  });
  it('upgrades actual 0023 pending, confirmed and rejected rows, preserving all facts and DB objects',async()=>{
    // Test storage starts at latest schema. Drop only the empty fixture tables to replay real 0023.
    expect(await rows('payment_requests')).toEqual([]);expect(await rows('payment_request_allocations')).toEqual([]);
    await env.DB.batch(['payment_request_allocations','payment_requests','payment_rejection_reasons'].map(t=>env.DB.prepare('DROP TABLE '+t)));
    await apply('0023_');
    const f=await family(),g=await family(1),i=await invoice(f),j=await invoice(g,'EGP'),k=await invoice(f);
    const p=await pending(f,1,i),c=await pending(g,2,j,'EGP'),r=await pending(f,3,k),r2=await pending(f,4,k);
    const payment=await confirmOld(c,j);
    await run("UPDATE payment_requests SET status='rejected',reason_code='other',decided_by='user:u_owner',decided_at=?2,updated_at=?2 WHERE id=?1",r,later);
    await run("UPDATE payment_requests SET status='rejected',reason_code='duplicate',decided_by='user:u_admin',decided_at=?2,updated_at=?2 WHERE id=?1",r2,later);
    const before=await rows('payment_requests'),allocations=await rows('payment_request_allocations'),money=await rows('payments'),paidAllocations=await rows('payment_allocations'),invoices=await rows('invoices'),priorObjects=await objects();
    expect(before).toHaveLength(4);expect(allocations).toHaveLength(4);expect(money).toHaveLength(1);expect(paidAllocations).toHaveLength(1);await fkCheck();
    await apply('0024_');
    expect(await rows('payment_requests')).toEqual(before.map(row=>({...row,reason_note:null})));
    expect(await rows('payment_request_allocations')).toEqual(allocations);expect(await rows('payments')).toEqual(money);expect(await rows('payment_allocations')).toEqual(paidAllocations);expect(await rows('invoices')).toEqual(invoices);
    expect(await request(c)).toMatchObject({status:'confirmed',currency:'EGP',confirmed_payment_id:payment});
    expect(await request(r)).toMatchObject({status:'rejected',reason_code:'other',reason_note:null});expect(await request(p)).toMatchObject({status:'pending'});await fkCheck();
    const restored=await objects();expect(priorObjects.filter(x=>x.type==='trigger')).toHaveLength(7);expect(priorObjects.filter(x=>x.type==='index')).toHaveLength(3);
    for(const object of priorObjects){
      const after=restored.find(x=>x.name===object.name);expect(after,object.name).toBeDefined();expect(after!.type).toBe(object.type);
      if(!['billing_request_no_rewrite','billing_request_insert_guard'].includes(object.name))expect(after!.sql).toBe(object.sql);
    }
    expect(restored.map(x=>x.name)).toEqual(expect.arrayContaining(['billing_request_reject_guard','billing_request_note_anonymized','idx_payment_requests_reason']));
    const links=(await env.DB.prepare("PRAGMA foreign_key_list('payment_request_allocations')").all()).results;
    const parentLinks=links.filter(r=>r.table==='payment_requests');
    expect(parentLinks).toHaveLength(2);expect(parentLinks[0]!.id).toBe(parentLinks[1]!.id);
    expect(parentLinks).toEqual(expect.arrayContaining([expect.objectContaining({seq:0,from:'request_id',to:'id',on_update:'NO ACTION',on_delete:'NO ACTION'}),expect.objectContaining({seq:1,from:'currency',to:'currency',on_update:'NO ACTION',on_delete:'NO ACTION'})]));
    expect((await env.DB.prepare("PRAGMA foreign_key_list('payment_requests')").all()).results).toEqual(expect.arrayContaining([expect.objectContaining({table:'payment_rejection_reasons',from:'reason_code',to:'code'}),expect.objectContaining({table:'payments',from:'confirmed_payment_id',to:'id'})]));
    expect(await catalog()).toEqual(reasonCodes.map((code,n)=>({code,active:1,sort_order:(n+1)*10,requires_note:code==='other'?1:0})));
    expect((await env.DB.prepare("SELECT name FROM sqlite_master WHERE name IN ('billing_0024_requests_copy','billing_0024_allocations_copy')").all()).results).toEqual([]);
    await run("UPDATE payment_rejection_reasons SET active=0,label='Fake renamed duplicate',sort_order=99 WHERE code='duplicate'");
    expect(await request(r2)).toEqual({...before.find(x=>x.id===r2),reason_note:null});
    await expect(reject(p,'duplicate')).rejects.toThrow(/billing_request_rejection_conflict/);
    await expect(reject(p,'unknown_code')).rejects.toThrow(/billing_request_rejection_conflict/);
    await expect(reject(p,'other')).rejects.toThrow(/billing_request_rejection_conflict/);
    await reject(p,'wrong_currency');expect(await request(p)).toMatchObject({status:'rejected',reason_code:'wrong_currency',reason_note:null});
    await fkCheck();
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    const historical=await rows('payment_requests');await apply('0064_');await apply('0065_');
    expect(await rows('payment_requests')).toEqual(historical.map(r=>({...r,superseded_payment_id:null})));
    expect(await rows('payment_request_allocations')).toEqual(allocations);expect(await rows('payments')).toEqual(money);expect(await rows('payment_allocations')).toEqual(paidAllocations);expect(await rows('invoices')).toEqual(invoices);
    expect((await objects()).map(x=>x.name)).toEqual(expect.arrayContaining(['idx_payment_requests_txn_ref_unique','idx_payment_requests_duplicate_check','billing_request_supersede_insert_guard','billing_request_supersede_guard']));await fkCheck();
  });
  it('catalog identities are permanent; active, label, order and note policy remain manageable',async()=>{
    expect(await catalog()).toHaveLength(8);
    await expect(run("DELETE FROM payment_rejection_reasons WHERE code='no_proof'")).rejects.toThrow(/append_only/);
    await expect(run("UPDATE payment_rejection_reasons SET code='new_code' WHERE code='no_proof'")).rejects.toThrow(/append_only/);
    await expect(run("INSERT OR REPLACE INTO payment_rejection_reasons(id,code,label,sort_order,created_at,updated_at) VALUES(?1,'no_proof','Fake replacement',20,?2,?2)",ulid(),at)).rejects.toThrow(/append_only/);
    await expect(run("UPDATE payment_rejection_reasons SET deleted_at=?1 WHERE code='no_proof'",at)).rejects.toThrow();
    await expect(run("UPDATE payment_rejection_reasons SET requires_note=0 WHERE code='other'")).rejects.toThrow();
    await run("UPDATE payment_rejection_reasons SET label='Fake label',active=0,sort_order=90,requires_note=1 WHERE code='no_proof'");
    expect(await env.DB.prepare("SELECT label,active,sort_order,requires_note FROM payment_rejection_reasons WHERE code='no_proof'").first()).toEqual({label:'Fake label',active:0,sort_order:90,requires_note:1});
    await run("INSERT INTO payment_rejection_reasons(id,code,label,sort_order,created_at,updated_at) VALUES(?1,'fake_new_reason','Fake reason',100,?2,?2)",ulid(),at);
    const f=await family(),id=await pending(f,1);await reject(id,'fake_new_reason');expect(await request(id)).toMatchObject({status:'rejected',reason_code:'fake_new_reason'});
    await fkCheck();
  });
  it('reason notes are bounded, required only at new rejection, and immutable except erasure',async()=>{
    const f=await family(),i=await invoice(f),id=await pending(f,1,i),before=await request(id);
    await expect(run("UPDATE payment_requests SET reason_note='Fake note' WHERE id=?1",id)).rejects.toThrow();
    for(const value of [null,'','  ','\t\n\r','x'.repeat(201),'x\0y'])await expect(reject(id,'other',value)).rejects.toThrow();
    expect(await request(id)).toEqual(before);
    await expect(run("UPDATE payment_requests SET status='confirmed',confirmed_payment_id='missing',decided_by='user:u_admin',decided_at=?2,reason_note='Fake' WHERE id=?1",id,at)).rejects.toThrow();
    await reject(id,'other','x'.repeat(200));const settled=await request(id);
    expect(settled).toMatchObject({reason_code:'other',reason_note:'x'.repeat(200)});
    for(const sql of ["UPDATE payment_requests SET reason_note='changed' WHERE id=?1","UPDATE payment_requests SET reason_note=NULL WHERE id=?1","UPDATE payment_requests SET reason_code='no_proof' WHERE id=?1","UPDATE payment_requests SET amount=101 WHERE id=?1","DELETE FROM payment_requests WHERE id=?1"])await expect(run(sql,id)).rejects.toThrow(/append_only/);
    await expect(run("UPDATE payment_request_allocations SET amount=1 WHERE request_id=?1",id)).rejects.toThrow(/append_only/);
    await expect(run("DELETE FROM payment_request_allocations WHERE request_id=?1",id)).rejects.toThrow(/append_only/);
    expect(await request(id)).toEqual(settled);
    const stamp=(await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(f).first<{updated_at:string}>())!.updated_at;
    expect((await req('POST','/families/'+f+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:stamp})).status).toBe(200);
    expect(await request(id)).toEqual({...settled,reason_note:null});
    await expect(run("UPDATE payment_requests SET reason_note='Fake restored' WHERE id=?1",id)).rejects.toThrow(/family_anonymized/);
    expect(await request(id)).toEqual({...settled,reason_note:null});await fkCheck();
  });
  it('normal family merge preserves the note; erasure of the canonical family removes only that note',async()=>{
    const f=await family(),g=await family(1),i=await invoice(f),id=await pending(f,1,i);
    await reject(id,'other','Fake note for merge');const original=(await request(id))!;
    const stamp=async(fid:string)=>(await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(fid).first<{updated_at:string}>())!.updated_at;
    expect((await req('POST','/families/'+g+'/merge','admin',{source_family_id:f,expected_updated_at:await stamp(g),source_expected_updated_at:await stamp(f)})).status).toBe(200);
    const merged=(await request(id))!;expect(merged).toEqual({...original,family_id:g,updated_at:merged.updated_at});
    expect((await req('POST','/families/'+g+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:await stamp(g)})).status).toBe(200);
    expect(await request(id)).toEqual({...merged,reason_note:null});await fkCheck();
  });
  it('3A old API maps other without note to 409 without business or audit writes',async()=>{
    const f=await family(),i=await invoice(f),id=await pending(f,1,i),snapshot=async()=>Promise.all(['payment_requests','payment_request_allocations','payments','payment_allocations','invoices','events','audit_log'].map(rows)),before=await snapshot();
    const r=await call(frt,'POST','/api/billing/payment-requests/'+id+'/reject',{role:'admin',body:{reason_code:'other'}});
    expect(r.status).toBe(409);expect(await r.json()).toMatchObject({error:{code:'conflict',message:'payment request rejection reason unavailable or requires a note'}});expect(await snapshot()).toEqual(before);
  });
});
