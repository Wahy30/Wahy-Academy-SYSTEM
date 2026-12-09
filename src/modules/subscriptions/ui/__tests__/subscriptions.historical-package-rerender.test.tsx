import { act } from 'react';
import { openSearchOptions } from '../../../../web/__tests__/helpers/search-select';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import * as client from '../client';
import { SubscriptionForm } from '../SubscriptionForm';
import type { Package, Subscription } from '../types';
import { me, subLabels, transport } from './fixtures';
import { bookingNow, bookingFamilyFixture as family, bookingTeacher as teacher, bookingPackage as pkg, otherPackage, oldSubscription as old, capacity } from './fixtures.booking';

it('reloads the historical package catalog when the current package changes on the same mounted form',async()=>{
  const actor=me(),a:Package={...pkg,active:false},b:Package={...otherPackage,active:false},active:Package={id:'fictional-active-package',key:'m60_w2',lesson_minutes:60,lessons_per_week:2,active:true};
  const second:Subscription={...old,id:'fictional-second-subscription',package:{id:b.id,key:b.key,lesson_minutes:b.lesson_minutes,lessons_per_week:b.lessons_per_week}};
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(bookingNow);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  try{
    vi.spyOn(client,'bookingFamily').mockResolvedValue(family);vi.spyOn(client,'bookingTeachers').mockResolvedValue([teacher]);vi.spyOn(client,'getBookingCapacity').mockResolvedValue(capacity);
    const fetch=transport({packages:[a,b,active]}),cancel=vi.fn(),saved=vi.fn();
    const requests=()=>fetch.mock.calls.filter(([url,init])=>url==='/api/subscriptions/packages'&&init?.method==='GET');
    const options=()=>openSearchOptions(host,'الباقة');
    const assertOptions=async(id:string)=>{const o=await options();expect(o.map(x=>x.value)).toEqual([id,active.id]);expect(o.filter(x=>x.textContent.includes('الباقة الحالية')).map(x=>x.value)).toEqual([id]);};
    const render=async(original:Subscription)=>{await act(async()=>root.render(<SubscriptionForm me={actor} old={original} labels={subLabels} onCancel={cancel} onSaved={saved}/>));};
    await render(old);const mountedForm=host.querySelector('form');expect(mountedForm).not.toBeNull();expect(requests()).toHaveLength(1);await assertOptions(a.id);
    // Same root and component type, no key or unmount: only the subscription props change.
    await render(second);expect(host.querySelector('form')).toBe(mountedForm);expect(requests()).toHaveLength(2);await assertOptions(b.id);
    await render(old);expect(host.querySelector('form')).toBe(mountedForm);expect(requests()).toHaveLength(3);await assertOptions(a.id);
    expect(requests()).toHaveLength(3);
  }finally{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();vi.useRealTimers();}
});
