// D4 (٩ ديسمبر ٢٠٢٦) — «القفل ب يوعد بزرار مش مرسوم».
// الحادثة على الستيدج: كل ضغطة «تأكيد إنشاء الاشتراك» كانت بتعرض «الاشتراك مقفول بعد محاولة إرسال
// سابقة. اضغط «مراجعة اشتراكات الطفل من النظام» تحت الفورم» والزرار مش موجود، لأن النص كان مربوط
// بـ`submitDisabled` (true في pending/reviewing/complete) والزرار مربوط بـ`showReview`
// (true في stale/uncertain بس). الاختبارات دي بتقفل الخاصية: النص بيذكر المراجعة لو الزرار مرسوم،
// ومفيش نص بيوعد بحاجة مش على الشاشة.
import { act, type ReactNode } from 'react';
import { chooseSearchOption } from '../../../../web/__tests__/helpers/search-select';
import { pickDay } from '../../../../web/__tests__/date-picker-helpers';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpError } from '../../../../web/api';
import { phaseRules } from '../../../../shared/phase-rules';
import * as client from '../client';
import { SubscriptionForm, formLock } from '../SubscriptionForm';
import type { BookingCapacity, Subscription } from '../types';
import { me, subLabels } from './fixtures';
import { fieldByLabel } from '../../../../web/__tests__/helpers/field';
import { bookingNow, bookingFamilyFixture as family, bookingTeacher as teacher, bookingPackage as pkg, bookingDraftFixture as draft, capacity, slots, createdSubscription } from './fixtures.booking';
const REVIEW='مراجعة اشتراكات الطفل من النظام';
const actor=me('owner');
const PHASES=['idle','pending','reviewing','rejected','stale','uncertain','complete','fictional-phase'];
describe('D4: القفل ونصه والزر من نفس الحالة',()=>{
  it.each(PHASES)('طور %s: النص ما يوعدش بزرار مش مرسوم',phase=>{
    const lock=formLock(phase),rules=phaseRules(phase);
    // الزر بيترسم بنفس `lock.review` بالحرف، فالاتنين لازم يطابقوا قواعد الطور.
    expect(lock.review).toBe(rules.showReview);
    // كل قفل بيقول سببه؛ وكل طور مفتوح من غير نص قفل.
    expect(lock.message!==null).toBe(rules.submitDisabled);
    // الخاصية اللي العيب كان بيخرقها: ذكر المراجعة ⇔ المراجعة متاحة.
    expect(!!lock.message&&lock.message.includes(REVIEW)).toBe(lock.review);
  });
  it.each(['pending','reviewing','complete'] as const)('طور %s مقفول وبيقول خطوة ممكنة، مش مراجعة',phase=>{
    const lock=formLock(phase);
    expect(lock.review).toBe(false);
    expect(lock.message).not.toBeNull();
    expect(lock.message).not.toContain(REVIEW);
  });
  it('الطور المجهول بيتصرف زي uncertain: قفل + مراجعة',()=>{
    expect(formLock('fictional-phase')).toEqual({message:formLock('uncertain').message,review:true});
  });
  it('نفس الطور → نفس القفل (مفيش حالة بتعتمد على توقيت الرد)',()=>{
    for(const phase of PHASES)expect(formLock(phase)).toEqual(formLock(phase));
  });
});
describe('D4 في الفورم: نص القفل والزر بيظهروا ويختفوا مع بعض',()=>{
  let host:HTMLDivElement,root:Root;
  beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(bookingNow);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals();});
  const render=async(node:ReactNode)=>{await act(async()=>root.render(node));};
  const button=(s:string)=>Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent===s);
  const click=async(s:string)=>{const b=button(s);expect(b).toBeDefined();await act(async()=>b!.click());};
  function input(label:string){return fieldByLabel<HTMLInputElement|HTMLSelectElement>(host,label,'input,select')??undefined;}
  async function set(label:string,value:string){
    const trig=[...host.querySelectorAll<HTMLButtonElement>('button[data-date-field]')].find(b=>(b.getAttribute('aria-label')??'')===label||(b.closest('label')?.textContent??'').includes(label));
    if(trig&&/^\d{4}-\d{2}-\d{2}/.test(value)){await pickDay(host,trig,value.slice(0,10));return;}
    const el=input(label);expect(el).toBeDefined();if(el instanceof HTMLInputElement&&el.getAttribute('role')==='combobox'){await chooseSearchOption(host,el,value);return;}const proto=el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;
    await act(async()=>{Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(el,value);el!.dispatchEvent(new Event(el instanceof HTMLSelectElement?'change':'input',{bubbles:true}));});
    expect(el!.value).toBe(value);
  }
  function loaders(){
    vi.spyOn(client,'bookingFamilies').mockResolvedValue({families:[{id:family.id,parent_name:family.parent_name}],next_cursor:null});
    vi.spyOn(client,'bookingFamily').mockResolvedValue(family);
    vi.spyOn(client,'bookingTeachers').mockResolvedValue([teacher]);
    vi.spyOn(client,'bookingPackages').mockResolvedValue([pkg]);
    vi.spyOn(client,'getBookingCapacity').mockResolvedValue(capacity);
  }
  async function fillForm(){
    await set('الأسرة',family.id);await set('الطفل',draft.child_id);await set('المدرس',teacher.id);await set('الباقة',pkg.id);
    await set('تاريخ البداية',draft.start_date);await set('المنطقة الزمنية',draft.tz);await set('عملة الاشتراك','EGP');
    for(let i=0;i<slots.length;i++){
      await click('إضافة موعد');
      const row=host.querySelectorAll('.booking-slot')[i]!;
      const day=row.querySelector<HTMLSelectElement>('select')!,time=row.querySelector<HTMLInputElement>('input[type=time]')!;
      await act(async()=>{day.value=String(slots[i]!.weekday);day.dispatchEvent(new Event('change',{bubbles:true}));});
      await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(time,slots[i]!.start_local);time.dispatchEvent(new Event('input',{bubbles:true}));});
    }
    // ٩ ديسمبر ٢٠٢٦ (قرار المالك، خيار أ): المدرس واصل الحد، فسبب الاستثناء والملاحظة إجباريين قبل الإرسال.
    await set('سبب تجاوز سعة المدرس','temporary_coverage');await set('اكتب سبب تجاوز حد الساعات','تغطية مؤقتة');
  }
  it('أثناء الإرسال: الفورم بيقول إنه بيرسل — ومفيش زرار مراجعة في النص ولا على الشاشة',async()=>{
    loaders();
    let reject!: (e:unknown)=>void;
    const slow=new Promise<{subscription:Subscription;capacity:BookingCapacity}>((_ok,fail)=>{reject=fail;});
    vi.spyOn(client,'writeSubscription').mockReturnValue(slow);
    vi.spyOn(client,'bookingSnapshot').mockResolvedValue({rows:[],limitReached:false});
    await render(<SubscriptionForm me={actor} labels={subLabels} onCancel={vi.fn()} onSaved={vi.fn()}/>);
    await fillForm();
    await click('تأكيد إنشاء الاشتراك');
    expect(host.textContent).toContain('بنرسل الاشتراك');
    expect(host.textContent).not.toContain(REVIEW);
    expect(host.textContent).not.toContain('مقفول بعد محاولة إرسال سابقة');
    expect(button(REVIEW)).toBeUndefined();
    // بعد ما السيرفر يرد بـ500: إحنا مش عارفين حصل إيه → القفل والنص والزرار يظهروا مع بعض.
    await act(async()=>{reject(new HttpError(500,'internal'));await slow.catch(()=>{});});
    expect(host.textContent).toContain(REVIEW);
    expect(button(REVIEW)).toBeDefined();
  });
  it('رفض معروف (409 بسبب آمن): الفورم مفتوح، مفيش نص قفل ولا زرار مراجعة',async()=>{
    loaders();
    vi.spyOn(client,'writeSubscription').mockRejectedValue(new HttpError(409,'conflict',undefined,client.BOOKING_CONFLICTS['teacher_at_capacity']));
    vi.spyOn(client,'bookingSnapshot').mockResolvedValue({rows:[],limitReached:false});
    await render(<SubscriptionForm me={actor} labels={subLabels} onCancel={vi.fn()} onSaved={vi.fn()}/>);
    await fillForm();
    await click('تأكيد إنشاء الاشتراك');
    expect(host.textContent).toContain('المدرس وصل لحد ساعاته الأسبوعية');
    expect(host.textContent).not.toContain(REVIEW);
    expect(button(REVIEW)).toBeUndefined();
    expect(button('تأكيد إنشاء الاشتراك')!.disabled).toBe(false);
  });
  it('مسار الحفظ الشغّال ما اتكسرش: نجاح عادي بيسلّم الاشتراك للأب',async()=>{
    loaders();
    const created=createdSubscription;
    const save=vi.fn();
    vi.spyOn(client,'writeSubscription').mockResolvedValue({subscription:created,capacity});
    vi.spyOn(client,'bookingSnapshot').mockResolvedValue({rows:[],limitReached:false});
    await render(<SubscriptionForm me={actor} labels={subLabels} onCancel={vi.fn()} onSaved={save}/>);
    await fillForm();
    await click('تأكيد إنشاء الاشتراك');
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![0]).toEqual(created);
    expect(host.textContent).not.toContain(REVIEW);
  });
});
