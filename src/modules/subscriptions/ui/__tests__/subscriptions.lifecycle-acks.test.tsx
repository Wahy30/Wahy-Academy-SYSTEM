import { afterEach, describe, expect, it, vi } from 'vitest';
import { reviewLifecycle, writeLifecycle } from '../client';
import { lifecycleRequest } from '../validation';
import type { LifecycleAction, Subscription } from '../types';
import { me, sig, transport, response, note } from './fixtures';
import { otherTeacher, capacity } from './fixtures.booking';
import { now, active, held, released, pausedAck, resumedAck, stoppedAck, replacement, closed, pause, stop, resume, rereserve, summary, pauseEnvelope, resumeEnvelope, stopEnvelope, releaseEnvelope, lifecycleBackend, posts, reads } from './fixtures.lifecycle';
const actor=me(),bad={status:500,code:'internal'};
const write=(row:Subscription,a:LifecycleAction)=>writeLifecycle(actor,row,a,sig,a.kind==='rereserve'?otherTeacher:undefined,now);
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
describe('lifecycle response parsing and exact wire contracts',()=>{
  it('pause only sends version, date and trimmed note',async()=>{
    const f=transport({...pauseEnvelope,subscription:{...pausedAck,phone:note}});
    expect(await write(active,{...pause,note:'  fictional note  '})).toEqual({subscription:pausedAck});
    expect(f.mock.calls[0]![0]).toBe('/api/subscriptions/'+active.id+'/pause');
    expect(JSON.parse(String(f.mock.calls[0]![1]?.body))).toEqual({expected_updated_at:active.updated_at,return_date:'2026-12-10',note:'fictional note'});
  });
  it('held resume only sends version and returns server counters',async()=>{
    const f=transport(resumeEnvelope);
    expect(await write(held,resume)).toEqual({subscription:resumedAck,resumeSummary:summary});
    expect(f.mock.calls[0]![0]).toBe('/api/subscriptions/'+held.id+'/resume');expect(JSON.parse(String(f.mock.calls[0]![1]?.body))).toEqual({expected_updated_at:held.updated_at});
  });
  it('stop only sends version, manual reason and optional note',async()=>{
    const f=transport(stopEnvelope);expect(await write(active,stop)).toEqual({subscription:stoppedAck});
    expect(f.mock.calls[0]![0]).toBe('/api/subscriptions/'+active.id+'/stop');
    expect(JSON.parse(String(f.mock.calls[0]![1]?.body))).toEqual({expected_updated_at:active.updated_at,stop_reason_key:'other',note:null});
  });
  it('released resume posts to resume, preserves package and money, uses new linked ID',async()=>{
    const f=transport(releaseEnvelope);expect(await write(released,rereserve)).toEqual({subscription:replacement,capacity});
    expect(f.mock.calls[0]![0]).toBe('/api/subscriptions/'+released.id+'/resume');
    expect(JSON.parse(String(f.mock.calls[0]![1]?.body))).toEqual({expected_updated_at:released.updated_at,teacher_id:otherTeacher.id,tz:released.schedule_tz,schedules:released.schedules.map(s=>({weekday:s.weekday,start_local:s.start_local}))});
  });
  const commonMismatch:readonly [string,Partial<Subscription>][]=[
    ['id',{id:'fictional-other-id'}],['family',{family_id:'fictional-other-family'}],['child',{child_id:'fictional-other-child'}],['teacher',{teacher_id:otherTeacher.id}],['package',{package:{...active.package!,id:'fictional-other-package'}}],
    ['start',{start_date:'2026-11-29'}],['zone',{schedule_tz:'America/New_York'}],['replacement_link',{replaces_subscription_id:'fictional-other-prior'}],['schedule',{schedules:pausedAck.schedules.slice(0,1)}],
    ['version',{updated_at:active.updated_at}],['currency',{currency:'EGP'}],['amount',{agreed_amount:1}],['price_list_id',{price_list_id:'fictional-other-price'}]
  ];
  it.each(commonMismatch)('pause rejects otherwise valid ack mismatch %s',async(_n,patch)=>{
    transport({subscription:{...pausedAck,...patch}});await expect(write(active,pause)).rejects.toMatchObject(bad);
  });
  const pauseMismatch:readonly [string,Partial<Subscription>][]=[['status',{status:'active'}],['return',{pause_return_date:'2026-12-11'}],['reservation',{pause_reservation_state:'released'}],['paused_at',{paused_at:null}],['hold',{pause_hold_until:null}],['warning',{pause_warning_on:null}],['released',{pause_released_on:'2026-12-01'}]];
  it.each(pauseMismatch)('pause rejects ack %s',async(_n,patch)=>{transport({subscription:{...pausedAck,...patch}});await expect(write(active,pause)).rejects.toMatchObject(bad);});
  const resumeMismatch:readonly [string,Partial<Subscription>][]=[['status',{status:'paused'}],['paused_at',{paused_at:held.paused_at}],['return',{pause_return_date:held.pause_return_date}],['reservation',{pause_reservation_state:'held'}],['hold',{pause_hold_until:held.pause_hold_until}],['warning',{pause_warning_on:held.pause_warning_on}],['released',{pause_released_on:'2026-12-01'}]];
  it.each(resumeMismatch)('held resume rejects ack %s',async(_n,patch)=>{transport({...resumeEnvelope,subscription:{...resumedAck,...patch}});await expect(write(held,resume)).rejects.toMatchObject(bad);});
  it.each([{conflicts:-1},{regenerated:1.5},{teacher_unavailable:'false'}])('held resume rejects malformed server summary %j',async patch=>{transport({...resumeEnvelope,...patch});await expect(write(held,resume)).rejects.toMatchObject(bad);});
  const stopMismatch:readonly [string,Partial<Subscription>][]=[['status',{status:'active'}],['reason',{stop_reason_key:'changed'}],['end',{end_date:'2026-12-02'}],['return',{pause_return_date:'2026-12-10'}]];
  it.each(stopMismatch)('stop rejects ack %s',async(_n,patch)=>{transport({subscription:{...stoppedAck,...patch}});await expect(write(active,stop)).rejects.toMatchObject(bad);});
  const releaseMismatch:readonly [string,Partial<Subscription>][]=[
    ['same_id',{id:released.id}],['link',{replaces_subscription_id:'fictional-other-prior'}],['family',{family_id:'fictional-other-family'}],['child',{child_id:'fictional-other-child'}],['teacher',{teacher_id:active.teacher_id}],['package',{package:{...active.package!,id:'fictional-other-package'}}],
    ['status',{status:'paused'}],['start',{start_date:'2026-12-02'}],['zone',{schedule_tz:'America/New_York'}],['count',{schedules:replacement.schedules.slice(0,1)}],['version',{updated_at:released.updated_at}],['money',{agreed_amount:1}],['paused_at',{paused_at:held.paused_at}],['return',{pause_return_date:held.pause_return_date}],['reservation',{pause_reservation_state:'held'}],['hold',{pause_hold_until:held.pause_hold_until}],['warning',{pause_warning_on:held.pause_warning_on}],['release',{pause_released_on:released.pause_released_on}]
  ];
  it.each(releaseMismatch)('released resume rejects ack %s',async(_n,patch)=>{transport({...releaseEnvelope,subscription:{...replacement,...patch}});await expect(write(released,rereserve)).rejects.toMatchObject(bad);});
  it('released resume rejects missing capacity envelope',async()=>{transport({subscription:replacement});await expect(write(released,rereserve)).rejects.toMatchObject(bad);});
  it('coordinator acknowledgement strips money and extra private fields',async()=>{
    transport({subscription:{...pausedAck,phone:note}});const result=await writeLifecycle(me('coordinator'),active,pause,sig,undefined,now);
    const expected={...pausedAck};delete expected.agreed_amount;delete expected.currency;delete expected.price_list_id;
    expect(result).toEqual({subscription:expected});expect(result.subscription).not.toHaveProperty('phone');
  });
  it('stop of held pause keeps identity and clears return without requiring cleared historical pause timestamps',async()=>{
    const ack:Subscription={...held,status:'stopped',pause_reservation_state:null,pause_return_date:null,end_date:stoppedAck.end_date,stop_reason_key:'other',updated_at:stoppedAck.updated_at};
    const f=transport({subscription:ack});expect(await write(held,stop)).toEqual({subscription:ack});
    expect(JSON.parse(String(f.mock.calls[0]![1]?.body))).toEqual({expected_updated_at:held.updated_at,stop_reason_key:'other',note:null});
  });
  it('encoded lifecycle path cannot split on special subscription ID characters',async()=>{
    const row={...active,id:'a/b?c'},ack={...pausedAck,id:row.id},f=transport({subscription:ack});
    expect(await write(row,pause)).toEqual({subscription:ack});expect(f.mock.calls[0]![0]).toBe('/api/subscriptions/a%2Fb%3Fc/pause');
  });
  it('future original start date is retained as effective stop date',async()=>{
    const original={...active,start_date:'2026-12-20'},ack={...stoppedAck,start_date:original.start_date,end_date:original.start_date};
    transport({subscription:ack});expect(await write(original,stop)).toEqual({subscription:ack});
  });
});
describe('lifecycle review is read only and verifies released replacement and closure',()=>{
  const intent=lifecycleRequest(released,rereserve,false,otherTeacher,now)!.intent;
  it('released review reads original and child list, finds unique linked subscription',async()=>{
    const f=lifecycleBackend(undefined,()=>response({subscription:closed}),()=>response({subscriptions:[closed,replacement]}));
    expect(await reviewLifecycle(actor,released,intent,sig)).toEqual({match:replacement,unchanged:false});
    expect(posts(f)).toHaveLength(0);expect(reads(f)).toHaveLength(2);expect(reads(f)[0]![0]).toBe('/api/subscriptions/'+released.id);
    expect(new URL(reads(f)[1]![0],'https://fictional.test').searchParams.get('child_id')).toBe(released.child_id);
  });
  it.each([{family_id:'fictional-other-family'},{child_id:'fictional-other-child'},{status:'paused'},{stop_reason_key:'other'},{end_date:'2026-12-02'},{updated_at:released.updated_at}] as const)('review refuses invalid closure %j',async patch=>{
    const f=lifecycleBackend(undefined,()=>response({subscription:{...closed,...patch}}),()=>response({subscriptions:[replacement]}));
    expect(await reviewLifecycle(actor,released,intent,sig)).toEqual({match:null,unchanged:false});expect(reads(f)).toHaveLength(1);
  });
  it('review refuses ambiguous linked rows',async()=>{
    lifecycleBackend(undefined,()=>response({subscription:closed}),()=>response({subscriptions:[replacement,{...replacement,id:'fictional-second'}]}));
    expect(await reviewLifecycle(actor,released,intent,sig)).toEqual({match:null,unchanged:false});
  });
  it('review refuses incomplete child list',async()=>{
    lifecycleBackend(undefined,()=>response({subscription:closed}),()=>response({subscriptions:[replacement,...Array.from({length:199},(_,i)=>({...active,id:'fictional-existing-'+i}))]}));
    expect(await reviewLifecycle(actor,released,intent,sig)).toEqual({match:null,unchanged:false});
  });
  it('review refuses linked row with different teacher',async()=>{
    lifecycleBackend(undefined,()=>response({subscription:closed}),()=>response({subscriptions:[{...replacement,teacher_id:active.teacher_id}]}));
    expect(await reviewLifecycle(actor,released,intent,sig)).toEqual({match:null,unchanged:false});
  });
  it('pause review requires exact requested return date',async()=>{
    const p=lifecycleRequest(active,pause,false,undefined,now)!.intent;
    lifecycleBackend(undefined,()=>response({subscription:{...pausedAck,pause_return_date:'2026-12-11'}}));
    expect(await reviewLifecycle(actor,active,p,sig)).toEqual({match:null,unchanged:false});
  });
});
