import { act, type ReactNode } from 'react';
import { chooseSearchOption, openSearchOptions, searchOptions } from '../../../../web/__tests__/helpers/search-select';
import { pickDay } from '../../../../web/__tests__/date-picker-helpers';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpError, type Me } from '../../../../web/api';
import * as familyClient from '../../../families/ui/client';
import * as teacherClient from '../../../teachers/ui/client';
import * as client from '../client';
import { bookingBody, bookingDraft, bookingPlan, parseCapacity } from '../validation';
import { SubscriptionForm } from '../SubscriptionForm';
import { SubscriptionsShell } from './shell';
import { SubscriptionActions } from '../SubscriptionActions';
import { FamilyChildPicker } from '../FamilyChildPicker';
import { PackagePicker } from '../PackagePicker';
import { CapacityOverride, CapacityWarning } from '../CapacityWarning';
import { CAPACITY_OVERRIDE_KEYS } from '../../keys';
import type { BookingDraft, BookingFamily, Subscription } from '../types';
import { me, note, response, sig, subLabels, transport, urlPath, without, fakeBackend } from './fixtures';
import { bookingNow, bookingFamilyFixture as family, bookingTeacher as teacher, bookingPackage as pkg, otherTeacher, otherPackage, bookingDraftFixture as draft, changedDraft, oldSubscription as old, createdSubscription as created, changedSubscription as changed, capacity, slots } from './fixtures.booking';
import { fieldByLabel } from '../../../../web/__tests__/helpers/field';
const actor=me();
const plan=(d=draft,f=family,t=teacher,p=pkg,o?:Subscription,override=false)=>bookingPlan(d,f,t,p,override,o,bookingNow);
const body=(d=draft,f=family,t=teacher,p=pkg,o?:Subscription,override=false)=>{const result=plan(d,f,t,p,o,override);return result?bookingBody(result):null;};
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
describe('booking client guards and validation without POST',()=>{
  it.each(['owner','admin','coordinator'] as const)('can create/change for %s',role=>{
    expect(client.canBookSubscription(me(role))).toBe(true);expect(client.canChangeSubscription(me(role),old)).toBe(true);
  });
  it.each(['sales','marketing','teacher'] as const)('rejects booking from %s even with forged grants',async role=>{
    const u=me(role),injected={...u,permissions:[...u.permissions,'subscriptions.write','subscriptions.read','families.read','teachers.read']};
    const f=transport({});expect(client.canBookSubscription(injected)).toBe(false);
    await expect(client.writeSubscription(injected,draft,family,teacher,pkg,sig,undefined,bookingNow)).rejects.toMatchObject({status:403});expect(f).not.toHaveBeenCalled();
  });
  it.each(['subscriptions.read','subscriptions.write','families.read','teachers.read'])('revoked %s prevents booking before network',async permission=>{
    const f=transport({});await expect(client.writeSubscription(without(actor,permission),draft,family,teacher,pkg,sig,undefined,bookingNow)).rejects.toMatchObject({status:403});expect(f).not.toHaveBeenCalled();
  });
  it.each(['paused','stopped'] as const)('change only active, not %s',async status=>{
    const original={...old,status},f=transport({});expect(client.canChangeSubscription(actor,original)).toBe(false);
    expect(plan(changedDraft,family,otherTeacher,pkg,original)).toBeNull();
    await expect(client.writeSubscription(actor,changedDraft,family,otherTeacher,pkg,sig,original,bookingNow)).rejects.toMatchObject({status:403});expect(f).not.toHaveBeenCalled();
  });
  it('initial create has no guessed currency, date, zone or selected IDs',()=>{
    expect(bookingDraft()).toEqual({family_id:'',child_id:'',teacher_id:'',package_id:'',currency:'',start_date:'',end_date:'',tz:'',schedules:[],override_reason:'',override_note:'',backdate_reason:''}); // 9 ديسمبر (D6): النهاية خانة اختيارية وبتتبعت فاضية لو مش محددة // 7 ديسمبر: حقل سبب الأثر الرجعي (فاضي افتراضيًا)
  });
  it('change initializes only scheduling fields and never initializes currency or new start date',()=>{
    expect(bookingDraft(old)).toEqual({family_id:old.family_id,child_id:old.child_id,teacher_id:old.teacher_id,package_id:old.package!.id,currency:'',start_date:'',end_date:'',tz:old.schedule_tz,schedules:slots,override_reason:'',override_note:'',backdate_reason:''});
  });
  const invalidDrafts:readonly [string,Partial<BookingDraft>][]=[
    ['wrong_family',{family_id:'fictional-other-family'}],['foreign_child',{child_id:'fictional-other-child'}],
    ['wrong_teacher',{teacher_id:otherTeacher.id}],['wrong_package',{package_id:otherPackage.id}],
    ['blank_currency',{currency:''}],['unknown_currency',{currency:'EUR'}],['invalid_date',{start_date:'2026-02-30'}],['past_date',{start_date:'2026-11-30'}],['invalid_zone',{tz:'fictional-zone'}],
    ['count',{schedules:slots.slice(0,1)}],['weekday',{schedules:[{...slots[0]!,weekday:1.5},slots[1]!]}],['time',{schedules:[{...slots[0]!,start_local:'25:00'},slots[1]!]}],
    ['duplicate',{schedules:[slots[0]!,slots[0]!]}],['unauthorized_override',{override_reason:'owner_approved'}]
  ];
  it.each(invalidDrafts)('validation rejects %s without a POST',async(_field,patch)=>{
    const d={...draft,...patch},f=transport({});expect(body(d)).toBeNull();
    const user=patch.override_reason?me('coordinator'):actor;
    await expect(client.writeSubscription(user,d,family,teacher,pkg,sig,undefined,bookingNow)).rejects.toMatchObject({status:400});expect(f).not.toHaveBeenCalled();
  });
  const ineligible:readonly [string,Partial<BookingFamily>][]=[['deleted',{deleted_at:old.updated_at}],['merged',{merged_into_id:'fictional-family-two'}],['anonymized',{anonymized_at:old.updated_at}],['disqualified',{stage_key:'disqualified'}]];
  it.each(ineligible)('rejects %s family',async(_n,patch)=>{
    const f={...family,...patch},fetch=transport({});expect(plan(draft,f)).toBeNull();
    await expect(client.writeSubscription(actor,draft,f,teacher,pkg,sig,undefined,bookingNow)).rejects.toMatchObject({status:400});expect(fetch).not.toHaveBeenCalled();
  });
  it.each([{active:false},{user_id:null}])('rejects inactive or unlinked teacher %j',async patch=>{
    const t={...teacher,...patch},f=transport({});expect(plan(draft,family,t)).toBeNull();
    await expect(client.writeSubscription(actor,draft,family,t,pkg,sig,undefined,bookingNow)).rejects.toMatchObject({status:400});expect(f).not.toHaveBeenCalled();
  });
  it('rejects inactive package',async()=>{
    const p={...pkg,active:false},f=transport({});expect(plan(draft,family,teacher,p)).toBeNull();
    await expect(client.writeSubscription(actor,draft,family,teacher,p,sig,undefined,bookingNow)).rejects.toMatchObject({status:400});expect(f).not.toHaveBeenCalled();
  });
  it('rejects malformed schedule entry before accessing weekday',()=>{
    const d={...draft,schedules:[null,slots[1]]} as unknown as BookingDraft;expect(plan(d)).toBeNull();
  });
  it('no-op change including reordered same slots never posts',async()=>{
    const d={...bookingDraft(old),schedules:[...slots].reverse()},f=transport({});
    expect(plan(d,family,teacher,pkg,old)).toBeNull();await expect(client.writeSubscription(actor,d,family,teacher,pkg,sig,old,bookingNow)).rejects.toMatchObject({status:400});expect(f).not.toHaveBeenCalled();
  });
  it.each([{currency:'USD'},{start_date:'2026-12-02'}])('change rejects injected date/currency %j',async patch=>{
    const d={...changedDraft,...patch},f=transport({});
    expect(plan(d,family,otherTeacher,pkg,old)).toBeNull();await expect(client.writeSubscription(actor,d,family,otherTeacher,pkg,sig,old,bookingNow)).rejects.toMatchObject({status:400});expect(f).not.toHaveBeenCalled();
  });
  it('change rejects wrong family even if valid family/child pair',()=>{
    const f={...family,id:'fictional-other-family'},d={...changedDraft,family_id:f.id};expect(plan(d,f,otherTeacher,pkg,old)).toBeNull();
  });
  it('change rejects wrong child even if child belongs to family',()=>{
    const f={...family,children:[...family.children,{id:'fictional-child-two',name:'طفل تجريبي'}]},d={...changedDraft,child_id:'fictional-child-two'};expect(plan(d,f,otherTeacher,pkg,old)).toBeNull();
  });
  it.each([{id:''},{updated_at:'bad'},{start_date:'bad'},{package:null}])('change rejects invalid original %j',patch=>{
    expect(plan(changedDraft,family,otherTeacher,pkg,{...old,...patch})).toBeNull();
  });
  it('owner and admin override only approved server keys',async()=>{
    for(const role of ['owner','admin'] as const)expect(client.canOverrideCapacity(me(role))).toBe(true);
    expect(client.canOverrideCapacity(me('coordinator'))).toBe(false);
    for(const key of CAPACITY_OVERRIDE_KEYS)expect(body({...draft,override_reason:key},family,teacher,pkg,undefined,true)?.capacity_override_reason_key).toBe(key);
    const f=transport({});await expect(client.writeSubscription(actor,{...draft,override_reason:'fictional-unknown'},family,teacher,pkg,sig,undefined,bookingNow)).rejects.toMatchObject({status:400});expect(f).not.toHaveBeenCalled();
  });
  it('owner missing write permission cannot override',()=>expect(client.canOverrideCapacity(without(actor,'subscriptions.write'))).toBe(false));
  it('create/change bodies allowlist fields even if money injected into draft and schedule',()=>{
    const d={...draft,amount:5,price_list_id:'fictional-price',agreed_amount:8,schedules:slots.map(s=>({...s,amount:4}))};
    expect(body(d)).toEqual({child_id:d.child_id,teacher_id:d.teacher_id,package_id:d.package_id,currency:'EGP',start_date:d.start_date,tz:d.tz,schedules:slots});
    expect(body({...d,...changedDraft},family,otherTeacher,pkg,old)).toEqual({teacher_id:otherTeacher.id,package_id:pkg.id,tz:d.tz,schedules:slots,expected_updated_at:old.updated_at});
  });
  it('capacity exact server numbers and flags, even inconsistent with frontend arithmetic',async()=>{
    const c={...capacity,percent:123.4,near_limit:false,at_limit:false},f=transport({teacher_id:teacher.id,...c,extra:note});
    expect(await client.getBookingCapacity(actor,teacher.id,sig)).toEqual(c);
    expect(f.mock.calls[0]![0]).toBe('/api/subscriptions/capacity?teacher_id='+teacher.id);
  });
  it('capacity rejects foreign teacher identity',async()=>{transport({teacher_id:otherTeacher.id,...capacity});await expect(client.getBookingCapacity(actor,teacher.id,sig)).rejects.toMatchObject({status:500});});
  it('capacity rejects blank teacher before GET',async()=>{const f=transport({});await expect(client.getBookingCapacity(actor,'',sig)).rejects.toMatchObject({status:400});expect(f).not.toHaveBeenCalled();});
  it.each([{used_minutes:-1},{used_minutes:1.5},{max_minutes:0},{max_minutes:2.5},{percent:NaN},{warn_percent:101},{near_limit:'true'},{at_limit:0}])('capacity parser rejects invalid field %j',patch=>expect(()=>parseCapacity({...capacity,...patch})).toThrow());
  it('restricted loaders fail before lower client and network',async()=>{
    const denied=me('sales'),l=vi.spyOn(familyClient,'listFamilies'),g=vi.spyOn(familyClient,'getFamily'),t=vi.spyOn(teacherClient,'listTeachers'),f=transport({});
    await expect(client.bookingFamilies(denied,undefined,sig)).rejects.toMatchObject({status:403});
    await expect(client.bookingFamily(denied,family.id,sig)).rejects.toMatchObject({status:403});
    await expect(client.bookingTeachers(denied,sig)).rejects.toMatchObject({status:403});
    await expect(client.bookingPackages(denied,sig)).rejects.toMatchObject({status:403});
    await expect(client.getBookingCapacity(denied,teacher.id,sig)).rejects.toMatchObject({status:403});
    await expect(client.bookingSnapshot(denied,draft.child_id,sig)).rejects.toMatchObject({status:403});
    expect(l).not.toHaveBeenCalled();expect(g).not.toHaveBeenCalled();expect(t).not.toHaveBeenCalled();expect(f).not.toHaveBeenCalled();
  });
  it('booking teacher loader keeps unlinked profiles and drops inactive ones',async()=>{
    // ٩ ديسمبر ٢٠٢٦: اللي من غير حساب بقى يرجع للشاشة عشان تتقفل بسببه — مش يتشال في صمت.
    const unlinked={...otherTeacher,user_id:null};
    vi.spyOn(teacherClient,'listTeachers').mockResolvedValue([teacher,{...otherTeacher,active:false},unlinked]);
    expect(await client.bookingTeachers(actor,sig)).toEqual([teacher,unlinked]);
  });
  it('booking packages contain no price fields even for owner',async()=>{
    const p={...pkg,prices:[{id:'fictional-price',currency:'USD',amount:12345,effective_from:draft.start_date}]};
    transport({packages:[p,{...otherPackage,active:false}]});expect(await client.bookingPackages(actor,sig)).toEqual([{id:pkg.id,key:pkg.key,lesson_minutes:pkg.lesson_minutes,lessons_per_week:pkg.lessons_per_week,active:true}]);
  });
  it('family detail drops personal fields and uses verified current stage',async()=>{
    const f=vi.fn(async(url:string)=>urlPath(url).endsWith('/history')?response({family_id:family.id,current:{stage_key:'disqualified'}}):response({family:{...family,phone:note,notes:note},children:family.children.map(c=>({...c,notes:note})),contacts:[{phone:note}]}));
    vi.stubGlobal('fetch',f);expect(await client.bookingFamily(actor,family.id,sig)).toEqual({...family,stage_key:'disqualified'});
    expect(f.mock.calls).toHaveLength(2);
  });
  it('family list drops personal fields and preserves real server cursor',async()=>{
    const f=transport({families:[{...family,primary_phone:note}],next_cursor:'fictional-cursor'});
    expect(await client.bookingFamilies(actor,undefined,sig)).toEqual({families:[{id:family.id,parent_name:family.parent_name}],next_cursor:'fictional-cursor'});
    expect(f.mock.calls[0]![0]).not.toContain('phone=');
  });
});
describe('booking DOM, loader gates and submit',()=>{
  let host:HTMLDivElement,root:Root;
  beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(bookingNow);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.useRealTimers();});
  const render=async(node:ReactNode)=>{await act(async()=>root.render(node));};
  const button=(s:string)=>Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent===s||b.dataset.id===s);
  const click=async(s:string)=>{const b=button(s);expect(b).toBeDefined();await act(async()=>b!.click());};
  // سطر البحث بس اتغيّر: الحقل المشترك بيحط الليبل والحقل إخوات موصولين بـ`for`، فبنستخدم الهيلبر المشترك.
  function input(label:string){return fieldByLabel<HTMLInputElement|HTMLSelectElement>(host,label,'input,select')??undefined;}
  async function set(label:string,value:string){
    // رسالة أحمد ٨ ديسمبر ٢٠٢٦ ٢:٣٥ م: حقل التاريخ بقى PICKER — بنفتح التقويم ونختار اليوم بدل الكتابة.
    const trig=[...host.querySelectorAll<HTMLButtonElement>('button[data-date-field]')].find(b=>(b.getAttribute('aria-label')??'')===label||(b.closest('label')?.textContent??'').includes(label));
    if(trig&&/^\d{4}-\d{2}-\d{2}/.test(value)){await pickDay(host,trig,value.slice(0,10));return;}
    const el=input(label);expect(el).toBeDefined();if(el instanceof HTMLInputElement&&el.getAttribute('role')==='combobox'){await chooseSearchOption(host,el,value);return;}const proto=el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;
    await act(async()=>{Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(el,value);el!.dispatchEvent(new Event(el instanceof HTMLSelectElement?'change':'input',{bubbles:true}));});
    expect(el!.value).toBe(value);
  }
  const form=(u:Me=actor,original?:Subscription,onSaved=vi.fn())=><SubscriptionForm me={u} old={original} labels={subLabels} onCancel={vi.fn()} onSaved={onSaved}/>;
  function loaders(){
    return {families:vi.spyOn(client,'bookingFamilies').mockResolvedValue({families:[{id:family.id,parent_name:family.parent_name}],next_cursor:null}),family:vi.spyOn(client,'bookingFamily').mockResolvedValue(family),teachers:vi.spyOn(client,'bookingTeachers').mockResolvedValue([teacher,otherTeacher]),packages:vi.spyOn(client,'bookingPackages').mockResolvedValue([pkg,otherPackage]),capacity:vi.spyOn(client,'getBookingCapacity').mockResolvedValue(capacity)};
  }
  it.each(['sales','marketing','teacher'] as const)('no booking form loaders or controls for %s even if form mounted directly',async role=>{
    const spy=loaders();await render(form(me(role)));expect(host.querySelector('form')).toBeNull();expect(host.textContent).toContain('الصفحة مش متاحة لحسابك.');
    for(const s of Object.values(spy))expect(s).not.toHaveBeenCalled();
  });
  it.each(['sales','marketing','teacher'] as const)('no create/change controls in subscriptions screen for %s',async role=>{
    vi.stubGlobal('fetch',vi.fn(async(url:string)=>fakeBackend(url,{subscriptions:[old],subscription:old})));
    await render(<SubscriptionsShell me={me(role)}/>);expect(button('إضافة اشتراك')).toBeUndefined();
    if(role==='sales'){await click(old.id);expect(button('تغيير الاشتراك')).toBeUndefined();}
  });
  it('owner create controls visible, but booking loaders not called before opening',async()=>{
    const spy=loaders();vi.stubGlobal('fetch',vi.fn(async(url:string)=>fakeBackend(url,{subscriptions:[old]})));
    await render(<SubscriptionsShell me={actor}/>);expect(button('إضافة اشتراك')).toBeDefined();for(const s of Object.values(spy))expect(s).not.toHaveBeenCalled();
    await click('إضافة اشتراك');expect(spy.teachers).toHaveBeenCalledTimes(1);expect(spy.packages).toHaveBeenCalledTimes(1);
    // ٩ ديسمبر ٢٠٢٦: قايمة الأسر بقت بحث سيرفر — بتتحمّل لما الحقل يتفتح، مش مع فتح الفورم.
    expect(spy.families).not.toHaveBeenCalled();
    expect((await openSearchOptions(host,'الأسرة')).map(o=>o.value)).toEqual([family.id]);
    expect(spy.families).toHaveBeenCalledTimes(1);expect(spy.family).not.toHaveBeenCalled();expect(spy.capacity).not.toHaveBeenCalled();
  });
  it('B8-03: tabs stay enabled with an open create form; untouched navigates, changed asks first',async()=>{
    loaders();vi.stubGlobal('fetch',vi.fn(async(url:string)=>fakeBackend(url,{subscriptions:[old]})));
    await render(<SubscriptionsShell me={actor}/>);await click('إضافة اشتراك');
    expect(button('الباقات')?.disabled).toBe(false);
    await click('الباقات');expect(host.textContent).not.toContain('في تغييرات لسه ما اتحفظتش');expect(host.querySelector('form.subscription-booking-form')).toBeNull();
    await click('الاشتراكات');await click('إضافة اشتراك');await set('الأسرة',family.id);
    await click('الباقات');expect(host.textContent).toContain('في تغييرات لسه ما اتحفظتش. تحفظها قبل ما تنتقل؟');
    expect(button('حفظ وانتقال')).toBeDefined();expect(button('انتقال من غير حفظ')).toBeDefined();
    await click('فضل هنا');expect(host.textContent).not.toContain('في تغييرات لسه ما اتحفظتش');expect(host.querySelector('form.subscription-booking-form')).not.toBeNull();
    await click('الباقات');await click('انتقال من غير حفظ');expect(host.querySelector('form.subscription-booking-form')).toBeNull();expect(host.textContent).not.toContain('في تغييرات لسه ما اتحفظتش');
  });
  it.each(['paused','stopped'] as const)('no change control for %s direct action',async status=>{
    await render(<SubscriptionActions me={actor} subscription={{...old,status}} onChange={vi.fn()}/>);expect(button('تغيير الاشتراك')).toBeUndefined();
  });
  it('fixed change family picker does not load family directory',async()=>{
    const spy=vi.spyOn(client,'bookingFamilies');await render(<FamilyChildPicker me={actor} familyId={family.id} childId={draft.child_id} family={family} disabled={false} fixed onFamily={vi.fn()} onChild={vi.fn()}/>);
    expect(spy).not.toHaveBeenCalled();expect(host.textContent).toContain(family.children[0]!.name);
  });
  it('package picker excludes inactive option independently of client',async()=>{
    await render(<PackagePicker packages={[pkg,{...otherPackage,active:false}]} value="" labels={subLabels.packages} disabled={false} onChange={vi.fn()}/>);
    expect((await openSearchOptions(host,'الباقة')).map(o=>o.value)).toEqual([pkg.id]);
  });
  it('capacity display renders exact numbers and flags without recomputing',async()=>{
    await render(<CapacityWarning capacity={{...capacity,percent:101.7,warn_percent:83,near_limit:false,at_limit:false}}/>);
    expect(Array.from(host.querySelectorAll('dd')).map(x=>x.textContent)).toEqual(['600','600','101.7%','83%','لا','لا']);
  });
  it.each(['owner','admin','coordinator','sales'] as const)('capacity override role %s and keys',async role=>{
    // ٩ ديسمبر ٢٠٢٦ (خيار أ): الخانة ظاهرة لكل من يقدر يستثني، والمفاتيح المتاحة هي اللي بتتغير بالدور.
    await render(<CapacityOverride me={me(role)} binding={{id:'booking-override',required:true,message:undefined}} value="" disabled={false} onChange={vi.fn()}/>);
    expect(Array.from(host.querySelectorAll('option')).map(o=>o.value)).toEqual(role==='owner'||role==='admin'?['',...CAPACITY_OVERRIDE_KEYS]:[]);
  });
  // ٩ ديسمبر ٢٠٢٦ (قرار المالك، خيار أ): الشكل من عقد الحقول (#233) والقرار من الإجبار.
  // الخانة ظاهرة لكل من يقدر يستثني، والليبل بيقول «اختياري» بالنص لما مش إجبارية، والنجمة بتظهر لما تبقى إجبارية.
  it('الليبل بيقول «اختياري» بالنص لما الخانة مش إجبارية، وبيشيلها ويحط النجمة لما تبقى إجبارية',async()=>{
    await render(<CapacityOverride me={me('owner')} binding={{id:'booking-override',required:false,message:undefined}} value="" disabled={false} onChange={vi.fn()}/>);
    const optional=host.querySelector<HTMLLabelElement>('label')!;
    expect(optional.textContent).toContain('اختياري');
    expect(optional.querySelector('select')!.required).toBe(false);
    await render(<CapacityOverride me={me('owner')} binding={{id:'booking-override',required:true,message:undefined}} value="" disabled={false} onChange={vi.fn()}/>);
    const required=host.querySelector<HTMLLabelElement>('label')!;
    expect(required.textContent).toContain('سبب تجاوز سعة المدرس');
    expect(required.textContent).not.toContain('اختياري');
    expect(required.querySelector('select')!.required).toBe(true);
  });
  it('عند الحد: رسالة الرفض من العقد بتظهر تحت الخانة نفسها',async()=>{
    await render(<CapacityOverride me={me('owner')} binding={{id:'booking-override',required:true,message:'سبب تجاوز سعة المدرس مطلوب'}} value="" disabled={false} onChange={vi.fn()}/>);
    expect(host.textContent).toContain('سبب تجاوز سعة المدرس مطلوب');
    expect(host.querySelector<HTMLSelectElement>('select')!.required).toBe(true);
  });
  // ٩ ديسمبر ٢٠٢٦ (قرار المالك، خيار أ): عند الحد الخانة إجبارية في العقد، فالحساب اللي يقدر يستثني
  // مش بيوصل للسيرفر من غير سبب. اللي **مش** من حقه يستثني (المنسق) لسه بياخد 409 من السيرفر —
  // وده اللي التست ده بيقيسه: رسالة الرفض بخطوتها، والفورم بيفضل مفتوح.
  it('رفض سعة المدرس بيبان بسببه وخطوته، والفورم بيفضل مفتوح مش «البيانات اتغيّرت»',async()=>{
    loaders();
    vi.spyOn(client,'writeSubscription').mockRejectedValue(new HttpError(409,'conflict',undefined,client.BOOKING_CONFLICTS['teacher_at_capacity']));
    vi.spyOn(client,'bookingSnapshot').mockResolvedValue({rows:[],limitReached:false});
    await render(form(me('owner')));
    await set('الأسرة',family.id);await set('الطفل',draft.child_id);await set('المدرس',teacher.id);await set('الباقة',pkg.id);
    await set('تاريخ البداية',draft.start_date);await set('المنطقة الزمنية',draft.tz);await set('عملة الاشتراك','EGP');
    for(let i=0;i<slots.length;i++){
      await click('إضافة موعد');
      const row=host.querySelectorAll('.booking-slot')[i]!;
      const day=row.querySelector<HTMLSelectElement>('select')!,time=row.querySelector<HTMLInputElement>('input[type=time]')!;
      await act(async()=>{day.value=String(slots[i]!.weekday);day.dispatchEvent(new Event('change',{bubbles:true}));});
      await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(time,slots[i]!.start_local);time.dispatchEvent(new Event('input',{bubbles:true}));});
    }
    // الخانتين إجباريين عند الحد، فبنملأهم عشان الطلب يوصل للسيرفر ونقيس رفض السعة نفسه.
    await set('سبب تجاوز سعة المدرس','temporary_coverage');await set('اكتب سبب تجاوز حد الساعات','تغطية مؤقتة');
    await click('تأكيد إنشاء الاشتراك');
    expect(host.textContent).toContain('المدرس وصل لحد ساعاته الأسبوعية');
    expect(host.textContent).not.toContain('البيانات اتغيّرت');
    expect(button('تأكيد إنشاء الاشتراك')!.disabled).toBe(false);
  });
  // ٩ ديسمبر ٢٠٢٦ (قرار المالك، خيار أ): عند الحد السبب والملاحظة إجباريين في عقد الحقول،
  // فالطلب مبيتبعتش ناقص أصلًا. اللي بيتأكد هنا: مفيش طلب، والرسالة في ملخص العقد عند الخانة،
  // ومفيش خطأ عام فوق الفورم. رفض السيرفر (400 مربوط بالخانة) لسه متغطي في تستات السيرفر.
  it('السبب الناقص عند الحد بيمنع الإرسال ويظهر في ملخص العقد عند الخانة، مش كخطأ عام',async()=>{
    loaders();
    const write=vi.spyOn(client,'writeSubscription').mockResolvedValue({subscription:created,capacity});
    vi.spyOn(client,'bookingSnapshot').mockResolvedValue({rows:[],limitReached:false});
    await render(form(me('owner')));
    await set('الأسرة',family.id);await set('الطفل',draft.child_id);await set('المدرس',teacher.id);await set('الباقة',pkg.id);
    await set('تاريخ البداية',draft.start_date);await set('المنطقة الزمنية',draft.tz);await set('عملة الاشتراك','EGP');
    for(let i=0;i<slots.length;i++){
      await click('إضافة موعد');
      const row=host.querySelectorAll('.booking-slot')[i]!;
      const day=row.querySelector<HTMLSelectElement>('select')!,time=row.querySelector<HTMLInputElement>('input[type=time]')!;
      await act(async()=>{day.value=String(slots[i]!.weekday);day.dispatchEvent(new Event('change',{bubbles:true}));});
      await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(time,slots[i]!.start_local);time.dispatchEvent(new Event('input',{bubbles:true}));});
    }
    await click('تأكيد إنشاء الاشتراك');
    expect(write).not.toHaveBeenCalled();
    const summary=host.querySelector('[data-wahy-form-error-summary]');
    expect(summary?.textContent).toContain('سبب استثناء حد الساعات');
    expect(host.querySelector('select')).toBeTruthy();
  });
  it('create requires explicitly chosen currency even when all other fields valid and server at limit',async()=>{
    const spy=loaders(),save=vi.fn(),write=vi.spyOn(client,'writeSubscription').mockResolvedValue({subscription:created,capacity}),snapshot=vi.spyOn(client,'bookingSnapshot').mockResolvedValue({rows:[],limitReached:false});
    await render(form(me('coordinator'),undefined,save));expect(input('عملة الاشتراك')?.value).toBe('');expect(host.textContent).toContain('محتاجة تأكيد المالك');expect(spy.family).not.toHaveBeenCalled();expect(spy.capacity).not.toHaveBeenCalled();
    await set('الأسرة',family.id);expect(spy.family).toHaveBeenCalledTimes(1);await set('الطفل',draft.child_id);await set('المدرس',teacher.id);expect(spy.capacity).toHaveBeenCalledTimes(1);await set('الباقة',pkg.id);
    await set('تاريخ البداية',draft.start_date);await set('المنطقة الزمنية',draft.tz);
    expect(pkg.lessons_per_week).toBe(2);
    // React can split the day label into multiple text nodes; identify the actual slot controls instead.
    for(let i=0;i<slots.length;i++){
      expect(button('إضافة موعد')?.disabled).toBe(false);await click('إضافة موعد');
      const rows=host.querySelectorAll('.booking-slot');expect(rows).toHaveLength(i+1);
      const day=rows[i]!.querySelector<HTMLSelectElement>('select')!,time=rows[i]!.querySelector<HTMLInputElement>('input[type=time]')!;
      expect(day).not.toBeNull();expect(time).not.toBeNull();
      await act(async()=>{day.value=String(slots[i]!.weekday);day.dispatchEvent(new Event('change',{bubbles:true}));});
      await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(time,slots[i]!.start_local);time.dispatchEvent(new Event('input',{bubbles:true}));});
      expect(day.value).toBe(String(slots[i]!.weekday));expect(time.value).toBe(slots[i]!.start_local);
    }
    expect(host.querySelectorAll('.booking-slot')).toHaveLength(pkg.lessons_per_week);expect(input('عملة الاشتراك')?.value).toBe('');
    // 9 ديسمبر 2026 (قرار المالك، B8-01 اتلغى): الزرار شغّال، والضغطة بتطلّع ملخص بالخانة الناقصة، ومابتبعتش طلب.
    expect(button('تأكيد إنشاء الاشتراك')?.disabled).toBe(false);
    await act(async()=>{host.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));});expect(host.querySelector('[data-wahy-form-error-summary]')?.textContent).toContain('اختار عملة الاشتراك.');expect(write).not.toHaveBeenCalled();
    expect(host.contains(document.activeElement)).toBe(true);
    await set('عملة الاشتراك','EGP');
    expect(host.textContent).not.toMatch(/12345|123\.45/);expect(host.querySelector('input[name=amount]')).toBeNull();
    await click('تأكيد إنشاء الاشتراك');expect(write).toHaveBeenCalledTimes(1);// المنسق مالوش حق استثناء السعة (الخانة مش بتترندر ليه)، فالمتبعت هنا هو الدرفت زي ما هو؛ الرفض بييجي من السيرفر.
    expect(write.mock.calls[0]?.[1]).toEqual(draft);expect(save).toHaveBeenCalledWith(created,capacity);
  });
  it('change no-op disabled, no currency or date control, then sends changed teacher only after confirm',async()=>{
    const spy=loaders(),save=vi.fn(),write=vi.spyOn(client,'writeSubscription').mockResolvedValue({subscription:changed,capacity});
    vi.spyOn(client,'bookingSnapshot').mockResolvedValue({rows:[old],limitReached:false});
    await render(form(actor,old,save));expect(spy.families).not.toHaveBeenCalled();expect(spy.family).toHaveBeenCalledTimes(1);expect(input('عملة الاشتراك')).toBeUndefined();expect(input('تاريخ البداية')).toBeUndefined();
        expect(host.textContent).toContain('هيتعمل اشتراك جديد ويتقفل القديم');expect(button('تأكيد تغيير الاشتراك')?.disabled).toBe(true);
    await act(async()=>host.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));expect(write).not.toHaveBeenCalled();
    await set('المدرس',otherTeacher.id);
    // المدرس الجديد واصل الحد كمان، فسبب الاستثناء وملاحظته إجباريين قبل الإرسال (قرار المالك ٩ ديسمبر ٢٠٢٦).
    await set('سبب تجاوز سعة المدرس','temporary_coverage');await set('اكتب سبب تجاوز حد الساعات','تغطية مؤقتة');
    expect(button('تأكيد تغيير الاشتراك')?.disabled).toBe(false);await click('تأكيد تغيير الاشتراك');
    expect(write).toHaveBeenCalledTimes(1);expect(write.mock.calls[0]?.[1]).toMatchObject({teacher_id:otherTeacher.id,currency:'',start_date:''});expect(save).toHaveBeenCalledWith(changed,capacity);
  });
});
