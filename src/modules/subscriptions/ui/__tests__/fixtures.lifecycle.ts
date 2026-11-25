import { vi } from 'vitest';
import type { LifecycleAction, Subscription } from '../types';
import { response, urlPath } from './fixtures';
import { bookingNow, oldSubscription, changedSubscription, otherTeacher, capacity, slots } from './fixtures.booking';
export const now=bookingNow,today='2026-12-01',stamp=now.toISOString(),returnDate='2026-12-10';
export const active:Subscription={...oldSubscription};
export const held:Subscription={...active,status:'paused',paused_at:'2026-11-27T09:00:00.000Z',pause_return_date:returnDate,pause_reservation_state:'held',pause_hold_until:'2026-12-27',pause_warning_on:'2026-12-20',updated_at:'2026-11-27T09:00:00.000Z'};
export const released:Subscription={...held,pause_reservation_state:'released',pause_hold_until:'2026-11-30',pause_warning_on:'2026-11-29',pause_released_on:'2026-11-30',updated_at:'2026-11-30T09:00:00.000Z'};
export const pausedAck:Subscription={...active,status:'paused',paused_at:stamp,pause_return_date:returnDate,pause_reservation_state:'held',pause_hold_until:'2026-12-31',pause_warning_on:'2026-12-24',updated_at:stamp};
export const resumedAck:Subscription={...active,updated_at:stamp};
export const stoppedAck:Subscription={...active,status:'stopped',stop_reason_key:'other',end_date:today,updated_at:stamp};
export const replacement:Subscription={...changedSubscription,updated_at:stamp};
export const closed:Subscription={...released,status:'stopped',pause_reservation_state:null,pause_return_date:null,stop_reason_key:'changed',end_date:today,updated_at:stamp};
export const pause:Extract<LifecycleAction,{kind:'pause'}>={kind:'pause',return_date:returnDate,note:''};
export const stop:Extract<LifecycleAction,{kind:'stop'}>={kind:'stop',stop_reason_key:'other',note:''};
export const resume:Extract<LifecycleAction,{kind:'resume'}>={kind:'resume'};
export const rereserve:Extract<LifecycleAction,{kind:'rereserve'}>={kind:'rereserve',teacher_id:otherTeacher.id,tz:active.schedule_tz,schedules:slots,override_reason:''};
export const summary={conflicts:2,regenerated:3,teacher_unavailable:false};
export const pauseEnvelope={subscription:pausedAck},resumeEnvelope={subscription:resumedAck,...summary},stopEnvelope={subscription:stoppedAck},releaseEnvelope={subscription:replacement,capacity};
export function lifecycleBackend(post:()=>Response|Promise<Response>=()=>response(pauseEnvelope),detail:()=>Response|Promise<Response>=()=>response({subscription:active}),list:()=>Response|Promise<Response>=()=>response({subscriptions:[]})){
  const f=vi.fn(async(url:string,init?:RequestInit)=>init?.method==='POST'?post():urlPath(url)==='/api/subscriptions'?list():detail());vi.stubGlobal('fetch',f);return f;
}
export const posts=(f:ReturnType<typeof lifecycleBackend>)=>f.mock.calls.filter(c=>c[1]?.method==='POST');
export const reads=(f:ReturnType<typeof lifecycleBackend>)=>f.mock.calls.filter(c=>c[1]?.method==='GET');
