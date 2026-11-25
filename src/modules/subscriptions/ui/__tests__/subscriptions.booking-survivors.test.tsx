import { afterEach, describe, expect, it, vi } from 'vitest';
import * as familyClient from '../../../families/ui/client';
import * as pipelineClient from '../../../pipeline/ui/client';
import { canonicalZone } from '../../../../shared/time';
import { bookingFamilies, bookingFamily, writeSubscription } from '../client';
import { bookingBody, bookingDraft, bookingPlan, eligibleFamily, parseCapacity } from '../validation';
import type { BookingDraft, BookingPlan, BookingSlot, Package, Subscription } from '../types';
import { me, sig, transport } from './fixtures';
import { bookingNow, bookingFamilyFixture as family, bookingTeacher as teacher, otherTeacher, bookingPackage as pkg, otherPackage, bookingDraftFixture as draft, changedDraft, oldSubscription as old, changedSubscription as changed, capacity } from './fixtures.booking';
const actor=me(),bad={status:500,code:'internal'},invalid={status:400,code:'validation'};
type FamilyCard=Awaited<ReturnType<typeof familyClient.getFamily>>;
type History=Awaited<ReturnType<typeof pipelineClient.getHistory>>;
function familyBoundary(patch:Record<string,unknown>={},children:unknown=family.children,history:unknown={family_id:family.id,current:{stage_key:family.stage_key}}){
  // Mock the lower client so its own identity check cannot hide the subscription-level guard.
  const get=vi.spyOn(familyClient,'getFamily').mockResolvedValue({family:{...family,...patch},children} as unknown as FamilyCard);
  const hist=vi.spyOn(pipelineClient,'getHistory').mockResolvedValue(history as History);
  return {get,hist};
}
const readFamily=()=>bookingFamily(actor,family.id,sig);
const plan=(d:BookingDraft=draft,p:Package=pkg,original?:Subscription)=>bookingPlan(d,family,teacher,p,false,original,bookingNow);
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
describe('booking survivors: family loaders with isolated lower-client boundary',()=>{
  it('S01 duplicate family ids are malformed',async()=>{
    const row={id:family.id,parent_name:family.parent_name};
    const f=transport({families:[row,{...row,parent_name:'أسرة تجريبية أخرى'}],next_cursor:null});
    await expect(bookingFamilies(actor,undefined,sig)).rejects.toMatchObject(bad);expect(f).toHaveBeenCalledTimes(1);
  });
  it.each([['number',123],['empty',''],['object',{cursor:'fictional'}]] as const)('S02 rejects invalid next_cursor %s',async(_kind,next_cursor)=>{
    const f=transport({families:[{id:family.id,parent_name:family.parent_name}],next_cursor});
    await expect(bookingFamilies(actor,undefined,sig)).rejects.toMatchObject(bad);expect(f).toHaveBeenCalledTimes(1);
  });
  it('S03 empty family id rejected before lower client or network',async()=>{
    const {get,hist}=familyBoundary(),f=transport({});
    await expect(bookingFamily(actor,'',sig)).rejects.toMatchObject(invalid);
    expect(get).not.toHaveBeenCalled();expect(hist).not.toHaveBeenCalled();expect(f).not.toHaveBeenCalled();
  });
  it('S04 wrong family identity is rejected despite lower client returning success',async()=>{
    const {get,hist}=familyBoundary({id:'fictional-other-family'});
    await expect(readFamily()).rejects.toMatchObject(bad);expect(get).toHaveBeenCalledWith(actor,family.id,sig);expect(hist).not.toHaveBeenCalled();
  });
  it.each([['missing',undefined],['empty',''],['number',123]] as const)('S05 rejects assignee_id %s',async(_kind,assignee_id)=>{
    const {get,hist}=familyBoundary({assignee_id});
    await expect(readFamily()).rejects.toMatchObject(bad);expect(get).toHaveBeenCalledTimes(1);expect(hist).not.toHaveBeenCalled();
  });
  it('S06 rejects invalid timezone before history',async()=>{
    const {hist}=familyBoundary({timezone:'Fictional/Invalid'});
    await expect(readFamily()).rejects.toMatchObject(bad);expect(hist).not.toHaveBeenCalled();
  });
  it('S06 accepts null timezone for otherwise eligible family',async()=>{
    const {hist}=familyBoundary({timezone:null});
    expect(await readFamily()).toEqual({...family,timezone:null});expect(hist).toHaveBeenCalledTimes(1);
  });
  it.each([123,'x'] as const)('S07 rejects malformed deleted_at %j',async deleted_at=>{
    const {hist}=familyBoundary({deleted_at});await expect(readFamily()).rejects.toMatchObject(bad);expect(hist).not.toHaveBeenCalled();
  });
  it.each([123,''] as const)('S08 rejects malformed merged_into_id %j',async merged_into_id=>{
    const {hist}=familyBoundary({merged_into_id});await expect(readFamily()).rejects.toMatchObject(bad);expect(hist).not.toHaveBeenCalled();
  });
  it.each([123,'x'] as const)('S09 rejects malformed anonymized_at %j',async anonymized_at=>{
    const {hist}=familyBoundary({anonymized_at});await expect(readFamily()).rejects.toMatchObject(bad);expect(hist).not.toHaveBeenCalled();
  });
  it('S10 duplicate child ids rejected even if both records are well formed',async()=>{
    const {hist}=familyBoundary({},[family.children[0],{...family.children[0]!,name:'طفل تجريبي آخر'}]);
    await expect(readFamily()).rejects.toMatchObject(bad);expect(hist).not.toHaveBeenCalled();
  });
  const inactive=[['deleted',{deleted_at:old.updated_at}],['merged',{merged_into_id:'fictional-family-two'}],['anonymized',{anonymized_at:old.updated_at}]] as const;
  it.each(inactive)('S11 %s family returns ineligible without history GET',async(_kind,patch)=>{
    const {get,hist}=familyBoundary(patch);
    const result=await readFamily();expect(result).toEqual({...family,...patch});expect(eligibleFamily(result)).toBe(false);
    expect(get).toHaveBeenCalledTimes(1);expect(hist).not.toHaveBeenCalled();
  });
  it('S11 live family history positive control',async()=>{
    const {get,hist}=familyBoundary({},family.children,{family_id:family.id,current:{stage_key:'active'}});
    expect(await readFamily()).toEqual({...family,stage_key:'active'});expect(get).toHaveBeenCalledTimes(1);expect(hist).toHaveBeenCalledTimes(1);expect(hist).toHaveBeenCalledWith(actor,family.id,sig);
  });
  it('S12 history for another family is rejected',async()=>{
    const {hist}=familyBoundary({},family.children,{family_id:'fictional-other-family',current:{stage_key:'active'}});
    await expect(readFamily()).rejects.toMatchObject(bad);expect(hist).toHaveBeenCalledTimes(1);expect(hist).toHaveBeenCalledWith(actor,family.id,sig);
  });
  it.each(inactive)('S13 %s family with invalid stored stage fails even without history lookup',async(_kind,patch)=>{
    const {hist}=familyBoundary({...patch,stage_key:'fictional-invalid-stage'});
    await expect(readFamily()).rejects.toMatchObject(bad);expect(hist).not.toHaveBeenCalled();
  });
  it('S14 change encodes original subscription ID in path, not in acknowledgement linkage',async()=>{
    const original={...old,id:'a/b?c'},ack={...changed,replaces_subscription_id:original.id};
    const f=transport({subscription:ack,capacity});
    expect(await writeSubscription(actor,changedDraft,family,otherTeacher,pkg,sig,original,bookingNow)).toEqual({subscription:ack,capacity});
    expect(f).toHaveBeenCalledTimes(1);expect(f.mock.calls[0]![0]).toBe('/api/subscriptions/a%2Fb%3Fc/change');expect(f.mock.calls[0]![1]?.method).toBe('POST');
  });
});
describe('booking survivors: independent plan and wire body guards',()=>{
  const sameDay:BookingSlot[]=[{weekday:1,start_local:'12:00'},{weekday:1,start_local:'14:00'}];
  it('S15 same weekday different times valid, identical slot invalid',()=>{
    const valid=plan({...draft,schedules:sameDay});expect(valid).not.toBeNull();expect(bookingBody(valid!).schedules).toEqual(sameDay);
    expect(plan({...draft,schedules:[sameDay[0]!,sameDay[0]!]})).toBeNull();
  });
  it('S16 reverse same-day times sort chronologically in outgoing body',()=>{
    const p=plan({...draft,schedules:[...sameDay].reverse()});expect(p).not.toBeNull();expect(bookingBody(p!).schedules).toEqual(sameDay);
  });
  it('S17 alias zone canonicalizes in outgoing body',()=>{
    const alias='US/Eastern',canonical=canonicalZone(alias);
    expect(canonical).toBe('America/New_York');expect(canonical).not.toBe(alias);
    const p=plan({...draft,tz:alias});expect(p).not.toBeNull();expect(p!.tz).toBe(canonical);expect(bookingBody(p!).tz).toBe(canonical);
  });
  it('S18 package-only change allowed even when lesson count stays equal',async()=>{
    const d={...bookingDraft(old),package_id:otherPackage.id},p=plan(d,otherPackage,old);
    expect(p).not.toBeNull();
    const ack={...changed,teacher_id:old.teacher_id,package:{id:otherPackage.id,key:otherPackage.key,lesson_minutes:otherPackage.lesson_minutes,lessons_per_week:otherPackage.lessons_per_week}};
    const f=transport({subscription:ack,capacity});
    expect(await writeSubscription(actor,d,family,teacher,otherPackage,sig,old,bookingNow)).toEqual({subscription:ack,capacity});
    expect(f).toHaveBeenCalledTimes(1);expect(JSON.parse(String(f.mock.calls[0]![1]?.body))).toEqual(bookingBody(p!));
  });
  it('S19 timezone-only change allowed',()=>{
    const d={...bookingDraft(old),tz:'America/New_York'},p=plan(d,pkg,old);
    expect(p).not.toBeNull();expect(bookingBody(p!)).toEqual({teacher_id:old.teacher_id,package_id:pkg.id,tz:'America/New_York',schedules:d.schedules,expected_updated_at:old.updated_at});
  });
  it('S19 teacher-only change allowed',()=>{
    const d={...bookingDraft(old),teacher_id:otherTeacher.id},p=bookingPlan(d,family,otherTeacher,pkg,false,old,bookingNow);
    expect(p).not.toBeNull();expect(bookingBody(p!).teacher_id).toBe(otherTeacher.id);
  });
  it('S20 schedule-only change allowed',()=>{
    const d={...bookingDraft(old),schedules:sameDay},p=plan(d,pkg,old);
    expect(p).not.toBeNull();expect(bookingBody(p!)).toEqual({teacher_id:old.teacher_id,package_id:pkg.id,tz:old.schedule_tz,schedules:sameDay,expected_updated_at:old.updated_at});
  });
  it.each(['9999-99-99','2026-13-45','zzzz','tomorrow'])('S21 malformed date %s not rejected merely by lexical past-date check',async start_date=>{
    expect(start_date>'2026-12-01').toBe(true);
    const d={...draft,start_date},f=transport({});expect(plan(d)).toBeNull();
    await expect(writeSubscription(actor,d,family,teacher,pkg,sig,undefined,bookingNow)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();
  });
  it('S22 body strips extra properties independently of plan normalization',()=>{
    const valid=plan();expect(valid).not.toBeNull();
    const enriched:BookingPlan={...valid!,schedules:valid!.schedules.map(s=>({...s,amount:42,private_field:'fictional',id:'fictional-slot'}))};
    const b=bookingBody(enriched);
    expect(b.schedules).toStrictEqual(valid!.schedules);
    for(const entry of b.schedules as BookingSlot[])expect(Object.keys(entry).sort()).toEqual(['start_local','weekday']);
  });
  it.each([['percent',Infinity],['percent',NaN],['warn_percent',Infinity],['warn_percent',NaN]] as const)('S23 rejects nonfinite %s (%s) directly, before JSON', (field,value)=>{
    expect(()=>parseCapacity({...capacity,[field]:value})).toThrow();
  });
});
