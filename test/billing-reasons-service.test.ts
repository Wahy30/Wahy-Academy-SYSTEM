import { expectErrorBody } from './support/reason-body';
// 3B: catalog-backed rejections through HTTP, real D1 guards and fictional data only.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { createCard, frt, req, resetFamilies } from './support/families-harness';
import { call } from './support/harness';

const path='/api/billing/payment-requests',at=new Date(Date.now()-2*86400000).toISOString(),reasonConflict='payment request rejection reason unavailable or requires a note',raceConflict='payment request conflicts with existing records';
const run=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args).run();
async function cleanup(){
  const names=['billing_request_allocation_no_delete','billing_request_no_delete'];
  const triggers=await Promise.all(names.map(name=>env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(name).first<{sql:string}>()));
  if(triggers.some(t=>!t?.sql))throw new Error('missing request delete guard');
  await env.DB.batch([...names.map(name=>env.DB.prepare('DROP TRIGGER '+name)),...['payment_request_allocations','payment_requests','payment_allocations','invoice_lines','payments','invoices'].map(table=>env.DB.prepare('DELETE FROM '+table)),...triggers.map(t=>env.DB.prepare(t!.sql))]);
}
beforeEach(async()=>{await cleanup();await resetFamilies();});
afterEach(cleanup);
const rows=async(t:string)=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY '+(t==='event_handlers_done'?'event_id,handler':'id')).all()).results;
const financial=()=>Promise.all(['payments','payment_allocations','invoices','invoice_lines','events','event_handlers_done','families','stage_history','payment_request_allocations'].map(rows));
const snapshot=()=>Promise.all([financial(),rows('payment_requests'),rows('payment_rejection_reasons'),rows('audit_log')]);
const getRequest=(id:string)=>env.DB.prepare('SELECT * FROM payment_requests WHERE id=?1').bind(id).first();
async function fixture(){
  const f=(await createCard('+12125550180')).family.id,i=ulid();
  await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',1000,0,1000,'open',?3,?3)",i,f,at);
  const body={family_id:f,amount:100,currency:'USD',paid_at:at,idempotency_key:'00000000-0000-4000-8000-000000000001',allocations:[{invoice_id:i,amount:100}]};
  const response=await call(frt,'POST',path,{role:'sales',body});expect(response.status).toBe(200);
  const r=await response.json<{request_id:string;status:string}>();expect(r).toEqual({request_id:expect.any(String),status:'pending'});
  return {f,i,id:r.request_id};
}
const reject=(id:string,body:unknown,db=env.DB)=>call(frt,'POST',path+'/'+id+'/reject',{role:'admin',body,envOverride:{DB:db}});
async function error(r:Response,status:number,code:string,message:string){expect(r.status).toBe(status);expectErrorBody(await r.json(),code,message);}
async function unchanged(fn:()=>Promise<Response>,status=400,code='validation',message=reasonConflict){
  const before=await snapshot();await error(await fn(),status,code,message);expect(await snapshot()).toEqual(before);
}
async function success(id:string,body:unknown,code:string,note:string|null){
  const before=await financial(),r=await reject(id,body);expect(r.status).toBe(200);
  expect(await r.json()).toEqual({request_id:id,status:'rejected',confirmed_payment_id:null});
  expect(await getRequest(id)).toMatchObject({status:'rejected',reason_code:code,reason_note:note,decided_by:'user:u_admin',confirmed_payment_id:null});
  expect(await financial()).toEqual(before);
  const audit=(await env.DB.prepare("SELECT after_json FROM audit_log WHERE entity='payment_requests' AND entity_id=?1 AND action='reject'").bind(id).all<{after_json:string}>()).results;
  expect(audit).toHaveLength(1);expect(JSON.parse(audit[0]!.after_json)).toMatchObject({reason_code:code,has_reason_note:note!==null});
  expect(JSON.parse(audit[0]!.after_json)).not.toHaveProperty('reason_note');
  if(note)expect(audit[0]!.after_json).not.toContain(note);
}
describe('3B catalog-backed rejection',()=>{
  it.each(['amount_mismatch','no_proof','wrong_account','duplicate','txn_not_received','wrong_currency','incomplete_data'])('accepts active catalog code %s without a note',async code=>{
    const {id}=await fixture();await success(id,{reason_code:code},code,null);
  });
  it('accepts a new catalog code with its own note policy, never its display label',async()=>{
    const {id}=await fixture();
    await run("INSERT INTO payment_rejection_reasons(id,code,label,active,sort_order,requires_note,created_at,updated_at) VALUES(?1,'fake_new_reason','Fake label',1,90,1,?2,?2)",ulid(),at);
    await unchanged(()=>reject(id,{reason_code:'fake_new_reason'}));
    await unchanged(()=>reject(id,{reason_code:'Fake label'}),400,'validation','invalid payment request reason');
    await success(id,{reason_code:'fake_new_reason',reason_note:'Fake explanation'},'fake_new_reason','Fake explanation');
  });
  it('unknown and disabled codes return 400 without modifying request, money or audit',async()=>{
    const {id}=await fixture();await unchanged(()=>reject(id,{reason_code:'missing_reason'}));
    await run("UPDATE payment_rejection_reasons SET active=0 WHERE code='no_proof'");
    await unchanged(()=>reject(id,{reason_code:'no_proof'}));expect(await getRequest(id)).toMatchObject({status:'pending',reason_code:null,reason_note:null});
    await run("UPDATE payment_rejection_reasons SET active=1 WHERE code='no_proof'");
    await success(id,{reason_code:'no_proof'},'no_proof',null);
  });
  it('other requires a nonblank note; 200 Unicode code points are accepted',async()=>{
    const {id}=await fixture();
    for(const body of [{reason_code:'other'},{reason_code:'other',reason_note:''},{reason_code:'other',reason_note:' \t\n\u00a0 '}])await unchanged(()=>reject(id,body));
    const note='ش'.repeat(199)+'😀';await success(id,{reason_code:'other',reason_note:note},'other',note);
  });
  it('rejects invalid note types, excessive length, NUL, and unpaired surrogates; confirm cannot carry notes',async()=>{
    const {id}=await fixture();
    for(const reason_note of [null,1,true,{},[], 'x'.repeat(201),'x\0y','\ud800'])await unchanged(()=>reject(id,{reason_code:'other',reason_note}),400,'validation','invalid payment request reason note');
    await unchanged(()=>call(frt,'POST',path+'/'+id+'/confirm',{role:'admin',body:{reason_note:'Fake note'}}),400,'validation','invalid payment request decision');
    await success(id,{reason_code:'duplicate',reason_note:'  Fake optional note  '},'duplicate','Fake optional note');
  });
  it('optional whitespace note becomes null, and list/replay projections remain unchanged',async()=>{
    const {id}=await fixture();await success(id,{reason_code:'no_proof',reason_note:' \t '},'no_proof',null);
    const owner=await call(frt,'GET',path,{role:'admin'}),mine=await call(frt,'GET',path+'/mine',{role:'sales'});
    expect(owner.status).toBe(200);expect(mine.status).toBe(200);
    const a=await owner.json<{rows:Record<string,unknown>[]}>(),s=await mine.json<{rows:Record<string,unknown>[]}>();
    // 7 ديسمبر 2026: الصف بقى بيرجّع اسم الأسرة وحالتها مع الطلب (شاشة الاعتماد كانت بتكتب «مش متاح»).
    const keys=['id','family_id','family_name','family_name_state','amount','currency','paid_at','status','created_at','created_by','decided_by','decided_at','reason_code','confirmed_payment_id','allocations'];
    expect(a.rows).toHaveLength(1);expect(s.rows).toHaveLength(1);
    expect(Object.keys(a.rows[0]!).sort()).toEqual([...keys].sort());expect(Object.keys(s.rows[0]!).sort()).toEqual(keys.filter(k=>k!=='decided_by').sort());
  });
  it.each(['disable','require_note'] as const)('catalog %s between service read and real D1 batch returns 400 and retry works',async change=>{
    const {id}=await fixture(),real=env.DB,proxy=Object.create(real) as D1Database;
    let catalogReads=0,batches=0,afterWinner:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.prepare=(sql:string)=>{if(/^SELECT requires_note FROM payment_rejection_reasons/.test(sql))catalogReads++;return real.prepare(sql);};
    proxy.batch=async statements=>{
      batches++;expect(catalogReads).toBeGreaterThan(0);
      await real.prepare(change==='disable'?"UPDATE payment_rejection_reasons SET active=0 WHERE code='duplicate'":"UPDATE payment_rejection_reasons SET requires_note=1 WHERE code='duplicate'").run();
      afterWinner=await snapshot();return real.batch(statements);
    };
    const r=await reject(id,{reason_code:'duplicate'},proxy);
    // disable: الحارس عدّى ثم الحارس الذري في الـbatch كشف التغيير → 409 conflict (تغيّر بيانات حقيقي).
    // require_note: نفس الكتالوج اللي الحارس بيقراه بقى بيطلب ملاحظة → 400 field_required قبل أي كتابة.
    if(change==='disable'){await error(r,409,'conflict',raceConflict);expect(batches).toBe(1);}
    // require_note: لو قراءة الحارس شافت التغيير → 400 field_required قبل أي كتابة؛
    // ولو عدّى وشافه الحارس الذري → 409 conflict. الاتنين رفض نظيف ومفيش كتابة جزئية.
    else if(r.status===400){await error(r,400,'validation',reasonConflict);expect(batches).toBe(0);}
    else {await error(r,409,'conflict',raceConflict);expect(batches).toBe(1);}expect(afterWinner).toBeDefined();expect(await snapshot()).toEqual(afterWinner);
    expect(await getRequest(id)).toMatchObject({status:'pending',reason_code:null,reason_note:null,decided_by:null});
    if(change==='disable')await run("UPDATE payment_rejection_reasons SET active=1 WHERE code='duplicate'");
    else await unchanged(()=>reject(id,{reason_code:'duplicate'}));
    await success(id,{reason_code:'duplicate',reason_note:'Fake retry note'},'duplicate','Fake retry note');
  });
  it('reject note cannot be restored after anonymization; neither notes nor their content enter financial reads or audit',async()=>{
    const {f,id}=await fixture(),note='Fake private explanation';
    await success(id,{reason_code:'other',reason_note:note},'other',note);
    const a=await call(frt,'GET',path,{role:'admin'}),s=await call(frt,'GET',path+'/mine',{role:'sales'});
    expect(a.status).toBe(200);expect(s.status).toBe(200);
    for(const r of [a,s]){const body=await r.text();expect(body).not.toContain(note);expect(body).not.toContain('"reason_note"');}
    const original=(await getRequest(id))!,stamp=(await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(f).first<{updated_at:string}>())!.updated_at;
    expect((await req('POST','/families/'+f+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:stamp})).status).toBe(200);
    expect(await getRequest(id)).toEqual({...original,reason_note:null});
    expect(JSON.stringify(await rows('audit_log'))).not.toContain(note);
  });
  it('free text on a pending request of an anonymized family gives 409 and no partial writes',async()=>{
    const {f,id}=await fixture(),stamp=(await env.DB.prepare('SELECT updated_at FROM families WHERE id=?1').bind(f).first<{updated_at:string}>())!.updated_at;
    expect((await req('POST','/families/'+f+'/anonymize','admin',{reason:'erasure_request',expected_updated_at:stamp})).status).toBe(200);
    await unchanged(()=>reject(id,{reason_code:'other',reason_note:'Fake blocked note'}),409,'conflict',raceConflict);
    expect(await getRequest(id)).toMatchObject({status:'pending',reason_note:null});
  });
});
