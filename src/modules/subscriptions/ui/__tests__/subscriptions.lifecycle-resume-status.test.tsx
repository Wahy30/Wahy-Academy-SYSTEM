import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canLifecycle, writeLifecycle } from '../client';
import { heldCanResume, lifecycleRequest, lifecycleState } from '../validation';
import { SubscriptionActions } from '../SubscriptionActions';
import type { Subscription } from '../types';
import { me, sig, transport } from './fixtures';
import { held, now, resume, resumeEnvelope } from './fixtures.lifecycle';

const actor=me('owner'),statuses=['stopped','active'] as const;
const control:Subscription={...held,status:'paused',pause_reservation_state:'held',pause_hold_until:'2026-12-27'};
const nonPaused=(status:typeof statuses[number]):Subscription=>({...control,status});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
describe('held resume requires paused subscription status, independently of reservation flag',()=>{
  it.each(statuses)('state and permission reject %s with otherwise identical held reservation',status=>{
    const row=nonPaused(status);
    expect(heldCanResume(row,now)).toBe(true);
    expect(lifecycleState(control,'resume')).toBe(true);
    expect(canLifecycle(actor,control,'resume')).toBe(true);
    expect(lifecycleState(row,'resume')).toBe(false);
    expect(canLifecycle(actor,row,'resume')).toBe(false);
  });
  it.each(statuses)('request rejects %s despite valid held reservation and future hold',status=>{
    const row=nonPaused(status);
    expect(heldCanResume(row,now)).toBe(true);
    expect(lifecycleRequest(control,resume,false,undefined,now)).toStrictEqual({body:{expected_updated_at:control.updated_at},intent:{kind:'resume'}});
    expect(lifecycleRequest(row,resume,false,undefined,now)).toBeNull();
  });
  it.each(statuses)('write rejects %s held-resume with forbidden and zero fetch calls',async status=>{
    const row=nonPaused(status),f=transport(resumeEnvelope);
    expect(heldCanResume(row,now)).toBe(true);
    await expect(writeLifecycle(actor,row,resume,sig,undefined,now)).rejects.toMatchObject({status:403,code:'forbidden'});
    expect(f).not.toHaveBeenCalled();
  });
  it.each(statuses)('DOM hides Resume for %s despite held reservation',async status=>{
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    const host=document.createElement('div');document.body.append(host);
    const root=createRoot(host),onLifecycle=vi.fn(),onChange=vi.fn();
    const labels=()=>Array.from(host.querySelectorAll('button')).map(b=>b.textContent);
    const render=async(subscription:Subscription)=>{await act(async()=>root.render(<SubscriptionActions me={actor} subscription={subscription} onChange={onChange} onLifecycle={onLifecycle}/>));};
    try{
      await render(control);expect(labels()).toEqual(['رجوع من الإيقاف المؤقت','إيقاف نهائي']);
      await render(nonPaused(status));expect(labels()).not.toContain('رجوع من الإيقاف المؤقت');
      expect(labels()).toEqual(status==='active'?['تغيير الاشتراك','إيقاف مؤقت','إيقاف نهائي']:[]);
      expect(onLifecycle).not.toHaveBeenCalled();
    }finally{await act(async()=>root.unmount());host.remove();}
  });
});
