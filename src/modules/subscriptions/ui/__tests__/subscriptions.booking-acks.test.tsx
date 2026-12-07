import { afterEach, describe, expect, it, vi } from 'vitest';
import * as client from '../client';
import { bookingPlan } from '../validation';
import type { Subscription } from '../types';
import { me, note, sig, transport, response } from './fixtures';
import { bookingNow, bookingFamilyFixture as family, bookingTeacher as teacher, bookingPackage as pkg, otherTeacher, otherPackage, bookingDraftFixture as draft, changedDraft, oldSubscription as old, createdSubscription as created, changedSubscription as changed, closedSubscription as closed, capacity, bookingBackend, reads, writes } from './fixtures.booking';
const actor=me(),bad={status:500,code:'internal'};
const create=()=>client.writeSubscription(actor,draft,family,teacher,pkg,sig,undefined,bookingNow);
const change=()=>client.writeSubscription(actor,changedDraft,family,otherTeacher,pkg,sig,old,bookingNow);
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
describe('booking acknowledgements: isolated valid-shape semantic mismatches',()=>{
  it('create returns parsed ack and server capacity, sends exact non-price fields',async()=>{
    const f=transport({subscription:{...created,phone:note},capacity:{...capacity,extra:note}});
    expect(await create()).toEqual({subscription:created,capacity});expect(f).toHaveBeenCalledTimes(1);
    const [url,init]=f.mock.calls[0]!;expect(url).toBe('/api/subscriptions');expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({child_id:draft.child_id,teacher_id:teacher.id,package_id:pkg.id,currency:'EGP',start_date:draft.start_date,tz:draft.tz,schedules:draft.schedules});
  });
  const mismatches:readonly [string,Partial<Subscription>][]=[
    ['family',{family_id:'fictional-other-family'}],['child',{child_id:'fictional-other-child'}],['teacher',{teacher_id:otherTeacher.id}],
    ['package_id',{package:{...created.package!,id:otherPackage.id}}],['package_key_minutes',{package:{...created.package!,key:'m45_w2',lesson_minutes:45}}],
    ['start_date',{start_date:'2026-12-02'}],['zone',{schedule_tz:'America/New_York'}],['count',{schedules:created.schedules.slice(0,1)}],
    ['slot_time',{schedules:created.schedules.map((s,i)=>i===0?{...s,start_local:'14:00'}:s)}],
    ['slot_weekday',{schedules:created.schedules.map((s,i)=>i===0?{...s,weekday:2}:s)}],
    ['slot_zone',{schedules:created.schedules.map((s,i)=>i===0?{...s,tz:'America/New_York',next:{...s.next!,local:{...s.next!.local,tz:'America/New_York'}}}:s)}],
    ['status',{status:'paused'}],['currency',{currency:'USD'}],['replaces',{replaces_subscription_id:old.id}]
  ];
  it.each(mismatches)('create rejects independent mismatch %s',async(_field,patch)=>{
    const f=transport({subscription:{...created,...patch},capacity});await expect(create()).rejects.toMatchObject(bad);expect(f).toHaveBeenCalledTimes(1);
  });
  it('change keeps old currency on wire by omitting it, sends version and no start date',async()=>{
    const f=transport({subscription:changed,capacity});expect(await change()).toEqual({subscription:changed,capacity});
    expect(f.mock.calls[0]![0]).toBe('/api/subscriptions/'+old.id+'/change');
    expect(JSON.parse(String(f.mock.calls[0]![1]?.body))).toEqual({teacher_id:otherTeacher.id,package_id:pkg.id,tz:changedDraft.tz,schedules:changedDraft.schedules,expected_updated_at:old.updated_at});
  });
  it('visible change ack must keep existing currency even though currency was not sent',async()=>{
    transport({subscription:{...changed,currency:'EGP'},capacity});await expect(change()).rejects.toMatchObject(bad);
  });
  it('different package change also omits currency and money',async()=>{
    const d={...changedDraft,package_id:otherPackage.id},ack={...changed,package:{id:otherPackage.id,key:otherPackage.key,lesson_minutes:45,lessons_per_week:2}},f=transport({subscription:ack,capacity});
    expect((await client.writeSubscription(actor,d,family,otherTeacher,otherPackage,sig,old,bookingNow)).subscription).toEqual(ack);
    expect(JSON.parse(String(f.mock.calls[0]![1]?.body))).toEqual({teacher_id:otherTeacher.id,package_id:otherPackage.id,tz:d.tz,schedules:d.schedules,expected_updated_at:old.updated_at});
  });
  it.each([['wrong_link',{replaces_subscription_id:'fictional-other-old'}],['null_link',{replaces_subscription_id:null}],['same_id',{id:old.id}]] as const)('change rejects %s',async(_field,patch)=>{
    transport({subscription:{...changed,...patch},capacity});await expect(change()).rejects.toMatchObject(bad);
  });
  it('change effective date uses future old start rather than today',async()=>{
    const future={...old,start_date:'2026-12-10'},ack={...changed,start_date:future.start_date};
    transport({subscription:ack,capacity});expect((await client.writeSubscription(actor,changedDraft,family,otherTeacher,pkg,sig,future,bookingNow)).subscription).toEqual(ack);
  });
  it('coordinator parsed acknowledgement discards money and unknown fields',async()=>{
    const expected={...created};delete expected.currency;delete expected.agreed_amount;delete expected.price_list_id;
    transport({subscription:{...created,phone:note},capacity});
    expect((await client.writeSubscription(me('coordinator'),draft,family,teacher,pkg,sig,undefined,bookingNow)).subscription).toEqual(expected);
  });
  it.each([{}, {subscription:null,capacity},{subscription:created,capacity:null}])('rejects malformed envelope %j',async data=>{
    transport(data);await expect(create()).rejects.toMatchObject(bad);
  });
  const plan=bookingPlan(draft,family,teacher,pkg,false,undefined,bookingNow)!;
  const changePlan=bookingPlan(changedDraft,family,otherTeacher,pkg,false,old,bookingNow)!;
  it('review reads child list and does not accept matching preexisting id',async()=>{
    const f=bookingBackend(undefined,()=>response({subscriptions:[created]}));
    expect(await client.reviewBooking(actor,plan,[created.id],sig)).toMatchObject({match:null,complete:true});
    expect(writes(f)).toHaveLength(0);expect(reads(f)).toHaveLength(1);
    expect(new URL(reads(f)[0]![0],'https://fictional.test').searchParams.get('child_id')).toBe(draft.child_id);
  });
  it('review requires exactly one new matching row',async()=>{
    bookingBackend(undefined,()=>response({subscriptions:[created,{...created,id:'fictional-second-match'}]}));
    expect((await client.reviewBooking(actor,plan,[],sig)).match).toBeNull();
  });
  it('review rejects truncated list even containing an exact match',async()=>{
    bookingBackend(undefined,()=>response({subscriptions:[created,...Array.from({length:199},(_,i)=>({...old,id:'fictional-existing-'+i}))]}));
    expect(await client.reviewBooking(actor,plan,[],sig)).toMatchObject({match:null,complete:false});
  });
  it('billing reader review cannot accept a matching new row with a different currency',async()=>{
    bookingBackend(undefined,()=>response({subscriptions:[{...created,currency:'USD'}]}));expect((await client.reviewBooking(actor,plan,[],sig)).match).toBeNull();
  });
  it('coordinator review does not require server currency or amount',async()=>{
    bookingBackend(undefined,()=>response({subscriptions:[created]}));const result=await client.reviewBooking(me('coordinator'),plan,[],sig);expect(result.match?.id).toBe(created.id);expect(result.match).not.toHaveProperty('currency');expect(result.match).not.toHaveProperty('agreed_amount');
  });
  it('review matches newly seen create when complete',async()=>{
    bookingBackend(undefined,()=>response({subscriptions:[created]}));expect(await client.reviewBooking(actor,plan,[],sig)).toMatchObject({match:created,complete:true});
  });
  it('change review confirms both new row and old closure',async()=>{
    bookingBackend(undefined,()=>response({subscriptions:[changed,closed]}));expect(await client.reviewBooking(actor,changePlan,[old.id],sig)).toMatchObject({match:changed,complete:true});
  });
  it.each([['missing_old',null],['status',{...closed,status:'active'}],['reason',{...closed,stop_reason_key:'other'}],['end',{...closed,end_date:'2026-12-02'}],['version',{...closed,updated_at:old.updated_at}]] as const)('change review refuses unverified closure %s',async(_name,prior)=>{
    bookingBackend(undefined,()=>response({subscriptions:prior?[changed,prior]:[changed]}));expect((await client.reviewBooking(actor,changePlan,[old.id],sig)).match).toBeNull();
  });
});
