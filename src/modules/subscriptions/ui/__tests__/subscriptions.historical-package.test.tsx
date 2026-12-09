import { act, type ReactNode } from 'react';
import { openSearchOptions } from '../../../../web/__tests__/helpers/search-select';
import { chooseSearchOption, searchOptions } from '../../../../web/__tests__/helpers/search-select';
import { fieldByLabel } from '../../../../web/__tests__/helpers/field';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as client from '../client';
import { bookingBody, bookingDraft, bookingPlan } from '../validation';
import { PackagePicker } from '../PackagePicker';
import { SubscriptionForm } from '../SubscriptionForm';
import type { Package, Subscription } from '../types';
import { me, sig, subLabels, transport } from './fixtures';
import { bookingNow, bookingFamilyFixture as family, bookingTeacher as teacher, bookingPackage as pkg, otherTeacher, otherPackage, bookingDraftFixture as draft, changedDraft, oldSubscription as old, changedSubscription as changed, capacity, slots } from './fixtures.booking';
import { held, released, resume, rereserve, resumeEnvelope, releaseEnvelope, resumedAck, replacement } from './fixtures.lifecycle';
const actor=me(),inactive:Package={...pkg,active:false},unrelatedInactive:Package={...otherPackage,id:'fictional-inactive-other',active:false};
const price={id:'fictional-price-list',currency:'USD' as const,amount:918273,effective_from:'2026-11-01'};
const catalog=[{...inactive,prices:[price]},otherPackage,unrelatedInactive];
const strip=(p:Package)=>({id:p.id,key:p.key,lesson_minutes:p.lesson_minutes,lessons_per_week:p.lessons_per_week,active:p.active});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
describe('historical package: independent booking validation and loader guards',()=>{
  it('allows_teacher_change_with_current_inactive_package',async()=>{
    const plan=bookingPlan(changedDraft,family,otherTeacher,inactive,false,old,bookingNow);expect(plan).not.toBeNull();
    const f=transport({subscription:changed,capacity});
    expect(await client.writeSubscription(actor,changedDraft,family,otherTeacher,inactive,sig,old,bookingNow)).toEqual({subscription:changed,capacity});
    expect(JSON.parse(String(f.mock.calls[0]![1]?.body))).toEqual({teacher_id:otherTeacher.id,package_id:inactive.id,tz:changedDraft.tz,schedules:slots,expected_updated_at:old.updated_at});
  });
  it('allows_schedule_change_with_current_inactive_package',()=>{
    const d={...bookingDraft(old),schedules:[{...slots[0]!,start_local:'14:00'},slots[1]!]};
    const plan=bookingPlan(d,family,teacher,inactive,false,old,bookingNow);expect(plan).not.toBeNull();expect(bookingBody(plan!).schedules).toEqual(d.schedules);
    expect(plan!.keptMoney).toEqual({agreed_amount:old.agreed_amount,price_list_id:old.price_list_id});
  });
  it('rejects_inactive_package_on_create',async()=>{
    const f=transport({});expect(bookingPlan(draft,family,teacher,inactive,false,undefined,bookingNow)).toBeNull();
    await expect(client.writeSubscription(actor,draft,family,teacher,inactive,sig,undefined,bookingNow)).rejects.toMatchObject({status:400,code:'validation'});expect(f).not.toHaveBeenCalled();
  });
  it('rejects_switch_to_another_inactive_package_directly',async()=>{
    const d={...changedDraft,package_id:unrelatedInactive.id};
    expect(bookingPlan(d,family,otherTeacher,{...unrelatedInactive,active:true},false,old,bookingNow)).not.toBeNull();
    expect(bookingPlan(d,family,otherTeacher,unrelatedInactive,false,old,bookingNow)).toBeNull();
    const f=transport({});await expect(client.writeSubscription(actor,d,family,otherTeacher,unrelatedInactive,sig,old,bookingNow)).rejects.toMatchObject({status:400,code:'validation'});expect(f).not.toHaveBeenCalled();
  });
  it('rejects_inactive_current_package_with_invalid_old_state',()=>{
    expect(bookingPlan(changedDraft,family,otherTeacher,inactive,false,{...old,status:'paused'},bookingNow)).toBeNull();
  });
  it('loader_create_returns_only_active_even_when_catalog_contains_historical_package',async()=>{
    const f=transport({packages:catalog});expect(await client.bookingPackages(actor,sig)).toEqual([strip(otherPackage)]);expect(f.mock.calls[0]![0]).toBe('/api/subscriptions/packages');
  });
  it('loader_change_returns_only_current_inactive_and_active_without_prices',async()=>{
    const f=transport({packages:catalog});expect(await client.bookingPackages(actor,sig,old.package!.id)).toEqual([strip(inactive),strip(otherPackage)]);expect(f.mock.calls[0]![0]).toBe('/api/subscriptions/packages');
  });
  it('loader_does_not_invent_missing_current_package',async()=>{
    transport({packages:[otherPackage,unrelatedInactive]});expect(await client.bookingPackages(actor,sig,old.package!.id)).toEqual([strip(otherPackage)]);
  });
  it('loader_does_not_duplicate_current_active_package',async()=>{
    transport({packages:[{...pkg,prices:[price]},otherPackage,unrelatedInactive]});expect(await client.bookingPackages(actor,sig,old.package!.id)).toEqual([strip(pkg),strip(otherPackage)]);
  });
  it('preserves_inactive_package_on_held_resume',async()=>{
    const f=transport(resumeEnvelope);expect(await client.writeLifecycle(actor,held,resume,sig,undefined,bookingNow)).toMatchObject({subscription:resumedAck});
    expect(f).toHaveBeenCalledTimes(1);expect(f.mock.calls[0]![0]).toBe('/api/subscriptions/'+held.id+'/resume');expect(JSON.parse(String(f.mock.calls[0]![1]?.body))).toEqual({expected_updated_at:held.updated_at});
  });
  it('preserves_inactive_package_on_released_resume',async()=>{
    const f=transport(releaseEnvelope);expect(await client.writeLifecycle(actor,released,rereserve,sig,otherTeacher,bookingNow)).toEqual({subscription:replacement,capacity});
    expect(f).toHaveBeenCalledTimes(1);expect(f.mock.calls[0]![0]).toBe('/api/subscriptions/'+released.id+'/resume');expect(JSON.parse(String(f.mock.calls[0]![1]?.body))).toEqual({expected_updated_at:released.updated_at,teacher_id:otherTeacher.id,tz:rereserve.tz,schedules:slots});
  });
});
describe('historical package picker and form: independent display and resolution guards',()=>{
  let host:HTMLDivElement,root:Root;
  beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(bookingNow);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.useRealTimers();});
  const render=async(node:ReactNode)=>{await act(async()=>root.render(node));};
  const options=()=>openSearchOptions(host,'الباقة');
  const values=async()=>(await options()).map(o=>o.value);
  const current=async()=>(await options()).filter(o=>o.textContent.includes('الباقة الحالية'));
  const picker=(currentPackageId?:string,packages:Package[]=catalog)=><PackagePicker packages={packages} currentPackageId={currentPackageId} value={currentPackageId??''} labels={subLabels.packages} disabled={false} onChange={vi.fn()}/>;
  it('hides_inactive_packages_in_create_picker_even_if_loader_returns_them',async()=>{await render(picker());expect(await values()).toEqual([otherPackage.id]);expect(await current()).toHaveLength(0);});
  it('shows_only_current_inactive_package_on_change_even_if_loader_returns_others',async()=>{
    await render(picker(old.package!.id));expect(await values()).toEqual([inactive.id,otherPackage.id]);expect(await current()).toHaveLength(1);expect((await current())[0]?.value).toBe(inactive.id);expect((await current())[0]?.textContent).toContain('غير نشطة');expect(host.textContent).not.toContain(String(price.amount));
  });
  it('current_active_option_is_labelled_without_duplicate_entry',async()=>{
    await render(picker(old.package!.id,[pkg,otherPackage,unrelatedInactive]));expect(await values()).toEqual([pkg.id,otherPackage.id]);expect(await current()).toHaveLength(1);expect((await current())[0]?.value).toBe(pkg.id);expect((await current())[0]?.textContent).not.toContain('غير نشطة');
  });
  it('picker_does_not_invent_an_option_for_missing_current_id',async()=>{await render(picker(old.package!.id,[otherPackage,unrelatedInactive]));expect(await values()).toEqual([otherPackage.id]);expect(await current()).toHaveLength(0);});
  function form(original?:Subscription){
    vi.spyOn(client,'bookingFamilies').mockResolvedValue({families:[{id:family.id,parent_name:family.parent_name}],next_cursor:null});
    vi.spyOn(client,'bookingFamily').mockResolvedValue(family);vi.spyOn(client,'bookingTeachers').mockResolvedValue([teacher,otherTeacher]);vi.spyOn(client,'getBookingCapacity').mockResolvedValue(capacity);
    return <SubscriptionForm me={actor} old={original} labels={subLabels} onCancel={vi.fn()} onSaved={vi.fn()}/>;
  }
  const changeButton=()=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent==='تأكيد تغيير الاشتراك');
  async function changeTeacher(){const el=fieldByLabel<HTMLInputElement>(host,'المدرس','input');expect(el).not.toBeNull();await chooseSearchOption(host,el!,otherTeacher.id);}
  it('form_resolves_current_inactive_from_full_server_catalog',async()=>{
    transport({packages:catalog});await render(form(old));expect(await values()).toEqual([inactive.id,otherPackage.id]);expect((await current())[0]?.value).toBe(inactive.id);expect(changeButton()?.disabled).toBe(true);
    await changeTeacher();expect(changeButton()?.disabled).toBe(false);expect(host.textContent).not.toContain(String(price.amount));
  });
  it('extra_current_option_is_not_offered_on_create',async()=>{transport({packages:catalog});await render(form());expect(await values()).toEqual([otherPackage.id]);expect(await current()).toHaveLength(0);});
  it('form_current_active_is_not_added_twice',async()=>{transport({packages:[pkg,otherPackage,unrelatedInactive]});await render(form(old));expect(await values()).toEqual([pkg.id,otherPackage.id]);expect(await current()).toHaveLength(1);});
  it('form_missing_current_from_server_has_no_extra_option_or_valid_change',async()=>{
    transport({packages:[otherPackage,unrelatedInactive]});await render(form(old));expect(await values()).toEqual([otherPackage.id]);expect(await current()).toHaveLength(0);
    await changeTeacher();expect(changeButton()?.disabled).toBe(true);
  });
});
