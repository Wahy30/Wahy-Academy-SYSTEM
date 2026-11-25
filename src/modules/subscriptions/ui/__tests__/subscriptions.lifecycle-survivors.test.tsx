import { afterEach, describe, expect, it, vi } from 'vitest';
import * as apiModule from '../../../../web/api';
import * as teacherClient from '../../../teachers/ui/client';
import { addDays, canonicalZone, localDate, CAIRO_TZ } from '../../../../shared/time';
import { canLifecycle, rereserveTeachers, rereserveCapacity, reviewLifecycle, writeLifecycle } from '../client';
import { heldCanResume, lifecycleRequest, lifecycleState, validReturnDate } from '../validation';
import type { LifecycleAction, Subscription } from '../types';
import { me, sig, transport, response } from './fixtures';
import { otherTeacher, capacity } from './fixtures.booking';
import { now, today, returnDate, active, held, released, pausedAck, stoppedAck, pause, resume, stop, rereserve, pauseEnvelope, stopEnvelope, lifecycleBackend, posts, reads } from './fixtures.lifecycle';

const actor=me(),denied={status:403,code:'forbidden'},invalid={status:400,code:'validation'},bad={status:500,code:'internal'};
const request=(s:Subscription,a:LifecycleAction)=>lifecycleRequest(s,a,false,a.kind==='rereserve'?otherTeacher:undefined,now);
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});

