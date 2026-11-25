import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canLifecycle, writeLifecycle } from '../client';
import { heldCanResume, lifecycleRequest, lifecycleState } from '../validation';
import { SubscriptionActions } from '../SubscriptionActions';
import type { Subscription } from '../types';
import { me, sig, transport } from './fixtures';
import { held, released, now, resume, resumeEnvelope } from './fixtures.lifecycle';

const actor=me('owner');
const row:Subscription={...released,status:'paused',pause_reservation_state:'released',pause_hold_until:'2026-12-27'};
const heldControl:Subscription={...row,pause_reservation_state:'held',pause_released_on:null};
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
describe('released reservation must never use held resume even before hold expiry',()=>{
  it('rejects resume state with future hold while allowing held positive control',()=>{
    expect(heldCanResume(row,now)).toBe(true);
    expect(lifecycleState(heldControl,'resume')).toBe(true);
    expect(lifecycleState(row,'resume')).toBe(false);
    expect(canLifecycle(actor,heldControl,'resume')).toBe(true);
    expect(canLifecycle(actor,row,'resume')).toBe(false);
    expect(canLifecycle(actor,row,'rereserve')).toBe(true);
  });
  it('rejects resume body solely because reservation was released',()=>{
    expect(heldCanResume(row,now)).toBe(true);
    expect(lifecycleRequest(heldControl,resume,false,undefined,now)).toStrictEqual({body:{expected_updated_at:row.updated_at},intent:{kind:'resume'}});
    expect(lifecycleRequest(row,resume,false,undefined,now)).toBeNull();
  });
  it('denies released held-resume POST before any network request',async()=>{
    const f=transport(resumeEnvelope);
    expect(heldCanResume(row,now)).toBe(true);
    await expect(writeLifecycle(actor,row,resume,sig,undefined,now)).rejects.toMatchObject({status:403,code:'forbidden'});
    expect(f).not.toHaveBeenCalled();
  });
  it('renders re-reserve and stop only, never held-resume control',async()=>{
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    const host=document.createElement('div');document.body.append(host);const root=createRoot(host),onLifecycle=vi.fn();
    const labels=()=>Array.from(host.querySelectorAll('button')).map(b=>b.textContent);
    try{
      await act(async()=>root.render(<SubscriptionActions me={actor} subscription={held} onChange={vi.fn()} onLifecycle={onLifecycle}/>));
      expect(labels()).toContain('رجوع من الإيقاف المؤقت');
      expect(labels()).not.toContain('إعادة حجز المكان');
      await act(async()=>root.render(<SubscriptionActions me={actor} subscription={row} onChange={vi.fn()} onLifecycle={onLifecycle}/>));
      expect(labels()).toEqual(['إعادة حجز المكان','إيقاف نهائي']);
      expect(labels()).not.toContain('رجوع من الإيقاف المؤقت');
      const button=Array.from(host.querySelectorAll('button')).find(b=>b.textContent==='إعادة حجز المكان');
      expect(button).toBeDefined();await act(async()=>button!.click());
      expect(onLifecycle).toHaveBeenCalledTimes(1);expect(onLifecycle).toHaveBeenCalledWith('rereserve');
    }finally{await act(async()=>root.unmount());host.remove();}
  });
});
