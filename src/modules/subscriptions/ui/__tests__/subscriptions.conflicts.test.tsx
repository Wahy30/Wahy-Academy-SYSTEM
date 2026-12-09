import { act, type ReactNode } from 'react';
import { chooseSearchOption, searchOptions } from '../../../../web/__tests__/helpers/search-select';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as client from '../client';
import * as teacherClient from '../../../teachers/ui/client';
import { assertConflictLesson, conflictRequest, defaultConflicts, parseConflict, validConflictQuery } from '../validation';
import { ConflictDetail } from '../ConflictDetail';
import { ConflictList } from '../ConflictList';
import { ConflictResolutionForm } from '../ConflictResolutionForm';
import { LessonConflicts } from '../LessonConflicts';
import { SubscriptionsShell } from './shell';
import { NOTE_MAX } from '../../keys';
import type { ConflictAction, ConflictQuery, ConflictSubscription, LessonConflict, Lesson } from '../types';
import { me, sig, response, transport, without, fakeBackend, urlPath } from './fixtures';
import { otherTeacher } from './fixtures.booking';
import { now, open, context, at, makeupAt, makeup, regenerate, dismiss, made, dismissed, cancelled, makeupLesson, privateNote } from './fixtures.conflicts';
import { pickDateTime } from '../../../../web/__tests__/date-picker-helpers';
const actor=me(),q=defaultConflicts(),bad={status:500,code:'internal'};
const req=(c:LessonConflict,a:ConflictAction,s:ConflictSubscription|undefined=context)=>conflictRequest(c,a,s,[otherTeacher],now);
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
describe('conflict reads, privacy, filters and permissions',()=>{
  it.each(['owner','admin','coordinator','sales'] as const)('reads for %s',async role=>{
    const f=transport({conflicts:[{...open,note:privateNote,agreed_amount:67890,currency:'USD',phone:'fictional-phone'}]});
    expect(await client.listConflicts(me(role),q,sig)).toEqual({rows:[open],limitReached:false});expect(f.mock.calls[0]![0]).toBe('/api/lesson-conflicts?status=open');
  });
  it.each(['teacher','marketing'] as const)('no conflict read for %s even with forged grant',async role=>{
    const u=me(role),f=transport({conflicts:[open]});await expect(client.listConflicts({...u,permissions:[...u.permissions,'subscriptions.read']},q,sig)).rejects.toMatchObject({status:403});expect(f).not.toHaveBeenCalled();
  });
  it('missing subscriptions.read blocks owner',async()=>{
    const f=transport({conflicts:[open]});await expect(client.listConflicts(without(actor,'subscriptions.read'),q,sig)).rejects.toMatchObject({status:403});expect(f).not.toHaveBeenCalled();
  });
  it.each(['sales','teacher','marketing'] as const)('no resolution for %s with forged write grant',async role=>{
    const u=me(role),f=transport({});await expect(client.writeConflict({...u,permissions:[...u.permissions,'subscriptions.read','subscriptions.write']},open,dismiss,sig,undefined,[],now)).rejects.toMatchObject({status:403});expect(f).not.toHaveBeenCalled();
  });
  it.each(['owner','admin','coordinator'] as const)('resolution available to %s for open only',role=>expect(client.canResolveConflict(me(role),open)).toBe(true));
  it('revoked write blocks resolution',async()=>{
    const f=transport({});await expect(client.writeConflict(without(actor,'subscriptions.write'),open,dismiss,sig,undefined,[],now)).rejects.toMatchObject({status:403});expect(f).not.toHaveBeenCalled();
  });
  it.each([made,cancelled])('closed conflict cannot be resolved %j',async c=>{
    const f=transport({});expect(req(c,dismiss)).toBeNull();await expect(client.writeConflict(actor,c,dismiss,sig,undefined,[],now)).rejects.toMatchObject({status:403});expect(f).not.toHaveBeenCalled();
  });
  it.each([{status:'unknown'},{subscription_id:'   '}] as const)('rejects invalid filter %j',async patch=>{
    const query={...q,...patch} as ConflictQuery,f=transport({});expect(validConflictQuery(query)).toBe(false);await expect(client.listConflicts(actor,query,sig)).rejects.toMatchObject({status:400});expect(f).not.toHaveBeenCalled();
  });
  it('filters foreign subscription rows independently of status',async()=>{
    const f=transport({conflicts:[open,{...open,id:'foreign',subscription_id:'fictional-foreign'}]});
    expect((await client.listConflicts(actor,{...q,subscription_id:open.subscription_id},sig)).rows).toEqual([open]);
    expect(Object.fromEntries(new URL(f.mock.calls[0]![0],'https://fictional.test').searchParams)).toEqual({status:'open',subscription_id:open.subscription_id});
  });
  it('drops wrong status even when same subscription',async()=>{
    transport({conflicts:[open,{...made,id:'fictional-resolved'}]});expect((await client.listConflicts(actor,q,sig)).rows).toEqual([open]);
  });
  it('sorts by original start then id independent of returned order',async()=>{
    const a={...open,id:'a'},z={...open,id:'z'},later={...open,id:'b',starts_at:makeupAt};
    transport({conflicts:[later,z,a]});expect((await client.listConflicts(actor,q,sig)).rows.map(c=>c.id)).toEqual(['a','z','b']);
  });
  it('raw result cap remains visible even if all rows filtered out',async()=>{
    transport({conflicts:Array.from({length:200},(_,i)=>({...open,id:'fictional-'+i,subscription_id:'foreign'}))});
    expect(await client.listConflicts(actor,{...q,subscription_id:open.subscription_id},sig)).toEqual({rows:[],limitReached:true});
  });
  it('duplicate IDs rejected',async()=>{transport({conflicts:[open,open]});await expect(client.listConflicts(actor,q,sig)).rejects.toMatchObject(bad);});
  it('malformed list rejected',async()=>{transport({conflicts:{}});await expect(client.listConflicts(actor,q,sig)).rejects.toMatchObject(bad);});
  const fields:readonly [string,unknown][]=[['id',''],['subscription_id',''],['family_id',''],['schedule_id',''],['local_date','2026-12-32'],['teacher_id',''],['starts_at','2026-12-03T10:00:01.000Z'],['duration_min',31],['reason_key','unknown'],['status','unknown'],['opened_at','invalid'],['resolution_key','unknown'],['resolved_lesson_id',123],['resolved_at','invalid'],['updated_at','invalid'],['cairo',{...open.cairo,tz:'America/New_York'}]];
  it.each(fields)('rejects malformed conflict field %s',(_field,value)=>{
    expect(()=>parseConflict({...open,[_field]:value})).toThrow();
  });
  it('direct conflict parser strips note, money and extra properties',()=>{
    expect(parseConflict({...open,note:privateNote,amount:123,currency:'USD',price_list_id:'fictional'})).toStrictEqual(open);
  });
  it('minimal subscription context never keeps money or note',async()=>{
    transport({subscription:{...context,amount:123,currency:'USD',note:privateNote}});expect(await client.conflictSubscription(actor,open,sig)).toEqual(context);
  });
  it.each([{id:'foreign'},{family_id:'foreign'},{teacher_id:''},{status:'unknown'}] as const)('context rejects wrong field %j',async patch=>{
    transport({subscription:{...context,...patch}});await expect(client.conflictSubscription(actor,open,sig)).rejects.toMatchObject(bad);
  });
  it('context and teacher loaders denied even if ordinary teacher read allowed',async()=>{
    const lower=vi.spyOn(teacherClient,'listTeachers'),f=transport({subscription:context});await expect(client.conflictSubscription(me('sales'),open,sig)).rejects.toMatchObject({status:403});await expect(client.conflictTeachers(me('sales'),open,sig)).rejects.toMatchObject({status:403});expect(lower).not.toHaveBeenCalled();expect(f).not.toHaveBeenCalled();
  });
  it('no teacher loader after teachers.read revocation',async()=>{
    const lower=vi.spyOn(teacherClient,'listTeachers'),f=transport({teachers:[otherTeacher]});await expect(client.conflictTeachers(without(actor,'teachers.read'),open,sig)).rejects.toMatchObject({status:403});expect(lower).not.toHaveBeenCalled();expect(f).not.toHaveBeenCalled();
  });
  it('teacher loader filters inactive profiles and keeps unlinked ones for the screen to explain',async()=>{
    // ٩ ديسمبر ٢٠٢٦: نفس قرار قايمة المدرس — اللي من غير حساب يظهر معطّل بسببه، والموقوف بس بيتشال.
    const unlinked={...otherTeacher,id:'unlinked',user_id:null};
    vi.spyOn(teacherClient,'listTeachers').mockResolvedValue([otherTeacher,{...otherTeacher,id:'inactive',active:false},unlinked]);
    expect(await client.conflictTeachers(actor,open,sig)).toEqual([otherTeacher,unlinked]);
  });
});
describe('conflict action request gates',()=>{
  it.each([{id:''},{updated_at:'invalid'}])('invalid identity/version rejects %j',patch=>expect(req({...open,...patch},dismiss)).toBeNull());
  it('rejects unknown action',async()=>{
    const a={action:'invented'} as unknown as ConflictAction,f=transport({});expect(req(open,a)).toBeNull();await expect(client.writeConflict(actor,open,a,sig,context,[],now)).rejects.toMatchObject({status:400});expect(f).not.toHaveBeenCalled();
  });
  it.each(['',now.toISOString(),'2026-11-30T10:00:00.000Z','2026-12-04T13:00:01.000Z','2026-12-04T13:00:00+02:00'])('makeup requires future UTC minute %s',async starts_at=>{
    const a={...makeup,starts_at},f=transport({});expect(req(open,a)).toBeNull();await expect(client.writeConflict(actor,open,a,sig,context,[],now)).rejects.toMatchObject({status:400});expect(f).not.toHaveBeenCalled();
  });
  it('regenerate cannot use elapsed original slot',()=>expect(req({...open,starts_at:now.toISOString()},regenerate)).toBeNull());
  it.each([undefined,{...context,id:'foreign'},{...context,family_id:'foreign'},{...context,teacher_id:''},{...context,status:'paused' as const}])('makeup requires valid active subscription context %j',s=>expect(conflictRequest(open,makeup,s,[],now)).toBeNull());
  it.each(['','foreign'])('optional explicit teacher %j must be valid known profile',teacher_id=>expect(req(open,{...makeup,teacher_id})).toBeNull());
  it.each([{active:false},{user_id:null}])('explicit teacher %j not bookable',patch=>expect(conflictRequest(open,{...makeup,teacher_id:otherTeacher.id},context,[{...otherTeacher,...patch}],now)).toBeNull());
  it('explicit teacher prohibited if read grant revoked',async()=>{
    const f=transport({});await expect(client.writeConflict(without(actor,'teachers.read'),open,{...makeup,teacher_id:otherTeacher.id},sig,context,[otherTeacher],now)).rejects.toMatchObject({status:403});expect(f).not.toHaveBeenCalled();
  });
  it('dismiss note accepts exact NOTE_MAX and rejects one over',async()=>{
    expect(req(open,{...dismiss,note:'x'.repeat(NOTE_MAX)})?.body.note).toBe('x'.repeat(NOTE_MAX));
    const a={...dismiss,note:'x'.repeat(NOTE_MAX+1)},f=transport({});expect(req(open,a)).toBeNull();await expect(client.writeConflict(actor,open,a,sig,undefined,[],now)).rejects.toMatchObject({status:400});expect(f).not.toHaveBeenCalled();
  });
  it.each(['','  \t '])('dismiss blank note %j becomes null',note=>expect(req(open,{...dismiss,note})?.body.note).toBeNull());
  it('rejects nonstring note',()=>expect(req(open,{...dismiss,note:123} as unknown as ConflictAction)).toBeNull());
  it('makeup and regenerate cannot send injected fields or notes',()=>{
    const extra={amount:123,currency:'EGP',price_list_id:'fictional',note:privateNote};
    expect(req(open,{...makeup,...extra})?.body).toStrictEqual({expected_updated_at:open.updated_at,action:'makeup',starts_at:makeupAt});
    const injectedRegenerate={...regenerate,...extra,teacher_id:otherTeacher.id,starts_at:makeupAt};
    expect(req(open,injectedRegenerate)?.body).toStrictEqual({expected_updated_at:open.updated_at,action:'regenerate'});
  });
  it.each([{id:'wrong'},{subscription_id:'foreign'}])('lesson verifier independently rejects mismatch despite upstream list selection %j',patch=>{
    const intent=req(open,makeup)!.intent;if(intent.action==='dismiss')throw Error('invalid fixture');
    expect(()=>assertConflictLesson(made,{...makeupLesson,...patch},intent)).toThrow();
  });
});
describe('conflict DOM gates, display and input handling',()=>{
  let host:HTMLDivElement,root:Root;
  beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(now);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.useRealTimers();});
  const render=async(node:ReactNode)=>{await act(async()=>root.render(node));};
  const button=(label:string)=>Array.from(host.querySelectorAll('button')).find(b=>(b.textContent===label||b.dataset.id===label));
  const click=async(label:string)=>{expect(button(label)).toBeDefined();await act(async()=>button(label)!.click());};
  async function set(el:HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement,value:string){
    const proto=el instanceof HTMLSelectElement?HTMLSelectElement.prototype:el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
    await act(async()=>{Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(el,value);el.dispatchEvent(new Event(el instanceof HTMLSelectElement?'change':'input',{bubbles:true}));});expect(el.value).toBe(value);
  }
  const submit=()=>act(async()=>host.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  it.each(['teacher','marketing'] as const)('direct page does not load for %s',async role=>{
    const load=vi.spyOn(client,'listConflicts');await render(<LessonConflicts me={me(role)}/>);expect(host.querySelector('[role=alert]')).not.toBeNull();expect(load).not.toHaveBeenCalled();
  });
  it.each(['owner','admin','coordinator','sales'] as const)('list and detail never render historical note or money even for %s with injected fields',async role=>{
    const c={...open,note:privateNote,amount:67890,currency:'USD',price_list_id:'fictional-price'};
    await render(<><ConflictList data={{rows:[c],limitReached:false}} onOpen={vi.fn()}/><ConflictDetail me={me(role)} conflict={c} onBack={vi.fn()} onSaved={vi.fn()}/></>);
    expect(host.textContent).toContain(open.subscription_id);expect(host.textContent).toContain(open.teacher_id);expect(host.textContent).toContain('المدرس مشغول');expect(host.textContent).toContain('مفتوح');
    expect(host.textContent).not.toContain(privateNote);expect(host.textContent).not.toMatch(/67890|678\.90/);expect(host.textContent).not.toContain('USD');
    for(const label of ['حصة تعويض','إعادة توليد الحصة','تجاهل التضارب'])expect(!!button(label)).toBe(role!=='sales');
  });
  it.each([made,cancelled])('no resolution buttons for non-open row %j',async c=>{
    await render(<ConflictDetail me={actor} conflict={c} onBack={vi.fn()} onSaved={vi.fn()}/>);
    for(const label of ['حصة تعويض','إعادة توليد الحصة','تجاهل التضارب'])expect(button(label)).toBeUndefined();
  });
  it('resolved detail says a lesson was created and never prints internal ids',async()=>{
    await render(<ConflictDetail me={actor} conflict={made} onBack={vi.fn()} onSaved={vi.fn()}/>);
    expect(host.textContent).toContain('اتعملت حصة بديلة');expect(host.textContent).not.toContain(makeupLesson.id);expect(host.textContent).not.toContain(made.id);expect(host.textContent).not.toContain(made.subscription_id);expect(host.querySelector('[data-id="'+makeupLesson.id+'"]')).not.toBeNull();expect(host.textContent).toContain('تعويض');expect(host.textContent).toContain('اتحل');
  });
  it('list limit notice even when empty',async()=>{await render(<ConflictList data={{rows:[],limitReached:true}} onOpen={vi.fn()}/>);expect(host.textContent).toContain('النتائج ممكن تكون غير كاملة');});
  it('direct sales resolution form cannot load or submit',async()=>{
    const sub=vi.spyOn(client,'conflictSubscription'),teachers=vi.spyOn(client,'conflictTeachers'),send=vi.fn();
    await render(<ConflictResolutionForm me={me('sales')} conflict={open} kind="makeup" locked={false} onSubmit={send} onCancel={vi.fn()}/>);
    expect(host.querySelector('form')).toBeNull();expect(sub).not.toHaveBeenCalled();expect(teachers).not.toHaveBeenCalled();expect(send).not.toHaveBeenCalled();
  });
  it('dismiss optional note limit, privacy warning and forced submit independently guarded',async()=>{
    const sub=vi.spyOn(client,'conflictSubscription'),teachers=vi.spyOn(client,'conflictTeachers'),send=vi.fn();
    await render(<ConflictResolutionForm me={actor} conflict={open} kind="dismiss" locked={false} onSubmit={send} onCancel={vi.fn()}/>);
    expect(sub).not.toHaveBeenCalled();expect(teachers).not.toHaveBeenCalled();const area=host.querySelector('textarea')!;
    expect(area.maxLength).toBe(NOTE_MAX);expect(host.textContent).toContain('ممنوع كتابة أسماء أو أرقام تليفونات');
    await set(area,'x'.repeat(NOTE_MAX+1));expect(button('تأكيد الحل')?.disabled).toBe(true);await submit();expect(send).not.toHaveBeenCalled();
    await set(area,'x'.repeat(NOTE_MAX));expect(button('تأكيد الحل')?.disabled).toBe(false);await click('تأكيد الحل');expect(send.mock.calls[0]?.[0]).toEqual({action:'dismiss',note:'x'.repeat(NOTE_MAX)});expect(area.value).toBe('');
  });
  it('regenerate uses no editable fields, only loads context',async()=>{
    const sub=vi.spyOn(client,'conflictSubscription').mockResolvedValue(context),teachers=vi.spyOn(client,'conflictTeachers'),send=vi.fn();
    await render(<ConflictResolutionForm me={actor} conflict={open} kind="regenerate" locked={false} onSubmit={send} onCancel={vi.fn()}/>);
    expect(sub).toHaveBeenCalledTimes(1);expect(teachers).not.toHaveBeenCalled();expect(host.querySelectorAll('input,select,textarea')).toHaveLength(0);
    expect(button('تأكيد الحل')?.disabled).toBe(false);await click('تأكيد الحل');expect(send).toHaveBeenCalledWith(regenerate,context,[]);
  });
  it('regenerate past slot blocks forced submit',async()=>{
    vi.spyOn(client,'conflictSubscription').mockResolvedValue(context);const send=vi.fn();
    await render(<ConflictResolutionForm me={actor} conflict={{...open,starts_at:now.toISOString()}} kind="regenerate" locked={false} onSubmit={send} onCancel={vi.fn()}/>);
    expect(button('تأكيد الحل')?.disabled).toBe(true);await submit();expect(send).not.toHaveBeenCalled();
  });
  it('makeup requires future Cairo input, sends UTC instant and optional teacher',async()=>{
    vi.spyOn(client,'conflictSubscription').mockResolvedValue(context);vi.spyOn(client,'conflictTeachers').mockResolvedValue([otherTeacher]);const send=vi.fn();
    await render(<ConflictResolutionForm me={actor} conflict={open} kind="makeup" locked={false} onSubmit={send} onCancel={vi.fn()}/>);
    expect(button('تأكيد الحل')?.disabled).toBe(true);await submit();expect(send).not.toHaveBeenCalled();
    await pickDateTime(host,host.querySelector<HTMLButtonElement>('button[data-date-field]')!,'2026-12-04T15:00');
    expect(button('تأكيد الحل')?.disabled).toBe(false);await chooseSearchOption(host,host.querySelector<HTMLInputElement>('input[role="combobox"]')!,otherTeacher.id);await click('تأكيد الحل');
    expect(send).toHaveBeenCalledWith({...makeup,teacher_id:otherTeacher.id},context,[otherTeacher]);
  });
  it('makeup hides optional teacher and never loads directory without teacher permission',async()=>{
    vi.spyOn(client,'conflictSubscription').mockResolvedValue(context);const t=vi.spyOn(client,'conflictTeachers'),send=vi.fn();
    await render(<ConflictResolutionForm me={without(actor,'teachers.read')} conflict={open} kind="makeup" locked={false} onSubmit={send} onCancel={vi.fn()}/>);
    expect(t).not.toHaveBeenCalled();expect(host.querySelector('select')).toBeNull();await pickDateTime(host,host.querySelector<HTMLButtonElement>('button[data-date-field]')!,'2026-12-04T15:00');await click('تأكيد الحل');expect(send).toHaveBeenCalledWith(makeup,context,[]);
  });
  it('locked dismiss form cannot be submitted by forced event',async()=>{
    const send=vi.fn();await render(<ConflictResolutionForm me={actor} conflict={open} kind="dismiss" locked onSubmit={send} onCancel={vi.fn()}/>);
    expect(button('تأكيد الحل')?.disabled).toBe(true);await submit();expect(send).not.toHaveBeenCalled();
  });
  it('subscriptions tab loads conflicts only when opened, locks navigation while detail open, and renders verified result',async()=>{
    const load=vi.spyOn(client,'listConflicts').mockResolvedValue({rows:[open],limitReached:false}),write=vi.spyOn(client,'writeConflict').mockResolvedValue({conflict:dismissed,lesson:null});
    vi.stubGlobal('fetch',vi.fn(async(url:string)=>fakeBackend(url)));
    await render(<SubscriptionsShell me={actor}/>);expect(load).not.toHaveBeenCalled();await click('تضاربات الحصص');expect(load).toHaveBeenCalledTimes(1);
    await click(open.id);expect(button('الباقات')?.disabled).toBe(true);await click('تجاهل التضارب');await click('تأكيد الحل');
    expect(write).toHaveBeenCalledTimes(1);expect(host.textContent).toContain('اتحل');expect(button('تجاهل التضارب')).toBeUndefined();await click('رجوع للتضاربات');expect(button('الباقات')?.disabled).toBe(false);
  });

  // 8 ديسمبر 2026: محرر حل التعارض خطوة جوه الشاشة، فبيدخل الهيستوري؛ الرجوع بيقفله والتفاصيل بتفضل.
  it('resolution form closes on back and keeps the conflict detail',async()=>{
    vi.spyOn(client,'listConflicts').mockResolvedValue({rows:[open],limitReached:false});
    vi.stubGlobal('fetch',vi.fn(async(url:string)=>fakeBackend(url)));
    const realPush=globalThis.history.pushState.bind(globalThis.history),pushes:string[]=[];
    globalThis.history.pushState=((st:unknown,t:string,u?:string|URL|null)=>{pushes.push(String(u));return realPush(st as never,t,u);}) as typeof globalThis.history.pushState;
    try{
      await render(<SubscriptionsShell me={actor}/>);
      await click('تضاربات الحصص'); await click(open.id);
      const before=pushes.length;
      await click('تجاهل التضارب');
      expect(pushes.length).toBe(before+1);
      await act(async()=>{globalThis.dispatchEvent(new PopStateEvent('popstate',{state:null}));});
      expect(pushes.length).toBe(before+1);
      expect(button('تأكيد الحل')).toBeUndefined();
    } finally { globalThis.history.pushState=realPush; }
  });
});