describe('lifecycle survivors: independent client gates and reconciliation',()=>{
  it.each([['read-only sales',me('sales'),released],['active owner',actor,active]] as const)('S01 %s cannot load released-reservation teachers despite ordinary teacher read access',async(_label,user,row)=>{
    const lower=vi.spyOn(teacherClient,'listTeachers'),f=transport({teachers:[otherTeacher]});
    await expect(rereserveTeachers(user,row,sig)).rejects.toMatchObject(denied);
    expect(lower).not.toHaveBeenCalled();expect(f).not.toHaveBeenCalled();
  });
  it('S01 allowed released teacher loader positive control',async()=>{
    const lower=vi.spyOn(teacherClient,'listTeachers').mockResolvedValue([otherTeacher]);
    expect(await rereserveTeachers(actor,released,sig)).toEqual([otherTeacher]);expect(lower).toHaveBeenCalledTimes(1);expect(lower).toHaveBeenCalledWith(actor,'true',sig);
  });
  it.each(['','   '])('S02 rejects blank capacity teacher ID %j before GET',async id=>{
    const f=transport({teacher_id:id,...capacity});
    await expect(rereserveCapacity(actor,released,id,sig)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();
  });
  it('S03 null POST result from lower API boundary is malformed, not TypeError',async()=>{
    // api() normally rejects JSON null itself; bypass it to isolate writeLifecycle's envelope guard.
    const api=vi.spyOn(apiModule,'api').mockResolvedValue(null),f=transport(pauseEnvelope);
    await expect(writeLifecycle(actor,active,pause,sig,undefined,now)).rejects.toMatchObject(bad);
    expect(api).toHaveBeenCalledTimes(1);expect(api).toHaveBeenCalledWith('POST','/subscriptions/'+active.id+'/pause',{expected_updated_at:active.updated_at,return_date:returnDate,note:null},sig);expect(f).not.toHaveBeenCalled();
  });
  it.each([['array',[]],['string','fictional invalid envelope']] as const)('S03 rejects non-object %s POST response as malformed',async(_label,data)=>{
    const f=transport(data);await expect(writeLifecycle(actor,active,pause,sig,undefined,now)).rejects.toMatchObject(bad);expect(f).toHaveBeenCalledTimes(1);
  });
  it('S03 envelope guard rejects array even if lower API supplies a valid subscription property',async()=>{
    const api=vi.spyOn(apiModule,'api').mockResolvedValue(Object.assign([],{subscription:pausedAck}));
    await expect(writeLifecycle(actor,active,pause,sig,undefined,now)).rejects.toMatchObject(bad);expect(api).toHaveBeenCalledTimes(1);
  });
  const pauseIntent=request(active,pause)!.intent,releaseIntent=request(released,rereserve)!.intent;
  it.each([['read-only sales',me('sales'),active],['wrong original state',actor,held]] as const)('S04 review denies %s before detail GET',async(_label,user,row)=>{
    const f=transport({subscription:row});await expect(reviewLifecycle(user,row,pauseIntent,sig)).rejects.toMatchObject(denied);expect(f).not.toHaveBeenCalled();
  });
  it('S05 equal version and reservation but different status is not unchanged',async()=>{
    const current:Subscription={...active,status:'stopped'};
    const f=lifecycleBackend(undefined,()=>response({subscription:current}));
    expect(await reviewLifecycle(actor,active,pauseIntent,sig)).toEqual({match:null,unchanged:false});
    expect(posts(f)).toHaveLength(0);expect(reads(f)).toHaveLength(1);
  });
  it('S06 equal version and status but different reservation is not unchanged',async()=>{
    const current:Subscription={...held,pause_reservation_state:'released'};
    const intent=request(held,resume)!.intent,f=lifecycleBackend(undefined,()=>response({subscription:current}));
    expect(await reviewLifecycle(actor,held,intent,sig)).toEqual({match:null,unchanged:false});
    expect(posts(f)).toHaveLength(0);expect(reads(f)).toHaveLength(1);
  });
  it('S07 unchanged released reservation review returns unchanged true without child list request',async()=>{
    const list=vi.fn(()=>response({subscriptions:[]})),f=lifecycleBackend(undefined,()=>response({subscription:released}),list);
    expect(await reviewLifecycle(actor,released,releaseIntent,sig)).toEqual({match:null,unchanged:true});
    expect(list).not.toHaveBeenCalled();expect(posts(f)).toHaveLength(0);expect(reads(f)).toHaveLength(1);expect(reads(f)[0]![0]).toBe('/api/subscriptions/'+released.id);
  });
});

describe('lifecycle survivors: independent state and request validation',()=>{
  it('S08 released reservation cannot use held resume even with otherwise valid future hold date',()=>{
    // Keep a valid hold timestamp to avoid the separate expiry guard masking the state guard.
    const row:Subscription={...released,pause_hold_until:held.pause_hold_until};
    expect(heldCanResume(row,now)).toBe(true);expect(lifecycleState(row,'resume')).toBe(false);
    expect(canLifecycle(actor,row,'resume')).toBe(false);expect(request(row,resume)).toBeNull();
  });
  it.each(['active','stopped'] as const)('S09 non-paused %s cannot re-reserve even with released reservation flag',status=>{
    const row:Subscription={...released,status};
    expect(lifecycleState(row,'rereserve')).toBe(false);expect(canLifecycle(actor,row,'rereserve')).toBe(false);expect(request(row,rereserve)).toBeNull();
  });
  it.each(['zzz','2026-13-45','2027-02-30'])('S10 rejects non-ISO hold date %s despite later lexical ordering',pause_hold_until=>{
    expect(pause_hold_until>today).toBe(true);
    const row={...held,pause_hold_until};expect(heldCanResume(row,now)).toBe(false);expect(request(row,resume)).toBeNull();
  });
  it.each(['2026-12-32','2026-13-45','2027-02-30'])('S11 malformed return date %s satisfies lexical interval but is rejected',async return_date=>{
    expect(return_date>today&&return_date<=addDays(today,366)).toBe(true);
    const a={...pause,return_date},f=transport(pauseEnvelope);
    expect(validReturnDate(return_date,now)).toBe(false);expect(request(active,a)).toBeNull();
    await expect(writeLifecycle(actor,active,a,sig,undefined,now)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();
  });
  it.each(['','  \t\n  '])('S12 pause sends null for blank note %j',async note=>{
    const a={...pause,note},expected={expected_updated_at:active.updated_at,return_date:returnDate,note:null},f=transport(pauseEnvelope);
    expect(request(active,a)?.body).toStrictEqual(expected);
    expect(await writeLifecycle(actor,active,a,sig,undefined,now)).toEqual({subscription:pausedAck});
    expect(JSON.parse(String(f.mock.calls[0]![1]?.body))).toStrictEqual(expected);
  });
  it.each([['  fictional note  ','fictional note'],['  \t\n  ',null]] as const)('S13 stop trims note %j on request body and wire',async(note,expectedNote)=>{
    const a={...stop,note},expected={expected_updated_at:active.updated_at,stop_reason_key:'other',note:expectedNote},f=transport(stopEnvelope);
    expect(request(active,a)?.body).toStrictEqual(expected);
    expect(await writeLifecycle(actor,active,a,sig,undefined,now)).toEqual({subscription:stoppedAck});
    expect(JSON.parse(String(f.mock.calls[0]![1]?.body))).toStrictEqual(expected);
  });
  it.each([['null',null],['object with matching length',{length:2,0:rereserve.schedules[0],1:rereserve.schedules[1]}],['string with matching length','ab']] as const)('S14 non-array schedules %s safely return null instead of throwing',async(_label,schedules)=>{
    const a={...rereserve,schedules} as unknown as LifecycleAction,f=transport({});
    expect(request(released,a)).toBeNull();
    await expect(writeLifecycle(actor,released,a,sig,otherTeacher,now)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();
  });
  it('S15 released resume retains future start and uses Cairo today for past start',()=>{
    const future={...released,start_date:'2026-12-20'},p=request(future,rereserve);
    expect(p?.intent).toMatchObject({kind:'rereserve',plan:{start_date:future.start_date}});
    const midnight=new Date('2026-12-01T22:30:00.000Z'),cairoToday=localDate(midnight,CAIRO_TZ);
    expect(cairoToday).toBe('2026-12-02');
    expect(lifecycleRequest(released,rereserve,false,otherTeacher,midnight)?.intent).toMatchObject({kind:'rereserve',plan:{start_date:cairoToday}});
    expect(p?.body).not.toHaveProperty('start_date');
  });
  it('S16 released resume canonicalizes IANA alias before body construction',()=>{
    const alias='US/Eastern',canonical=canonicalZone(alias);expect(canonical).toBe('America/New_York');expect(canonical).not.toBe(alias);
    const p=request(released,{...rereserve,tz:alias});
    expect(p?.intent).toMatchObject({kind:'rereserve',plan:{tz:canonical}});expect(p?.body.tz).toBe(canonical);
  });
  it.each([
    ['weekday',[{weekday:3,start_local:'13:00'},{weekday:1,start_local:'12:00'}],[{weekday:1,start_local:'12:00'},{weekday:3,start_local:'13:00'}]],
    ['same-day time',[{weekday:1,start_local:'14:00'},{weekday:1,start_local:'12:00'}],[{weekday:1,start_local:'12:00'},{weekday:1,start_local:'14:00'}]]
  ] as const)('S17 released resume sorts %s in plan and exact request body',(_label,input,expected)=>{
    const p=request(released,{...rereserve,schedules:input.map(s=>({...s}))});
    expect(p?.intent).toMatchObject({kind:'rereserve',plan:{schedules:expected}});
    expect(p?.body).toStrictEqual({expected_updated_at:released.updated_at,teacher_id:otherTeacher.id,tz:released.schedule_tz,schedules:expected});
  });
});
