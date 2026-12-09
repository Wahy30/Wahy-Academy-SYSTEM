import { act, type ReactNode } from 'react';
import { chooseSearchOption, searchOptions } from '../../../../web/__tests__/helpers/search-select';
import { formMessage } from '../../../../web/form';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as client from '../client';
import { lifecycleRequest, MANUAL_STOP_REASONS, validReturnDate } from '../validation';
import { PauseForm } from '../PauseForm';
import { StopForm } from '../StopForm';
import { ResumeForm } from '../ResumeForm';
import { LifecycleEditor, SubscriptionActions } from '../SubscriptionActions';
import { SubscriptionsShell } from './shell';
import { NOTE_MAX, STOP_REASON_KEYS, SYSTEM_STOP_REASONS, CAPACITY_OVERRIDE_KEYS } from '../../keys';
import { addDays } from '../../../../shared/time';
import type { Teacher } from '../../../teachers/ui/client';
import type { LifecycleAction, LifecycleKind, Subscription } from '../types';
import { me, response, sig, subLabels, transport, without, fakeBackend } from './fixtures';
import { otherTeacher, capacity } from './fixtures.booking';
import { now, today, returnDate, active, held, released, stoppedAck, pause, stop, resume, rereserve, pausedAck, replacement } from './fixtures.lifecycle';
import { dmy } from '../../../../web/ui/components';
const actor=me();
const req=(s:Subscription,a:LifecycleAction,t:Teacher|undefined=a.kind==='rereserve'?otherTeacher:undefined,override=false)=>lifecycleRequest(s,a,override,t,now);
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
describe('lifecycle client state, version and validation',()=>{
  const states:readonly [Subscription,LifecycleKind[]][]=[[active,['pause','stop']],[held,['resume','stop']],[released,['rereserve','stop']],[stoppedAck,[]]];
  const kinds:LifecycleKind[]=['pause','resume','rereserve','stop'];
  it.each(states)('state %j allows only specified actions',(s,allowed)=>{
    for(const k of kinds)expect(client.canLifecycle(actor,s,k)).toBe(allowed.includes(k));
  });
  it.each(['owner','admin','coordinator'] as const)('lifecycle authorized for %s',role=>expect(client.canLifecycle(me(role),active,'pause')).toBe(true));
  it.each(['sales','marketing','teacher'] as const)('forged grant cannot enable %s writes',async role=>{
    const u=me(role),f=transport({});await expect(client.writeLifecycle({...u,permissions:[...u.permissions,'subscriptions.read','subscriptions.write']},active,pause,sig,undefined,now)).rejects.toMatchObject({status:403});expect(f).not.toHaveBeenCalled();
  });
  it.each(['subscriptions.read','subscriptions.write'])('revoked %s denies lifecycle before network',async permission=>{
    const f=transport({});await expect(client.writeLifecycle(without(actor,permission),active,pause,sig,undefined,now)).rejects.toMatchObject({status:403});expect(f).not.toHaveBeenCalled();
  });
  it.each([[held,pause],[released,pause],[active,resume],[released,resume],[held,rereserve],[stoppedAck,stop]] as const)('invalid state/action rejects without request',async(s,a)=>{
    const f=transport({});expect(req(s,a)).toBeNull();await expect(client.writeLifecycle(actor,s,a,sig,otherTeacher,now)).rejects.toMatchObject({status:403});expect(f).not.toHaveBeenCalled();
  });
  it.each([{id:''},{updated_at:'not-an-instant'}])('invalid row identity/version %j rejects',patch=>expect(req({...active,...patch},pause)).toBeNull());
  it.each(['',today,'2026-11-30','9999-99-99',addDays(today,367)])('pause rejects invalid Cairo return date %s',async return_date=>{
    const a:LifecycleAction={kind:'pause',return_date,note:''},f=transport({});expect(req(active,a)).toBeNull();await expect(client.writeLifecycle(actor,active,a,sig,undefined,now)).rejects.toMatchObject({status:400});expect(f).not.toHaveBeenCalled();
  });
  it.each([addDays(today,1),addDays(today,366)])('pause accepts exact return boundary %s',return_date=>expect(req(active,{kind:'pause',return_date,note:''})?.body.return_date).toBe(return_date));
  it('return date uses Cairo day across UTC midnight',()=>{
    const utc=new Date('2026-12-01T22:30:00.000Z');expect(validReturnDate('2026-12-02',utc)).toBe(false);expect(validReturnDate('2026-12-03',utc)).toBe(true);
  });
  it.each(['pause','stop'] as const)('%s note exact limit and one over',async kind=>{
    const a:LifecycleAction=kind==='pause'?{kind,return_date:returnDate,note:'x'.repeat(NOTE_MAX)}:{kind,stop_reason_key:'other',note:'x'.repeat(NOTE_MAX)};
    expect(req(active,a)?.body.note).toBe('x'.repeat(NOTE_MAX));
    const longer={...a,note:'x'.repeat(NOTE_MAX+1)},f=transport({});expect(req(active,longer)).toBeNull();await expect(client.writeLifecycle(actor,active,longer,sig,undefined,now)).rejects.toMatchObject({status:400});expect(f).not.toHaveBeenCalled();
  });
  it.each(['pause','stop'] as const)('%s rejects non-string note',kind=>{
    const a=(kind==='pause'?{kind,return_date:returnDate,note:123}:{kind,stop_reason_key:'other',note:123}) as unknown as LifecycleAction;expect(req(active,a)).toBeNull();
  });
  it.each(['','changed','erased','fictional-unknown'])('stop rejects non-manual reason %s',async stop_reason_key=>{
    const a:LifecycleAction={kind:'stop',stop_reason_key,note:''},f=transport({});expect(req(active,a)).toBeNull();await expect(client.writeLifecycle(actor,active,a,sig,undefined,now)).rejects.toMatchObject({status:400});expect(f).not.toHaveBeenCalled();
  });
  it('all approved manual reasons are valid and system keys omitted',()=>{
    expect(MANUAL_STOP_REASONS).toEqual(STOP_REASON_KEYS.filter(k=>!SYSTEM_STOP_REASONS.includes(k)));
    for(const key of MANUAL_STOP_REASONS)expect(req(active,{kind:'stop',stop_reason_key:key,note:''})?.body.stop_reason_key).toBe(key);
  });
  it.each([null,today,'2026-11-30'])('held resume rejects missing/expired hold %s',async pause_hold_until=>{
    const s={...held,pause_hold_until},f=transport({});expect(req(s,resume)).toBeNull();await expect(client.writeLifecycle(actor,s,resume,sig,undefined,now)).rejects.toMatchObject({status:400});expect(f).not.toHaveBeenCalled();
  });
  it('held resume and released resume body allowlists exclude injected price/currency/package',()=>{
    const fake={...resume,teacher_id:otherTeacher.id,package_id:'other',currency:'EGP',amount:12};expect(req(held,fake)?.body).toEqual({expected_updated_at:held.updated_at});
    const a={...rereserve,package_id:'other',currency:'EGP',amount:12,price_list_id:'other'};expect(req(released,a)?.body).toEqual({expected_updated_at:released.updated_at,teacher_id:otherTeacher.id,tz:released.schedule_tz,schedules:released.schedules.map(s=>({weekday:s.weekday,start_local:s.start_local}))});
  });
  it('released resume permits same teacher and same schedule after release',()=>{
    const a={...rereserve,teacher_id:released.teacher_id},t={...otherTeacher,id:released.teacher_id};
    expect(req(released,a,t)?.body).toEqual({expected_updated_at:released.updated_at,teacher_id:released.teacher_id,tz:released.schedule_tz,schedules:released.schedules.map(x=>({weekday:x.weekday,start_local:x.start_local}))});
  });
  it('released resume requires a resolved teacher object',()=>expect(lifecycleRequest(released,rereserve,false,undefined,now)).toBeNull());
  it('released resume retains old package even if historically inactive',()=>{
    const s={...released,package:{id:'historical-package',key:'m30_w1',lesson_minutes:30,lessons_per_week:1},schedules:released.schedules.slice(0,1)};
    const a={...rereserve,schedules:rereserve.schedules.slice(0,1)};expect(req(s,a)?.intent).toMatchObject({kind:'rereserve',plan:{package:s.package}});
  });
  const invalidRelease:readonly [string,Partial<Extract<LifecycleAction,{kind:'rereserve'}>>][]=[
    ['teacher',{teacher_id:'fictional-other'}],['tz',{tz:'invalid'}],['count',{schedules:[]}],['weekday',{schedules:[{weekday:1.5,start_local:'12:00'},rereserve.schedules[1]!]}],['time',{schedules:[{weekday:1,start_local:'24:00'},rereserve.schedules[1]!]}],['duplicate',{schedules:[rereserve.schedules[0]!,rereserve.schedules[0]!]}],['override',{override_reason:'owner_approved'}]
  ];
  it.each(invalidRelease)('released validation rejects %s',(_n,patch)=>expect(req(released,{...rereserve,...patch})).toBeNull());
  it.each([{active:false},{user_id:null}])('released rejects invalid teacher %j',patch=>expect(req(released,rereserve,{...otherTeacher,...patch})).toBeNull());
  it('released requires old package',()=>expect(req({...released,package:null},rereserve)).toBeNull());
  it('released override accepts approved keys only for privileged actor',async()=>{
    for(const key of CAPACITY_OVERRIDE_KEYS)expect(req(released,{...rereserve,override_reason:key,override_note:'تغطية مؤقتة'},otherTeacher,true)?.body.capacity_override_reason_key).toBe(key);
    // ٩ ديسمبر ٢٠٢٦ (QA): المفتاح من غير ملاحظة مرفوض — الملاحظة هي السبب الحقيقي.
    expect(req(released,{...rereserve,override_reason:'owner_approved'},otherTeacher,true)).toBeNull();
    expect(req(released,{...rereserve,override_reason:'owner_approved',override_note:'تغطية مؤقتة'},otherTeacher,true)?.body.capacity_override_note).toBe('تغطية مؤقتة');
    expect(req(released,{...rereserve,override_reason:'invalid'},otherTeacher,true)).toBeNull();
    const f=transport({});await expect(client.writeLifecycle(me('coordinator'),released,{...rereserve,override_reason:'owner_approved'},sig,otherTeacher,now)).rejects.toMatchObject({status:400});expect(f).not.toHaveBeenCalled();
  });
  it('released teacher and capacity loaders denied on missing teacher read',async()=>{
    const f=transport({}),u=without(actor,'teachers.read');await expect(client.rereserveTeachers(u,released,sig)).rejects.toMatchObject({status:403});await expect(client.rereserveCapacity(u,released,otherTeacher.id,sig)).rejects.toMatchObject({status:403});
    await expect(client.writeLifecycle(u,released,rereserve,sig,otherTeacher,now)).rejects.toMatchObject({status:403});expect(f).not.toHaveBeenCalled();
  });
  it('released capacity returns exact server view',async()=>{
    const view={...capacity,percent:105.4,near_limit:false,at_limit:false},f=transport({teacher_id:otherTeacher.id,...view});expect(await client.rereserveCapacity(actor,released,otherTeacher.id,sig)).toEqual(view);expect(f.mock.calls[0]![0]).toBe('/api/subscriptions/capacity?teacher_id='+otherTeacher.id);
  });
  it('released capacity rejects wrong teacher response',async()=>{transport({teacher_id:active.teacher_id,...capacity});await expect(client.rereserveCapacity(actor,released,otherTeacher.id,sig)).rejects.toMatchObject({status:500});});
});
describe('lifecycle DOM forms and gates',()=>{
  let host:HTMLDivElement,root:Root;
  beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(now);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.useRealTimers();});
  const render=async(node:ReactNode)=>{await act(async()=>root.render(node));};
  const buttons=()=>Array.from(host.querySelectorAll<HTMLButtonElement>('button'));
  const button=(label:string)=>buttons().find(b=>(b.textContent===label||b.dataset.id===label));
  // رسالة الخانة: الحقول بترسمها بأسماء كلاسات مختلفة (`DateField`/`TextArea` بـ`-error`، و`LabelSelect` بـ`.field-error`).
  const fieldError=(id:string)=>host.querySelector<HTMLElement>('#'+id+'-error')?.textContent ?? host.querySelector<HTMLElement>('#'+id)?.closest('label, .wahy-form-field')?.querySelector<HTMLElement>('.field-error, .wahy-form-field-error')?.textContent;
  const click=async(label:string)=>{expect(button(label)).toBeDefined();await act(async()=>button(label)!.click());};
  // رسالة أحمد ٨ ديسمبر ٢٠٢٦ ٢:٣٥ م: حقل التاريخ بقى PICKER — بنفتح التقويم ونختار اليوم بدل ما نكتب قيمة.
  // البوبوفر بيترندر في body (portal) — بندوّر عليه في الـdocument مش جوه الشاشة.
  const pickDate=async(el:HTMLElement,iso:string)=>{await act(async()=>el.click());for(let i=0;i<36&&document.querySelector<HTMLElement>('[role="grid"]')!.dataset.calMonth!==iso.slice(0,7);i++){const grid=document.querySelector<HTMLElement>('[role="grid"]')!;const next=iso.slice(0,7)>grid.dataset.calMonth!;await act(async()=>document.querySelector<HTMLButtonElement>(next?'[aria-label="الشهر التالي"]':'[aria-label="الشهر السابق"]')!.click());}await act(async()=>document.querySelector<HTMLButtonElement>(`[data-day="${iso}"]`)!.click());};
  async function set(el:HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement,value:string){
    const proto=el instanceof HTMLSelectElement?HTMLSelectElement.prototype:el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
    await act(async()=>{Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(el,value);el.dispatchEvent(new Event(el instanceof HTMLSelectElement?'change':'input',{bubbles:true}));});
    expect(el.value).toBe(value);
  }
  const submit=()=>act(async()=>host.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  const table:readonly [Subscription,string[]][]=[[active,['تغيير الاشتراك','إيقاف مؤقت','إيقاف نهائي']],[held,['رجوع من الإيقاف المؤقت','إيقاف نهائي']],[released,['إعادة حجز المكان','إيقاف نهائي']],[stoppedAck,[]]];
  it.each(table)('state DOM exact buttons %j',async(s,expected)=>{
    await render(<SubscriptionActions me={actor} subscription={s} onChange={vi.fn()} onLifecycle={vi.fn()}/>);expect(buttons().map(b=>b.textContent)).toEqual(expected);
  });
  it.each(['sales','marketing','teacher'] as const)('no actions for %s, even direct mounts',async role=>{
    const t=vi.spyOn(client,'rereserveTeachers'),c=vi.spyOn(client,'rereserveCapacity'),w=vi.spyOn(client,'writeLifecycle');
    await render(<><SubscriptionActions me={me(role)} subscription={released} onChange={vi.fn()} onLifecycle={vi.fn()}/><LifecycleEditor me={me(role)} subscription={released} kind="rereserve" labels={subLabels} onCancel={vi.fn()} onSaved={vi.fn()}/></>);
    expect(button('إعادة حجز المكان')).toBeUndefined();expect(host.querySelector('form')).toBeNull();expect(t).not.toHaveBeenCalled();expect(c).not.toHaveBeenCalled();expect(w).not.toHaveBeenCalled();
  });
  it('held form never loads teachers or capacity',async()=>{
    const t=vi.spyOn(client,'rereserveTeachers'),c=vi.spyOn(client,'rereserveCapacity'),send=vi.fn();
    await render(<ResumeForm me={actor} subscription={held} labels={subLabels} locked={false} onSubmit={send} onCancel={vi.fn()}/>);
    expect(host.querySelectorAll('input,select,textarea')).toHaveLength(0);expect(t).not.toHaveBeenCalled();expect(c).not.toHaveBeenCalled();await click('تأكيد الرجوع');expect(send).toHaveBeenCalledWith({kind:'resume'});
  });
  it('expired held form disables submit and rejects forced submit',async()=>{
    const send=vi.fn();await render(<ResumeForm me={actor} subscription={{...held,pause_hold_until:today}} labels={subLabels} locked={false} onSubmit={send} onCancel={vi.fn()}/>);
    expect(button('تأكيد الرجوع')?.disabled).toBe(true);await submit();expect(send).not.toHaveBeenCalled();
  });
  it('released form missing teacher read never loads protected data',async()=>{
    const t=vi.spyOn(client,'rereserveTeachers'),c=vi.spyOn(client,'rereserveCapacity');await render(<ResumeForm me={without(actor,'teachers.read')} subscription={released} labels={subLabels} locked={false} onSubmit={vi.fn()} onCancel={vi.fn()}/>);
    expect(t).not.toHaveBeenCalled();expect(c).not.toHaveBeenCalled();expect(host.querySelector('form')).toBeNull();
  });
  it('released form reads teachers and capacity only and submits fixed package without money inputs',async()=>{
    const t=vi.spyOn(client,'rereserveTeachers').mockResolvedValue([otherTeacher]),c=vi.spyOn(client,'rereserveCapacity').mockResolvedValue(capacity),send=vi.fn();
    await render(<ResumeForm me={actor} subscription={released} labels={subLabels} locked={false} onSubmit={send} onCancel={vi.fn()}/>);
    expect(t).toHaveBeenCalledTimes(1);expect(c).not.toHaveBeenCalled();expect(button('تأكيد إعادة الحجز')?.disabled).toBe(true);
    await chooseSearchOption(host,host.querySelector<HTMLInputElement>('input[role="combobox"]')!,otherTeacher.id);
    expect(c).toHaveBeenCalledTimes(1);expect(host.textContent).not.toMatch(/67890|678\.90/);expect(host.textContent).not.toContain('USD');expect(host.textContent).not.toContain('عملة الاشتراك');
    expect(button('تأكيد إعادة الحجز')?.disabled).toBe(false);await click('تأكيد إعادة الحجز');expect(send).toHaveBeenCalledWith(rereserve,otherTeacher);
  });
  it.each(['pause','stop'] as const)('%s form enforces required field, exact note boundary, warning and forced submit guard',async kind=>{
    const send=vi.fn();await render(kind==='pause'?<PauseForm locked={false} onSubmit={send} onCancel={vi.fn()}/>:<StopForm labels={subLabels} locked={false} onSubmit={send} onCancel={vi.fn()}/>);
    const label=kind==='pause'?'تأكيد الإيقاف المؤقت':'تأكيد الإيقاف النهائي';
    // ٩ ديسمبر ٢٠٢٦ (قرار أحمد): الزرار شغّال في كل الشاشات، والضغط بيطلّع الناقص كله مرة واحدة.
    // الزرار المقفول من غير رسالة كان بيسيب الموظف قدام زرار ميت ومش عارف إيه الناقص.
    expect(button(label)?.disabled).toBe(false);
    await submit();expect(send).not.toHaveBeenCalled();
    expect(fieldError(kind==='pause'?'lifecycle-return-date':'lifecycle-stop-reason'))
      .toBe(kind==='pause'?formMessage('requiredDate',{label:'تاريخ الرجوع (القاهرة)',value:''}):formMessage('requiredSelect',{label:'سبب الإيقاف',value:''}));
    if(kind==='pause')await pickDate(host.querySelector<HTMLButtonElement>('button[data-date-field]')!,returnDate);
    else await set(host.querySelector<HTMLSelectElement>('select')!,'other');
    expect(fieldError(kind==='pause'?'lifecycle-return-date':'lifecycle-stop-reason')).toBeUndefined();
    const area=host.querySelector<HTMLTextAreaElement>('textarea')!;expect(area.maxLength).toBe(NOTE_MAX);expect(host.textContent).toContain('ممنوع كتابة أسماء أو أرقام تليفونات');
    await set(area,'x'.repeat(NOTE_MAX+1));expect(button(label)?.disabled).toBe(false);await submit();expect(send).not.toHaveBeenCalled();
    expect(fieldError(kind==='pause'?'lifecycle-pause-note':'lifecycle-stop-note')).toBe(formMessage('maxLength',{label:'ملاحظة (اختياري)',value:'',params:{max:NOTE_MAX}}));
    await set(area,'x'.repeat(NOTE_MAX));await click(label);expect(send).toHaveBeenCalledTimes(1);expect(send.mock.calls[0]?.[0]).toMatchObject({kind,note:'x'.repeat(NOTE_MAX)});expect(area.value).toBe('');
  });
  it('stop select contains exactly approved manual keys',async()=>{
    await render(<StopForm labels={subLabels} locked={false} onSubmit={vi.fn()} onCancel={vi.fn()}/>);expect(Array.from(host.querySelectorAll('option')).map(o=>o.value)).toEqual(['',...MANUAL_STOP_REASONS]);
  });
  it('screen routes active pause to form and returns same detail after verified success',async()=>{
    let current=active;const f=vi.fn(async(url:string,init?:RequestInit)=>{if(init?.method==='POST'){current=pausedAck;return response({subscription:pausedAck});}return fakeBackend(url,{subscriptions:[current],subscription:current});});
    vi.stubGlobal('fetch',f);await render(<SubscriptionsShell me={actor}/>);await click(active.id);await click('إيقاف مؤقت');
    expect(button('الباقات')?.disabled).toBe(true);await pickDate(host.querySelector<HTMLButtonElement>('button[data-date-field]')!,returnDate);await click('تأكيد الإيقاف المؤقت');
    expect(button('رجوع من الإيقاف المؤقت')).toBeDefined();expect(button('تغيير الاشتراك')).toBeUndefined();expect(button('إيقاف مؤقت')).toBeUndefined();expect(host.textContent).toContain('المكان محجوز');
  });
  it('screen routes released resume to new detail ID after successful ack',async()=>{
    const write=vi.spyOn(client,'writeLifecycle').mockResolvedValue({subscription:replacement,capacity});
    vi.spyOn(client,'rereserveTeachers').mockResolvedValue([otherTeacher]);vi.spyOn(client,'rereserveCapacity').mockResolvedValue(capacity);
    const detail=vi.spyOn(client,'getSubscription').mockImplementation(async(_me,id)=>id===released.id?released:replacement);
    vi.stubGlobal('fetch',vi.fn(async(url:string)=>fakeBackend(url,{subscriptions:[released],subscription:released})));
    await render(<SubscriptionsShell me={actor}/>);await click(released.id);await click('إعادة حجز المكان');
    await chooseSearchOption(host,host.querySelector<HTMLInputElement>('input[role="combobox"]')!,otherTeacher.id);await click('تأكيد إعادة الحجز');expect(write).toHaveBeenCalledTimes(1);expect(detail.mock.calls.some(c=>c[1]===replacement.id)).toBe(true);expect(button('تغيير الاشتراك')).toBeDefined();
  });
  it('editor locks navigation on malformed acknowledgement and offers only review',async()=>{
    transport({});const cancel=vi.fn(),saved=vi.fn();await render(<LifecycleEditor me={actor} subscription={active} kind="pause" labels={subLabels} onCancel={cancel} onSaved={saved}/>);
    await pickDate(host.querySelector<HTMLButtonElement>('button[data-date-field]')!,returnDate);await click('تأكيد الإيقاف المؤقت');
    // الرجوع مسموح في uncertain (يتبع busy)، والإرسال مقفول (يتبع submitDisabled).
    expect(button('رجوع')?.disabled).toBe(false);expect(button('تأكيد الإيقاف المؤقت')?.disabled).toBe(true);expect(button('مراجعة الاشتراك من النظام')).toBeDefined();expect(saved).not.toHaveBeenCalled();expect(cancel).not.toHaveBeenCalled();
  });
});
