import { afterEach, describe, expect, it, vi } from 'vitest';
import { listSubscriptions, reviewBooking, writeSubscription } from '../client';
import { bookingPlan, defaultSubscriptions, matchesBookingMoney } from '../validation';
import type { Subscription } from '../types';
import { me, sig, transport, response } from './fixtures';
import { bookingNow, bookingFamilyFixture as family, bookingTeacher as teacher, bookingPackage as pkg, otherTeacher, otherPackage, bookingDraftFixture as draft, changedDraft, oldSubscription as old, createdSubscription as created, changedSubscription as changed, closedSubscription as closed, capacity, bookingBackend, writes } from './fixtures.booking';
const actor=me(),coordinator=me('coordinator'),bad={status:500,code:'internal'};
const newDraft={...changedDraft,package_id:otherPackage.id};
const newAck:Subscription={...changed,package:{id:otherPackage.id,key:otherPackage.key,lesson_minutes:otherPackage.lesson_minutes,lessons_per_week:otherPackage.lessons_per_week},agreed_amount:43210,price_list_id:'fictional-new-price'};
const create=()=>writeSubscription(actor,draft,family,teacher,pkg,sig,undefined,bookingNow);
const change=(original:Subscription=old)=>writeSubscription(actor,changedDraft,family,otherTeacher,pkg,sig,original,bookingNow);
const changeNew=()=>writeSubscription(actor,newDraft,family,otherTeacher,otherPackage,sig,old,bookingNow);
const createPlan=()=>bookingPlan(draft,family,teacher,pkg,false,undefined,bookingNow)!;
const changePlan=(original:Subscription=old)=>bookingPlan(changedDraft,family,otherTeacher,pkg,false,original,bookingNow)!;
const newPlan=()=>bookingPlan(newDraft,family,otherTeacher,otherPackage,false,old,bookingNow)!;
const noMoney=(s:Subscription):Subscription=>{const {agreed_amount,currency,price_list_id,...rest}=s;return rest;};
const noAmount=(s:Subscription):Subscription=>{const {agreed_amount,...rest}=s;return rest;};
const noReference=(s:Subscription):Subscription=>{const {price_list_id,...rest}=s;return rest;};
const reviewChange=async(ack:Subscription,original:Subscription=old,prior:Subscription=closed)=>{const f=bookingBackend(undefined,()=>response({subscriptions:[ack,prior]}));const result=await reviewBooking(actor,changePlan(original),[original.id],sig);expect(writes(f)).toHaveLength(0);expect(result.complete).toBe(true);return result.match;};
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
describe('booking money acknowledgements: independent financial guards',()=>{
  it('rejects_same_package_amount_drift',async()=>{transport({subscription:{...changed,agreed_amount:old.agreed_amount!+1},capacity});await expect(change()).rejects.toMatchObject(bad);});
  it('rejects_same_package_price_reference_drift',async()=>{transport({subscription:{...changed,price_list_id:'fictional-other-price'},capacity});await expect(change()).rejects.toMatchObject(bad);});
  it('rejects_missing_agreed_amount_on_create',async()=>{transport({subscription:noAmount(created),capacity});await expect(create()).rejects.toMatchObject(bad);});
  it('rejects_missing_agreed_amount_on_change',async()=>{transport({subscription:noAmount(newAck),capacity});await expect(changeNew()).rejects.toMatchObject(bad);});
  it('rejects_missing_historical_price_reference',async()=>{transport({subscription:noReference(changed),capacity});await expect(change()).rejects.toMatchObject(bad);});
  it('rejects_missing_reference_even_when_original_is_also_missing',async()=>{transport({subscription:noReference(changed),capacity});await expect(change(noReference(old))).rejects.toMatchObject(bad);});
  it('rejects_incomplete_original_money_snapshot',async()=>{transport({subscription:changed,capacity});await expect(change(noAmount(old))).rejects.toMatchObject(bad);});
  it.each([-1,1.5,Number.MAX_SAFE_INTEGER+1,NaN,Infinity])('rejects_invalid_amount_at_shared_ack_boundary_%s',agreed_amount=>{expect(matchesBookingMoney({...created,agreed_amount},createPlan())).toBe(false);});
  it('rejects_wrong_amount_during_review',async()=>{expect(await reviewChange({...changed,agreed_amount:old.agreed_amount!+1})).toBeNull();});
  it('rejects_wrong_price_reference_during_review',async()=>{expect(await reviewChange({...changed,price_list_id:'fictional-other-price'})).toBeNull();});
  it('rejects_missing_historical_reference_during_review',async()=>{expect(await reviewChange(noReference(changed))).toBeNull();});
  it('rejects_missing_reference_on_both_rows_during_review',async()=>{expect(await reviewChange(noReference(changed),noReference(old),noReference(closed))).toBeNull();});
  it('rejects_incomplete_original_amount_during_review',async()=>{expect(await reviewChange(changed,noAmount(old))).toBeNull();});
  it('rejects_missing_amount_during_review',async()=>{bookingBackend(undefined,()=>response({subscriptions:[noAmount(created)]}));expect(await reviewBooking(actor,createPlan(),[],sig)).toMatchObject({match:null,complete:true});});
  it('rejects_missing_new_package_amount_during_review',async()=>{bookingBackend(undefined,()=>response({subscriptions:[closed,noAmount(newAck)]}));expect(await reviewBooking(actor,newPlan(),[old.id],sig)).toMatchObject({match:null,complete:true});});
  it('rejects_ack_matching_mutated_old_instead_of_prewrite_snapshot',async()=>{
    const original={...old},wrong={...changed,agreed_amount:43210};
    bookingBackend(()=>{original.agreed_amount=wrong.agreed_amount;return response({subscription:wrong,capacity});});
    await expect(change(original)).rejects.toMatchObject(bad);
  });
  it('review_uses_prewrite_snapshot_not_mutated_old_or_closed_row',async()=>{
    const original={...old},plan=changePlan(original),wrong={...changed,agreed_amount:43210};
    original.agreed_amount=wrong.agreed_amount;
    bookingBackend(undefined,()=>response({subscriptions:[wrong,{...closed,agreed_amount:wrong.agreed_amount}]}));
    expect(await reviewBooking(actor,plan,[old.id],sig)).toMatchObject({match:null,complete:true});
  });
  it.each([0,1,43210,Number.MAX_SAFE_INTEGER])('accepts_new_package_server_price_%s',async agreed_amount=>{
    const ack={...newAck,agreed_amount};const f=transport({subscription:ack,capacity});
    expect((await changeNew()).subscription).toEqual(ack);
    const body=JSON.parse(String(f.mock.calls[0]![1]?.body));for(const k of ['agreed_amount','price_list_id','keptMoney','currency'])expect(body).not.toHaveProperty(k);
    bookingBackend(undefined,()=>response({subscriptions:[closed,ack]}));expect(await reviewBooking(actor,newPlan(),[old.id],sig)).toMatchObject({match:ack,complete:true});
  });
  it('preserves_zero_and_null_import_snapshot',async()=>{
    const original:Subscription={...old,source:'import',agreed_amount:0,price_list_id:null},ack={...changed,agreed_amount:0,price_list_id:null};
    transport({subscription:ack,capacity});expect((await change(original)).subscription).toEqual(ack);
    expect(await reviewChange(ack,original,{...closed,source:'import',agreed_amount:0,price_list_id:null})).toEqual(ack);
  });
  it('accepts_create_zero_without_deriving_a_list_price',async()=>{const ack={...created,agreed_amount:0,price_list_id:null};transport({subscription:ack,capacity});expect((await create()).subscription).toEqual(ack);});
  it.each([false,true])('never_retains_money_for_coordinator_in_create_and_review_%s',async injected=>{
    const ack=injected?created:noMoney(created);
    transport({subscription:ack,capacity});expect((await writeSubscription(coordinator,draft,family,teacher,pkg,sig,undefined,bookingNow)).subscription).toEqual(noMoney(created));
    bookingBackend(undefined,()=>response({subscriptions:[ack]}));
    expect(await reviewBooking(coordinator,createPlan(),[],sig)).toMatchObject({match:noMoney(created),complete:true});
    const result=await reviewBooking(coordinator,createPlan(),[],sig);
    for(const k of ['agreed_amount','price_list_id','currency'])expect(result.match).not.toHaveProperty(k);
  });
  it('coordinator_same_package_ack_and_review_accept_absent_money',async()=>{
    const original=noMoney(old),ack=noMoney(changed);transport({subscription:ack,capacity});
    expect((await writeSubscription(coordinator,changedDraft,family,otherTeacher,pkg,sig,original,bookingNow)).subscription).toEqual(ack);
    bookingBackend(undefined,()=>response({subscriptions:[noMoney(closed),changed]}));
    const result=await reviewBooking(coordinator,changePlan(original),[old.id],sig);
    expect(result.match).toEqual(ack);for(const k of ['agreed_amount','price_list_id','currency'])expect(result.match).not.toHaveProperty(k);
  });
  it('list_rows_without_financial_fields_still_parse',async()=>{const row=noMoney(created);transport({subscriptions:[row]});expect((await listSubscriptions(actor,defaultSubscriptions(),sig)).rows).toEqual([row]);});
});
