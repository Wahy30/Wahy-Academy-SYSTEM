import { expectErrorBody } from './support/reason-body';
// 3C: actual HTTP, D1 and audit; fictional labels only.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ApiError, type Principal } from '../src/contracts/api';
import { TxImpl } from '../src/worker/tx';
import { authorize } from '../src/worker/rbac';
import { def } from '../src/modules/billing/module';
import * as reasons from '../src/modules/billing/rejection-reasons';
import type { Ctx } from '../src/modules/billing/service';
import { frt } from './support/families-harness';
import { call } from './support/harness';
import { STALE_WRITE_MESSAGE as STALE } from '../src/shared/messages'; // الرسالة بقت عربي (7 ديسمبر 2026)
import { REASON_TEXT } from '../src/shared/reason-text';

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
async function fail(fn:()=>Promise<Response>,status:number,code:string,message?:string,reason?:string){
  const before=await snapshot(),r=await fn();expect(r.status).toBe(status);
  // عقد رسائل الخطأ: رفض الدور بيحمل reason صريح لكل حالة؛ الباقي زي ما هو
  expectErrorBody(await r.json(),code,message,reason);expect(await snapshot()).toEqual(before);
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
// The catalog survives between tests: restore the actual 0024 seed identities and all mutable values.
const seedAt='2026-01-01T00:00:00.000Z',seeds=[
  ["01J00000000000000000000001","amount_mismatch","المبلغ غير مطابق",10,0],
  ["01J00000000000000000000002","no_proof","لا يوجد إثبات دفع",20,0],
  ["01J00000000000000000000003","wrong_account","حساب الاستلام غير صحيح",30,0],
  ["01J00000000000000000000004","duplicate","عملية دفع مكررة",40,0],
  ["01J00000000000000000000005","txn_not_received","العملية غير موجودة أو لم يتم استلامها",50,0],
  ["01J00000000000000000000006","wrong_currency","العملة غير صحيحة",60,0],
  ["01J00000000000000000000007","incomplete_data","بيانات الدفع غير مكتملة",70,0],
  ["01J00000000000000000000008","other","أخرى",80,1]
] as const;
const triggerNames=['billing_rejection_reason_no_replace','billing_rejection_reason_no_delete','billing_rejection_reason_identity_locked'];
async function catalogTriggers(){
  const trgs=await Promise.all(triggerNames.map(name=>env.DB.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND name=?1 AND tbl_name='payment_rejection_reasons'").bind(name).first<{name:string;sql:string}>()));
  if(trgs.some(t=>!t?.sql))throw new Error('missing rejection reason trigger');
  return trgs.map(t=>t!);
}
async function resetCatalog(){
  const original=await catalogTriggers(),guard=original.find(t=>t.name==='billing_rejection_reason_no_delete')!;
  // Only non-seed fixture rows are removed. The guard is restored verbatim in the same atomic batch.
  await env.DB.batch([
    env.DB.prepare('DROP TRIGGER '+guard.name),
    env.DB.prepare('DELETE FROM payment_rejection_reasons WHERE id NOT IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(seeds.map(s=>s[0]))),
    env.DB.prepare(guard.sql),
    ...seeds.map(([id,code,label,sort,note])=>env.DB.prepare('UPDATE payment_rejection_reasons SET label=?3,active=1,sort_order=?4,requires_note=?5,updated_at=?6 WHERE id=?1 AND code=?2').bind(id,code,label,sort,note,seedAt)),
  ]);
  expect(await catalogTriggers()).toEqual(original);
  expect(await rows('payment_rejection_reasons')).toEqual(seeds.map(([id,code,label,sort_order,requires_note])=>({id,code,label,active:1,sort_order,requires_note,created_at:seedAt,created_by:null,updated_at:seedAt,deleted_at:null})));
}
beforeEach(resetCatalog);
afterEach(resetCatalog);
// Same real D1 interleaving as E3: the winner commits after the loser's reads, before the loser's batch.
async function race(loser:(db:D1Database)=>Promise<Response>,winner:()=>Promise<unknown>,message:string,reason?:string){
  const real=env.DB,proxy=Object.create(real) as D1Database;
  let reads=0,batches=0,settled:Awaited<ReturnType<typeof snapshot>>|undefined;
  proxy.prepare=(sql:string)=>{if(/^SELECT id,code,label,active,sort_order,requires_note,created_at,created_by,updated_at FROM payment_rejection_reasons WHERE code=/.test(sql))reads++;return real.prepare(sql);};
  proxy.batch=async statements=>{
    batches++;expect(batches).toBe(1);expect(reads).toBeGreaterThan(0);
    await winner();settled=await snapshot();return real.batch(statements);
  };
  const r=await loser(proxy);
  expect(batches).toBe(1);expect(settled).toBeDefined();
  expect(r.status).toBe(409);expectErrorBody(await r.json(),'conflict',message,reason);
  expect(await snapshot()).toEqual(settled);
}
describe('3C catalog management permissions and validation',()=>{
  it.each(['sales','marketing','coordinator','teacher'] as const)('%s cannot list, create or patch',async role=>{
    const message='role "'+role+'" lacks "settings.manage"';
    await fail(()=>send('GET','',{role}),403,'forbidden',message,'not_permitted');
    await fail(()=>post(valid,{role}),403,'forbidden',message,'not_permitted');await fail(()=>patch('no_proof',{active:false},{role}),403,'forbidden',message,'not_permitted');
  });
  it('anonymous and both scoped and unscoped service tokens are denied',async()=>{
    for(const opts of [{},{token:'billing.recordPayment',origin:null},{token:'settings.manage',origin:null}] as Options[]){
      const status=opts.token===undefined?401:403,code=status===401?'unauthorized':'forbidden';
      // 401 من غير سبب؛ و403 للتوكن بيتحقق منه كود+حالة بس، لأن مسار التوكن بيرمي سبب في حالة الدور ومساره الخاص في التانية
      for(const method of ['GET','POST','PATCH']){
        const r=await send(method,method==='PATCH'?'/no_proof':'',{...opts,...(method==='GET'?{}:{body:method==='POST'?valid:{active:false}})});
        expect(r.status).toBe(status);expect(await r.json()).toMatchObject({error:{code}});
      }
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
    for(const body of [null,[],{}, {...valid,active:false},{...valid,extra:1},{...valid,code:'A'},{...valid,code:'a__b'},{...valid,code:'a_'},{...valid,code:'a\n'},{...valid,code:'a'.repeat(65)},{...valid,label:' \t '},{...valid,label:'x'.repeat(121)},{...valid,label:'x\0y'},{...valid,label:'\ud800'},{...valid,requires_note:1},{...valid,requires_note:null},{...valid,sort_order:-1},{...valid,sort_order:1.5},{...valid,sort_order:2**53},{code:'fake_reason',label:'Fake'}])await fail(()=>post(body),400,'validation',undefined,'field_invalid_format');
    const r=await create({...valid,code:'a'.repeat(64),label:'ش'.repeat(119)+'😀',sort_order:0});expect(r).toMatchObject({code:'a'.repeat(64),label:'ش'.repeat(119)+'😀',sort_order:0,active:true,requires_note:false});
    await fail(()=>post({...valid,code:r.code}),409,'conflict',undefined,'duplicate_record');await fail(()=>post({...valid,code:'no_proof'}),409,'conflict',undefined,'duplicate_record');
  });
  it('PATCH rejects unknown keys, immutable code and invalid values; no DELETE route',async()=>{
    for(const b of [null,[],{},{code:'new_code'},{id:'fake'},{deleted_at:at},{created_by:'fake'},{label:''},{label:'x'.repeat(121)},{active:0},{active:null},{requires_note:'true'},{sort_order:-1},{sort_order:1.5}])await fail(()=>patch('no_proof',b),400,'validation',undefined,'field_invalid_format');
    await fail(()=>patch('other',{requires_note:false}),400,'validation','other always requires a note','field_required');
    await fail(()=>patch('missing_reason',{label:'Fake'}),404,'not_found',undefined,'invalid_state');
    await fail(()=>patch('bad code',{label:'Fake'}),400,'validation',undefined,'field_invalid_format');
    await fail(()=>send('GET','?active=true'),400,'validation',undefined,'field_invalid_format');
    await fail(()=>send('DELETE','/no_proof'),404,'not_found');
    await fail(()=>post(valid,{role:'admin',origin:'https://other.example'}),403,'csrf');
    await fail(()=>patch('no_proof',{active:false},{role:'owner',origin:null}),403,'csrf');
  });
});
describe('3C catalog updates, audit and atomic concurrency',()=>{
  it('owner creates, admin edits every mutable field; ordered list includes inactive; audit has exact old/new',async()=>{
    const before=await business(),initial=await read(),created=await create({...valid,label:'  Fake reason  '},{role:'owner'});
    expect(created).toMatchObject({...valid,active:true,created_by:'user:u_owner'});
    const updated=await change(created.code,{label:'Fake renamed',active:false,requires_note:true,sort_order:5});
    expect(updated).toEqual({...created,label:'Fake renamed',active:false,requires_note:true,sort_order:5,updated_at:updated.updated_at});
    const list=await read();expect(list).toHaveLength(initial.length+1);expect(list[0]).toEqual(updated);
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
    await fail(()=>patch('other',{active:false}),409,'conflict','at least one rejection reason must remain active','invalid_state');
    await change('no_proof',{active:true});await change('other',{active:false});
    expect((await read()).filter(r=>r.active).map(r=>r.code)).toEqual(['no_proof']);
  });
  it('two competing disables cannot leave zero active reasons',async()=>{
    await run("UPDATE payment_rejection_reasons SET active=0 WHERE code NOT IN ('no_proof','duplicate')");
    // Both must be active before the loser reads; otherwise this only tests the preflight guard.
    await run("UPDATE payment_rejection_reasons SET active=1 WHERE code IN ('no_proof','duplicate')");
    expect((await read()).filter(r=>r.active).map(r=>r.code)).toEqual(['no_proof','duplicate']);
    await race(db=>call(frt,'PATCH',path+'/no_proof',{role:'admin',body:{active:false},envOverride:{DB:db}}),async()=>{
      const winner=await change('duplicate',{active:false},{role:'owner'});expect(winner.active).toBe(false);
      expect((await read()).filter(r=>r.active).map(r=>r.code)).toEqual(['no_proof']);
    },REASON_TEXT.rejection_reason_changed);
    expect((await read()).filter(r=>r.active).map(r=>r.code)).toEqual(['no_proof']);
  });
  it('concurrent edits do not overwrite the winner or forge audit before values',async()=>{
    const original=(await read()).find(x=>x.code==='no_proof')!;
    const before=await audit(original.id);
    await race(db=>call(frt,'PATCH',path+'/no_proof',{role:'admin',body:{sort_order:99},envOverride:{DB:db}}),async()=>{
      const winner=await change('no_proof',{label:'Fake winner'},{role:'owner'});
      expect(winner).toMatchObject({label:'Fake winner',sort_order:original.sort_order});
    },REASON_TEXT.rejection_reason_changed);
    expect((await read()).find(x=>x.code==='no_proof')).toMatchObject({label:'Fake winner',sort_order:20});
    expect(await audit(original.id)).toHaveLength(before.length+1);
  });
  it('concurrent create of same code keeps exactly the winning row and audit',async()=>{
    expect((await read()).some(x=>x.code===valid.code)).toBe(false);
    await race(db=>call(frt,'POST',path,{role:'admin',body:valid,envOverride:{DB:db}}),async()=>{
      const winner=await create({...valid,label:'Fake winner'},{role:'owner'});expect(winner).toMatchObject({code:valid.code,label:'Fake winner'});
    },'rejection reason code already exists or changed','duplicate_record');
    const matches=(await read()).filter(x=>x.code===valid.code);expect(matches).toHaveLength(1);expect(matches[0]).toMatchObject({label:'Fake winner',created_by:'user:u_owner'});expect(await audit(matches[0]!.id)).toHaveLength(1);
  });
});
