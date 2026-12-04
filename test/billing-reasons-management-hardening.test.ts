// 3C: isolate the human-principal guard from role and actor checks. Fictional fixtures only.
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { ApiError, API_ERROR_STATUS, type Principal } from '../src/contracts/api';
import type { ActorRef } from '../src/contracts/types';
import { TxImpl } from '../src/worker/tx';
import { authorize } from '../src/worker/rbac';
import { def } from '../src/modules/billing/module';
import * as reasons from '../src/modules/billing/rejection-reasons';
import type { Ctx } from '../src/modules/billing/service';
import { expectErrorBody } from './support/reason-body';
import { frt } from './support/families-harness';
import { call } from './support/harness';

const path='/api/billing/rejection-reasons',message='rejection reason management requires administration';
const valid={code:'fake_kind_guard',label:'Fake reason',requires_note:false,sort_order:90};
const token:Extract<Principal,{kind:'service'}>={kind:'service',tokenId:'t_fake_kind',scopes:['settings.manage']};
const rows=async(t:string)=>(await env.DB.prepare('SELECT * FROM '+t+' ORDER BY '+(t==='event_handlers_done'?'event_id,handler':'id')).all()).results;
const snapshot=()=>Promise.all(['payment_rejection_reasons','payment_requests','payment_request_allocations','payments','payment_allocations','invoices','invoice_lines','families','stage_history','settings','events','event_handlers_done','audit_log'].map(rows));
function context(principal:Principal,actor:ActorRef):Ctx{
  return {db:env.DB,now:new Date('2026-01-15T12:00:00.000Z'),auth:{principal,permission:'settings.manage',scope:'all'},tx:new TxImpl({db:env.DB,module:def,actor})};
}
function expectForbidden(error:unknown){
  expect(error).toBeInstanceOf(ApiError);expect(error).toMatchObject({code:'forbidden',message});
  expect(API_ERROR_STATUS[(error as ApiError).code]).toBe(403);
}
async function assertDirectDenied(ctx:Ctx){
  const before=await snapshot();
  let error:unknown=null;
  try{reasons.requireReasonAdmin(ctx);}catch(e){error=e;}
  expectForbidden(error);
  for(const invoke of [()=>reasons.list(ctx,{}),()=>reasons.create(ctx,valid),()=>reasons.patch(ctx,'no_proof',{label:'Fake blocked label'})]){
    expectForbidden(await invoke().then(()=>null,(e:unknown)=>e));
    expect(ctx.tx.pending).toBe(0);expect(await snapshot()).toEqual(before);
  }
}
describe('3C human principal boundary',()=>{
  it('a genuinely scoped service token reaches the management gate on all three routes and cannot write',async()=>{
    expect(authorize(token,'settings.manage')).toEqual({principal:token,permission:'settings.manage',scope:'all'});
    const before=await snapshot();
    for(const [method,suffix,body] of [['GET','',undefined],['POST','',valid],['PATCH','/no_proof',{label:'Fake blocked label'}]] as const){
      const r=await call(frt,method,path+suffix,{token:'settings.manage',origin:null,body});
      expect(r.status).toBe(403);expectErrorBody(await r.json(),'forbidden',message,'not_permitted');
      expect(await snapshot()).toEqual(before);
    }
    await assertDirectDenied(context(token,'service:t_fake_kind'));
  });
  it.each(['owner','admin'] as const)('rejects a synthetic service principal even with matching %s role and user actor',async role=>{
    const userId='u_'+role,actor:ActorRef='user:'+userId as ActorRef;
    const human:Principal={kind:'user',role,userId};
    const allowed=context(human,actor),before=await snapshot();
    expect(()=>reasons.requireReasonAdmin(allowed)).not.toThrow();
    expect(await reasons.list(allowed,{})).toHaveProperty('rows');
    expect(await snapshot()).toEqual(before);
    // Deliberately malformed test-only principal: every other guard operand passes.
    // This is not a valid authenticated token shape; it makes removing the kind check observable.
    const synthetic={...token,role,userId};
    expect(synthetic.kind).toBe('service');expect(synthetic.scopes).toContain('settings.manage');
    const ctx=context(synthetic,actor);
    expect(ctx.auth.permission).toBe('settings.manage');expect(ctx.auth.scope).toBe('all');
    expect(ctx.tx.actor).toBe('user:'+synthetic.userId);
    await assertDirectDenied(ctx);
  });
});
