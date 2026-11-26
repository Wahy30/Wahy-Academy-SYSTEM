// 3C: actual HTTP, D1 and audit; fictional labels only.
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { ApiError, type Principal } from '../src/contracts/api';
import { TxImpl } from '../src/worker/tx';
import { authorize } from '../src/worker/rbac';
import { def } from '../src/modules/billing/module';
import * as reasons from '../src/modules/billing/rejection-reasons';
import type { Ctx } from '../src/modules/billing/service';
import { frt } from './support/families-harness';
import { call } from './support/harness';

const path='/api/billing/rejection-reasons',entity='payment_rejection_reasons',at='2026-01-15T12:00:00.000Z';
const valid={code:'fake_reason',label:'Fake reason',requires_note:false,sort_order:25};
type Options=NonNullable<Parameters<typeof call>[3]>;
const send=(method:string,suffix='',opts:Options={role:'admin'})=>call(frt,method,path+suffix,opts);
const post=(body:unknown=valid,opts:Options={role:'admin'})=>send('POST','',{...opts,body});
const patch=(code:string,body:unknown,opts:Options={role:'admin'})=>send('PATCH','/'+encodeURIComponent(code),{...opts,body});
const run=(sql:string,...args:unknown[])=>env.DB.prepare(sql).bind(...args).run();
const rows=async(table:string)=>(await env.DB.prepare('SELECT * FROM '+table+' ORDER BY '+(table==='event_handlers_done'?'event_id,handler':'id')).all()).results;
const snapshot=()=>Promise.all(['payment_rejection_reasons','payment_requests','payment_request_allocations','payments','payment_allocations','invoices','invoice_lines','events','event_handlers_done','stage_history','settings','audit_log'].map(rows));
const business=()=>Promise.all(['payment_requests','payment_request_allocations','payments','payment_allocations','invoices','invoice_lines','events','event_handlers_done','stage_history','settings'].map(rows));
async function fail(fn:()=>Promise<Response>,status:number,code:string,message?:string){
  const before=await snapshot(),r=await fn();expect(r.status).toBe(status);
  expect(await r.json()).toEqual({error:{code,message:message??expect.any(String)}});expect(await snapshot()).toEqual(before);
}
async function audit(id:string){
  return (await env.DB.prepare("SELECT action,actor,before_json,after_json FROM audit_log WHERE entity=?1 AND entity_id=?2 ORDER BY at,id").bind(entity,id).all<{action:string;actor:string;before_json:string|null;after_json:string|null}>()).results;
}
type View={id:string;code:string;label:string;active:boolean;requires_note:boolean;sort_order:number;created_at:string;created_by:string|null;updated_at:string};
async function create(body:unknown=valid,opts:Options={role:'admin'}){
  const r=await post(body,opts);expect(r.status).toBe(201);return r.json<View>();
}
async function change(code:string,body:unknown,opts:Options={role:'admin'}){
  const r=await patch(code,body,opts);expect(r.status).toBe(200);return r.json<View>();
}
const read=async()=>{const r=await send('GET');expect(r.status).toBe(200);return (await r.json<{rows:View[]}>()).rows;};
describe('3C catalog management permissions and validation',()=>{
  it.each(['sales','marketing','coordinator','teacher'] as const)('%s cannot list, create or patch',async role=>{
    const message='role "'+role+'" lacks "settings.manage"';
    await fail(()=>send('GET','',{role}),403,'forbidden',message);
    await fail(()=>post(valid,{role}),403,'forbidden',message);await fail(()=>patch('no_proof',{active:false},{role}),403,'forbidden',message);
  });
  it('anonymous and both scoped and unscoped service tokens are denied',async()=>{
    for(const opts of [{},{token:'billing.recordPayment',origin:null},{token:'settings.manage',origin:null}] as Options[]){
      const status=opts.token===undefined?401:403,code=status===401?'unauthorized':'forbidden';
      for(const method of ['GET','POST','PATCH'])await fail(()=>send(method,method==='PATCH'?'/no_proof':'',{...opts,...(method==='GET'?{}:{body:method==='POST'?valid:{active:false}})}),status,code);
    }
  });
  it('direct service independently requires correct scope, permission, human role and matching actor',async()=>{
    const admin:Principal={kind:'user',role:'admin',userId:'u_admin'},token:Principal={kind:'service',tokenId:'t_fake',scopes:['settings.manage']};
    const good:Ctx={db:env.DB,now:new Date(at),auth:authorize(admin,'settings.manage')!,tx:new TxImpl({db:env.DB,module:def,actor:'user:u_admin'})};
    const before=await snapshot();
    for(const ctx of [{...good,auth:{...good.auth,scope:'own' as const}},{...good,auth:authorize(admin,'billing.recordPayment')!},{...good,auth:authorize(token,'settings.manage')!},{...good,auth:{...good.auth,principal:{kind:'user' as const,role:'sales' as const,userId:'u_admin'}}},{...good,tx:new TxImpl({db:env.DB,module:def,actor:'user:u_owner'})}]){
      for(const action of [()=>reasons.list(ctx,{}),()=>reasons.create(ctx,valid),()=>reasons.patch(ctx,'no_proof',{active:false})])await expect(action()).rejects.toMatchObject({code:'forbidden',message:'rejection reason management requires administration'});
    }
    expect(await snapshot()).toEqual(before);
  });
  it('strict create fields, code boundaries, label and flag types, integer sort order',async()=>{
    for(const body of [null,[],{}, {...valid,active:false},{...valid,extra:1},{...valid,code:'A'},{...valid,code:'a__b'},{...valid,code:'a_'},{...valid,code:'a\n'},{...valid,code:'a'.repeat(65)},{...valid,label:' \t '},{...valid,label:'x'.repeat(121)},{...valid,label:'x\0y'},{...valid,label:'\ud800'},{...valid,requires_note:1},{...valid,requires_note:null},{...valid,sort_order:-1},{...valid,sort_order:1.5},{...valid,sort_order:2**53},{code:'fake_reason',label:'Fake'}])await fail(()=>post(body),400,'validation');
    const r=await create({...valid,code:'a'.repeat(64),label:'ش'.repeat(119)+'😀',sort_order:0});expect(r).toMatchObject({code:'a'.repeat(64),label:'ش'.repeat(119)+'😀',sort_order:0,active:true,requires_note:false});
    await fail(()=>post({...valid,code:r.code}),409,'conflict');await fail(()=>post({...valid,code:'no_proof'}),409,'conflict');
  });
  it('PATCH rejects unknown keys, immutable code and invalid values; no DELETE route',async()=>{
    for(const b of [null,[],{},{code:'new_code'},{id:'fake'},{deleted_at:at},{created_by:'fake'},{label:''},{label:'x'.repeat(121)},{active:0},{active:null},{requires_note:'true'},{sort_order:-1},{sort_order:1.5}])await fail(()=>patch('no_proof',b),400,'validation');
    await fail(()=>patch('other',{requires_note:false}),400,'validation','other always requires a note');
    await fail(()=>patch('missing_reason',{label:'Fake'}),404,'not_found');
    await fail(()=>patch('bad code',{label:'Fake'}),400,'validation');
    await fail(()=>send('GET','?active=true'),400,'validation');
    await fail(()=>send('DELETE','/no_proof'),404,'not_found');
    await fail(()=>post(valid,{role:'admin',origin:'https://other.example'}),403,'csrf');
    await fail(()=>patch('no_proof',{active:false},{role:'owner',origin:null}),403,'csrf');
  });
});
describe('3C catalog updates, audit and atomic concurrency',()=>{
  it('owner creates, admin edits every mutable field; ordered list includes inactive; audit has exact old/new',async()=>{
    const before=await business(),created=await create({...valid,label:'  Fake reason  '},{role:'owner'});
    expect(created).toMatchObject({...valid,active:true,created_by:'user:u_owner'});
    const updated=await change(created.code,{label:'Fake renamed',active:false,requires_note:true,sort_order:5});
    expect(updated).toEqual({...created,label:'Fake renamed',active:false,requires_note:true,sort_order:5,updated_at:updated.updated_at});
    const list=await read();expect(list).toHaveLength(9);expect(list[0]).toEqual(updated);
    expect(list.map(r=>r.sort_order)).toEqual([...list.map(r=>r.sort_order)].sort((a,b)=>a-b));
    const after=await audit(created.id);expect(after).toHaveLength(2);
    const a=after.find(r=>r.action==='create')!,p=after.find(r=>r.action==='update')!;
    expect(a.actor).toBe('user:u_owner');expect(a.before_json).toBeNull();expect(JSON.parse(a.after_json!)).toEqual(created);
    expect(p.actor).toBe('user:u_admin');expect(JSON.parse(p.before_json!)).toEqual(created);expect(JSON.parse(p.after_json!)).toEqual(updated);
    const enabled=await change(created.code,{active:true},{role:'owner'});expect(enabled).toMatchObject({active:true,label:'Fake renamed',requires_note:true,sort_order:5});
    expect(await business()).toEqual(before);
  });
  it('tie ordering uses code, not insertion order; list never writes audit',async()=>{
    await create({...valid,code:'z_fake',sort_order:10});await create({...valid,code:'a_fake',sort_order:10});
    const before=await snapshot(),list=await read();
    expect(list.filter(r=>r.sort_order===10).map(r=>r.code)).toEqual(['a_fake','amount_mismatch','z_fake']);expect(await snapshot()).toEqual(before);
  });
  it('cannot disable last active reason; another active reason makes it possible',async()=>{
    await run("UPDATE payment_rejection_reasons SET active=0 WHERE code<>'other'");
    await fail(()=>patch('other',{active:false}),409,'conflict','at least one rejection reason must remain active');
    await change('no_proof',{active:true});await change('other',{active:false});
    expect((await read()).filter(r=>r.active).map(r=>r.code)).toEqual(['no_proof']);
  });
  it('two competing disables cannot leave zero active reasons',async()=>{
    await run("UPDATE payment_rejection_reasons SET active=0 WHERE code NOT IN ('no_proof','duplicate')");
    const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
    let batches=0,settled:Awaited<ReturnType<typeof snapshot>>|undefined;
    proxy.batch=async statements=>{batches++;await change('duplicate',{active:false},{role:'owner'});settled=await snapshot();return real.batch(statements);};
    const r=await patch('no_proof',{active:false},{role:'admin',envOverride:{DB:proxy}});expect(r.status).toBe(409);
    expect(batches).toBe(1);expect(settled).toBeDefined();expect(await snapshot()).toEqual(settled);
    expect((await read()).filter(r=>r.active).map(r=>r.code)).toEqual(['no_proof']);
  });
  it('concurrent edits do not overwrite the winner or forge audit before values',async()=>{
    const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
    let settled:Awaited<ReturnType<typeof snapshot>>|undefined,batches=0;
    proxy.batch=async statements=>{batches++;await change('no_proof',{label:'Fake winner'},{role:'owner'});settled=await snapshot();return real.batch(statements);};
    const r=await patch('no_proof',{sort_order:99},{role:'admin',envOverride:{DB:proxy}});expect(r.status).toBe(409);expect(batches).toBe(1);
    expect(settled).toBeDefined();expect(await snapshot()).toEqual(settled);expect((await read()).find(x=>x.code==='no_proof')).toMatchObject({label:'Fake winner',sort_order:20});
  });
  it('concurrent create of same code keeps exactly the winning row and audit',async()=>{
    const real=env.DB,proxy=Object.create(real) as D1Database;proxy.prepare=real.prepare.bind(real);
    let settled:Awaited<ReturnType<typeof snapshot>>|undefined,batches=0;
    proxy.batch=async statements=>{batches++;await create({...valid,label:'Fake winner'},{role:'owner'});settled=await snapshot();return real.batch(statements);};
    const r=await post(valid,{role:'admin',envOverride:{DB:proxy}});expect(r.status).toBe(409);expect(batches).toBe(1);expect(settled).toBeDefined();expect(await snapshot()).toEqual(settled);
    const matches=(await read()).filter(x=>x.code===valid.code);expect(matches).toHaveLength(1);expect(matches[0]).toMatchObject({label:'Fake winner',created_by:'user:u_owner'});expect(await audit(matches[0]!.id)).toHaveLength(1);
  });
});
