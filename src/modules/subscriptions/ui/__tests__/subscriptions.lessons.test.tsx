import { act, type ReactNode } from 'react';
import { chooseSearchOption, searchOptions } from '../../../../web/__tests__/helpers/search-select';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me } from '../../../../web/api';
import { cairoDateTimeInput } from '../../../../web/format';
import * as teacherClient from '../../../teachers/ui/client';
import * as client from '../client';
import { NOTE_MAX } from '../../keys';
import * as attendanceModule from '../AttendanceForm';
import { AttendanceForm } from '../AttendanceForm';
import { LessonChangeForm } from '../LessonChangeForm';
import { SubstituteForm } from '../SubstituteForm';
import { LessonActions } from '../LessonActions';
import { LessonDetail } from '../LessonDetail';
import { Lessons } from '../Lessons';
import { lessonActionBody, lessonIntent } from '../validation';
import type { Lesson, LessonAction, LessonLabels } from '../types';
import { fakeBackend, lesson, lessonAt, lessonLabels, me, note, own, response, sig, transport, urlPath, without } from './fixtures';
import { LessonsShell } from './shell';
import { pickDateTime } from '../../../../web/__tests__/date-picker-helpers';
const now=new Date('2026-12-01T12:00:00.000Z'),version=now.toISOString(),past=lessonAt('2026-11-30T12:00:00.000Z'),future=lessonAt('2026-12-02T12:00:00.000Z'),at='2026-12-03T12:00:00.000Z';
const other={...own,id:'fictional-other-teacher',user_id:'fictional-other-user',name:'مدرس بديل تجريبي'};
const attendance:LessonAction={kind:'attendance',status:'held',note:''},substitute:LessonAction={kind:'substitute',teacher_id:other.id},cancel:LessonAction={kind:'cancel',changed_by_party:'family',note:''},reschedule:LessonAction={kind:'reschedule',changed_by_party:'family',starts_at:at,note:''};
const labels:LessonLabels={...lessonLabels,lesson_statuses:[...lessonLabels.lesson_statuses,{key:'held',label:'تم الحضور',default_label:'تم الحضور',customized:false},{key:'student_absent',label:'الطالب غاب',default_label:'الطالب غاب',customized:false},{key:'teacher_absent',label:'المدرس غاب',default_label:'المدرس غاب',customized:false}]};
const started=lessonAt(lesson.starts_at),localNow=new Date(Date.parse(started.starts_at)+60*60_000);
const later=lessonAt(new Date(Date.parse(started.starts_at)+3*60*60_000).toISOString());
const expectedError=(status:number)=>({status});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
describe('lesson client guards before any write',()=>{
  const blocked=async(actor:Me,row:Lesson,profile:typeof own|null,a:LessonAction,status=403)=>{
    const f=transport({});await expect(client.writeLesson(actor,row,profile,a,sig,now)).rejects.toMatchObject(expectedError(status));expect(f).not.toHaveBeenCalled();
  };
  it.each(['owner','admin','coordinator'] as const)('all-scope attendance and management allowed for %s',role=>{
    expect(client.canLessonAction(me(role),past,null,'attendance',now)).toBe(true);
    expect(client.canLessonAction(me(role),future,null,'substitute',now)).toBe(true);
    expect(client.canLessonAction(me(role),past,null,'cancel',now)).toBe(true);
    expect(client.canLessonAction(me(role),past,null,'reschedule',now)).toBe(true);
  });
  it.each(['sales','marketing'] as const)('denies all lesson writes for %s',async role=>{
    await blocked(me(role),past,null,attendance);await blocked(me(role),future,null,substitute);await blocked(me(role),past,null,cancel);await blocked(me(role),past,null,reschedule);
  });
  it('attendance requires read even when attendance grant remains',()=>blocked(without(me(),'subscriptions.read'),past,null,attendance));
  it('attendance requires attendance grant even with write/read',()=>blocked(without(me(),'subscriptions.attendance'),past,null,attendance));
  it('management requires read even when write grant remains',()=>blocked(without(me(),'subscriptions.read'),future,null,substitute));
  it.each([substitute,cancel,reschedule])('management requires write for $kind',a=>blocked(without(me(),'subscriptions.write'),a.kind==='substitute'?future:past,null,a));
  it('injected sales write/attendance grants do not expand role scope',async()=>{
    const actor={...me('sales'),permissions:[...me('sales').permissions,'subscriptions.write','subscriptions.attendance']};
    await blocked(actor,past,null,attendance);await blocked(actor,past,null,cancel);
  });
  it('teacher attendance requires existing own profile',()=>blocked(me('teacher'),past,null,attendance));
  it('teacher attendance requires active profile',()=>blocked(me('teacher'),past,{...own,active:false},attendance));
  it('teacher attendance requires profile user_id matching current user',()=>blocked(me('teacher'),past,{...own,user_id:'fictional-other-user'},attendance));
  it('teacher attendance requires actual lesson teacher id matching profile',()=>blocked(me('teacher'),{...past,teacher_id:other.id},own,attendance));
  it.each([substitute,cancel,reschedule])('teacher cannot manage $kind on own lesson',a=>blocked(me('teacher'),a.kind==='substitute'?future:past,own,a));
  it('attendance permitted at exact start, forbidden before start',async()=>{
    expect(client.canLessonAction(me(),past,null,'attendance',new Date(past.starts_at))).toBe(true);await blocked(me(),future,null,attendance);
  });
  it('substitute forbidden at exact start',async()=>{
    const f=transport({});await expect(client.writeLesson(me(),past,null,substitute,sig,new Date(past.starts_at))).rejects.toMatchObject(expectedError(403));expect(f).not.toHaveBeenCalled();
  });
  it('substitute forbidden after start',()=>blocked(me(),past,null,substitute));
  it.each(['held','student_absent','teacher_absent','cancelled','rescheduled'] as const)('all actions reject non-scheduled %s',async status=>{
    await blocked(me(),{...past,status},null,attendance);await blocked(me(),{...future,status},null,substitute);await blocked(me(),{...past,status},null,cancel);await blocked(me(),{...past,status},null,reschedule);
  });
  it('body rejects forged unknown kind even with valid note, party and future timestamp',()=>{expect(lessonActionBody(past,{kind:'unknown',note:'',changed_by_party:'family',starts_at:at} as unknown as LessonAction,now)).toBeNull();});
  it('unknown action kind is not allowed',()=>blocked(me(),past,null,{kind:'unknown'} as unknown as LessonAction));
  it('write rejects empty lesson id',()=>blocked(me(),{...past,id:''},null,attendance,400));
  it('write rejects malformed expected version',()=>blocked(me(),{...past,updated_at:'invalid'},null,attendance,400));
  it('attendance status must be one of three fixed keys',()=>blocked(me(),past,null,{...attendance,status:'scheduled'} as unknown as LessonAction,400));
  it('substitute requires a nonempty different teacher id',()=>blocked(me(),future,null,{kind:'substitute',teacher_id:''},400));
  it('substitute rejects same teacher',()=>blocked(me(),future,null,{kind:'substitute',teacher_id:future.teacher_id},400));
  it.each([cancel,reschedule])('$kind rejects missing/unknown changed_by_party',a=>blocked(me(),past,null,{...a,changed_by_party:'unknown'} as unknown as LessonAction,400));
  it.each([now.toISOString(),'2026-11-30T12:00:00.000Z','2026-12-03T12:00:01.000Z','2026-12-03T14:00:00.000+02:00'])('reschedule rejects invalid or non-future start %s',starts_at=>blocked(me(),past,null,{...reschedule,starts_at} as LessonAction,400));
  it('reschedule rejects explicitly blank teacher id',()=>blocked(me(),past,null,{...reschedule,teacher_id:''} as LessonAction,400));
  it.each([attendance,cancel,reschedule])('$kind accepts exactly NOTE_MAX and rejects NOTE_MAX+1 before fetch',async a=>{
    const row=past,action={...a,note:'x'.repeat(NOTE_MAX)} as LessonAction;
    expect(lessonActionBody(row,action,now)?.note).toBe('x'.repeat(NOTE_MAX));
    await blocked(me(),row,null,{...a,note:'x'.repeat(NOTE_MAX+1)} as LessonAction,400);
  });
  it.each([attendance,cancel,reschedule])('$kind rejects non-text note',a=>blocked(me(),past,null,{...a,note:123} as unknown as LessonAction,400));
  it('note is trimmed and blank becomes null',()=>{
    expect(lessonActionBody(past,{...attendance,note:'  fictional  '} as LessonAction,now)?.note).toBe('fictional');
    expect(lessonActionBody(past,{...attendance,note:'  '} as LessonAction,now)?.note).toBeNull();
  });
  it.each([attendance,substitute,cancel,reschedule])('$kind payload and review intent discard injected money and private fields',a=>{
    const injected={...a,amount:1,price:2,currency:'USD',note:a.kind==='substitute'?note:'fictional'};
    const body=lessonActionBody(a.kind==='substitute'?future:past,injected,now)!;
    for(const k of ['amount','price','currency'])expect(body).not.toHaveProperty(k);
    const intent=lessonIntent(injected);for(const k of ['note','amount','price','currency'])expect(intent).not.toHaveProperty(k);
    if(a.kind==='substitute')expect(body).not.toHaveProperty('note');
  });
  it('restricted teacher loader rejects without management before lower loader',async()=>{
    const spy=vi.spyOn(teacherClient,'listTeachers'),f=transport({});
    await expect(client.listActionTeachers(me('sales'),sig)).rejects.toMatchObject(expectedError(403));expect(spy).not.toHaveBeenCalled();expect(f).not.toHaveBeenCalled();
  });
  it('teacher loader requires teachers.read independently of write grant',async()=>{
    const spy=vi.spyOn(teacherClient,'listTeachers'),f=transport({});
    await expect(client.listActionTeachers(without(me(),'teachers.read'),sig)).rejects.toMatchObject(expectedError(403));expect(spy).not.toHaveBeenCalled();expect(f).not.toHaveBeenCalled();
  });
  it('teacher loader drops inactive rows and keeps unlinked ones for the screen to explain',async()=>{
    // ٩ ديسمبر ٢٠٢٦: الموقوف بيتشال، واللي من غير حساب بيرجع عشان الشاشة تعرضه معطّل بسببه.
    const unlinked={...other,id:'fictional-unlinked',user_id:null};
    const spy=vi.spyOn(teacherClient,'listTeachers').mockResolvedValue([own,{...other,active:false},unlinked,other]);
    expect(await client.listActionTeachers(me(),sig)).toEqual([own,unlinked,other]);expect(spy).toHaveBeenCalledWith(me(),'true',sig);
  });
});
describe('lesson actions DOM and form gates',()=>{
  let host:HTMLDivElement,root:Root;
  beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(localNow);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals();});
  const render=async(node:ReactNode)=>{await act(async()=>root.render(node));};
  const click=async(label:string)=>{const b=Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b=>(b.textContent===label||b.dataset.id===label));expect(b).toBeDefined();await act(async()=>b!.click());};
  const set=async(selector:string,value:string)=>{
    const el=host.querySelector<HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement>(selector);expect(el).not.toBeNull();
    const proto=el instanceof HTMLSelectElement?HTMLSelectElement.prototype:el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
    await act(async()=>{Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(el,value);el!.dispatchEvent(new Event(el instanceof HTMLSelectElement?'change':'input',{bubbles:true}));});
    expect(el!.value).toBe(value);
  };
  const submit=async()=>{const form=host.querySelector('form.lesson-action-form');expect(form).not.toBeNull();await act(async()=>form!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));};
  const actions=(actor:Me,row:Lesson,profile:typeof own|null=null,busy=false)=><LessonActions me={actor} lesson={row} own={profile} labels={labels} busy={busy} onSubmit={vi.fn()}/>;
  const buttons=()=>Array.from(host.querySelectorAll('button')).map(b=>b.textContent);
  it.each(['sales','marketing'] as const)('no action buttons or loader calls for %s',async role=>{
    const spy=vi.spyOn(client,'listActionTeachers');await render(actions(me(role),started));expect(buttons()).toEqual([]);expect(host.textContent).not.toContain('إجراءات الحصة');expect(spy).not.toHaveBeenCalled();
  });
  it('teacher assigned as actual substitute sees attendance only',async()=>{
    await render(actions(me('teacher'),{...started,teacher_id:own.id},own));expect(buttons()).toEqual(['تسجيل الحضور']);
  });
  it.each([null,{...own,active:false},{...own,user_id:other.user_id},{...own,id:other.id}])('teacher has no actions for unverified profile %j',async profile=>{
    await render(actions(me('teacher'),started,profile));expect(buttons()).toEqual([]);
  });
  it('future owner buttons exclude attendance and include substitute',async()=>{await render(actions(me(),later));expect(buttons()).toEqual(['مدرس بديل','إلغاء الحصة','تأجيل الحصة']);});
  it('started owner buttons exclude substitute and include attendance',async()=>{await render(actions(me(),started));expect(buttons()).toEqual(['تسجيل الحضور','إلغاء الحصة','تأجيل الحصة']);});
  it.each(['held','cancelled','rescheduled'] as const)('no buttons for terminal status %s',async status=>{await render(actions(me(),{...started,status}));expect(buttons()).toEqual([]);});
  it('lesson detail never renders historical notes or money even if injected',async()=>{
    const row={...started,note,amount:12345,currency:'USD'};await render(<LessonDetail me={me()} lesson={row} own={null} labels={labels} locked={false} onSubmit={vi.fn()}/>);
    expect(host.querySelector('[data-id="'+row.id+'"],[title="'+row.id+'"]')).not.toBeNull();for(const s of [note,'12345','USD'])expect(host.textContent).not.toContain(s);
  });
  it('action form callback rejects a mismatched kind independently of client permission',async()=>{
    const onSubmit=vi.fn(),spy=vi.spyOn(attendanceModule,'AttendanceForm').mockImplementation(props=><button type="button" onClick={()=>props.onSubmit(cancel)}>fictional mismatched submit</button>);
    await render(<LessonActions me={me()} lesson={started} own={null} labels={labels} busy={false} onSubmit={onSubmit}/>);
    await click('تسجيل الحضور');expect(spy).toHaveBeenCalled();await click('fictional mismatched submit');expect(onSubmit).not.toHaveBeenCalled();
  });
  it('action callback rechecks current eligibility after form opens',async()=>{
    const onSubmit=vi.fn(),eligible=vi.spyOn(client,'canLessonAction');
    await render(<LessonActions me={me()} lesson={started} own={null} labels={labels} busy={false} onSubmit={onSubmit}/>);
    await click('تسجيل الحضور');await set('form select','held');eligible.mockReturnValue(false);await submit();expect(onSubmit).not.toHaveBeenCalled();
  });
  it('attendance open does not invoke teacher directory loader',async()=>{const spy=vi.spyOn(client,'listActionTeachers');await render(actions(me(),started));await click('تسجيل الحضور');expect(host.querySelector('textarea')).not.toBeNull();expect(spy).not.toHaveBeenCalled();});
  it('open reschedule form keeps its values through a locked round-trip',async()=>{
    vi.spyOn(client,'listActionTeachers').mockResolvedValue([own,other]);
    const onSubmit=vi.fn(async()=>false);
    await render(<LessonActions me={me()} lesson={started} own={null} labels={labels} busy={false} onSubmit={onSubmit}/>);
    await click('تأجيل الحصة');
    await act(async()=>{});
    await set('form.lesson-action-form select','family');
    await pickDateTime(host,host.querySelector<HTMLButtonElement>('form.lesson-action-form button[data-date-field]')!,'2026-12-21T17:00');
    await render(<LessonActions me={me()} lesson={started} own={null} labels={labels} busy={true} onSubmit={onSubmit}/>);
    await render(<LessonActions me={me()} lesson={started} own={null} labels={labels} busy={false} onSubmit={onSubmit}/>);
    expect(host.querySelector<HTMLButtonElement>('form.lesson-action-form button[data-date-field]')!.textContent).toContain('21/12/2026');expect(host.querySelector<HTMLInputElement>('form.lesson-action-form input[type=time]')!.value).toBe('17:00');
    expect(host.querySelector<HTMLSelectElement>('form.lesson-action-form select')!.value).toBe('family');
  });
  it('failure message clears when another action form opens after it',async()=>{
    const onSubmit=vi.fn(async()=>false);
    await render(<LessonActions me={me()} lesson={started} own={null} labels={labels} busy={false} onSubmit={onSubmit}/>);
    await click('إلغاء الحصة');
    await render(<LessonActions me={me()} lesson={started} own={null} labels={labels} busy={false} onSubmit={onSubmit} message="المدرس مشغول في الموعد ده"/>);
    expect(host.textContent).toContain('المدرس مشغول في الموعد ده');
    await click('رجوع');await click('تأجيل الحصة');expect(host.textContent).not.toContain('المدرس مشغول في الموعد ده');
  });
  it('cancel open does not invoke teacher directory loader',async()=>{const spy=vi.spyOn(client,'listActionTeachers');await render(actions(me(),started));await click('إلغاء الحصة');expect(host.querySelector('textarea')).not.toBeNull();expect(spy).not.toHaveBeenCalled();});
  it('substitute opens teacher loader exactly once and never before explicit open',async()=>{
    const spy=vi.spyOn(client,'listActionTeachers').mockResolvedValue([own,other]);await render(actions(me(),later));expect(spy).not.toHaveBeenCalled();await click('مدرس بديل');expect(spy).toHaveBeenCalledTimes(1);await act(async()=>{host.querySelector<HTMLInputElement>('input[role="combobox"]')!.focus();});expect(searchOptions(host).map(o=>o.textContent).join(' ')).toContain(other.name);
  });
  it('reschedule with revoked teachers.read does not invoke client loader',async()=>{
    const spy=vi.spyOn(client,'listActionTeachers');await render(actions(without(me(),'teachers.read'),started));await click('تأجيل الحصة');expect(spy).not.toHaveBeenCalled();expect(host.querySelector<HTMLInputElement>('input[role="combobox"]')?.placeholder).toContain('نفس المدرس الحالي');
  });
  it('locked action form stays mounted with its fields instead of unmounting',async()=>{
    await render(actions(me(),started));await click('تسجيل الحضور');expect(host.querySelector('form')).not.toBeNull();
    await set('form textarea','ملاحظة قبل الحفظ');
    await render(actions(me(),started,null,true));expect(host.querySelector('form')).not.toBeNull();expect(host.querySelector<HTMLTextAreaElement>('form textarea')!.value).toBe('ملاحظة قبل الحفظ');
  });
  it('locking an open reschedule form does not refire the teacher loader',async()=>{
    const spy=vi.spyOn(client,'listActionTeachers').mockResolvedValue([other]);
    await render(actions(me(),started));await click('تأجيل الحصة');await act(async()=>{});expect(spy).toHaveBeenCalledTimes(1);
    await render(actions(me(),started,null,true));expect(spy).toHaveBeenCalledTimes(1);
  });
  const form=(kind:'attendance'|'cancel'|'reschedule',onSubmit:(a:LessonAction)=>void)=>kind==='attendance'?<AttendanceForm lesson={started} labels={labels} busy={false} onSubmit={onSubmit} onCancel={()=>{}}/>:<LessonChangeForm kind={kind} lesson={started} labels={labels} teachers={[other]} busy={false} onSubmit={onSubmit} onCancel={()=>{}}/>;
  async function fill(kind:'attendance'|'cancel'|'reschedule',text:string){
    await set('form select',kind==='attendance'?'held':'family');
    if(kind==='reschedule')await pickDateTime(host,host.querySelector<HTMLButtonElement>('button[data-date-field]')!,cairoDateTimeInput(later.starts_at));
    await set('textarea',text);
  }
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  it.each([
    ['2026-04-23T17:00:00.000Z','2026-04-24T19:00','2026-04-24T16:00:00.000Z'],
    ['2026-10-29T16:00:00.000Z','2026-10-30T19:00','2026-10-30T17:00:00.000Z'],
  ])('reschedule form converts the destination Cairo wall time independently of %s',async(oldUtc,wall,newUtc)=>{
    vi.setSystemTime(new Date(Date.parse(oldUtc)-3600000));
    const save=vi.fn(),row=lessonAt(oldUtc);expect(cairoDateTimeInput(row.starts_at).slice(11)).toBe('19:00');
    await render(<LessonChangeForm kind="reschedule" lesson={row} labels={labels} teachers={[other]} busy={false} onSubmit={save} onCancel={()=>{}}/>);
    await set('form select','family');await pickDateTime(host,host.querySelector<HTMLButtonElement>('button[data-date-field]')!,wall);await submit();
    expect(save).toHaveBeenCalledTimes(1);expect(save.mock.calls[0]?.[0]).toMatchObject({kind:'reschedule',changed_by_party:'family',starts_at:newUtc});
  });
  it.each(['attendance','cancel','reschedule'] as const)('%s form accepts exact NOTE_MAX with privacy warning and no historical note',async kind=>{
    const save=vi.fn();await render(form(kind,save));expect(host.textContent).toContain('ممنوع كتابة أسماء أو أرقام تليفونات');expect(host.querySelector('textarea')?.maxLength).toBe(NOTE_MAX);
    await fill(kind,'x'.repeat(NOTE_MAX));await submit();expect(save).toHaveBeenCalledTimes(1);expect(save.mock.calls[0]?.[0]).toMatchObject({kind,note:'x'.repeat(NOTE_MAX)});
  });
  it.each(['attendance','cancel','reschedule'] as const)('%s form blocks NOTE_MAX+1 before callback',async kind=>{
    const save=vi.fn(),f=transport({});await render(form(kind,save));await fill(kind,'x'.repeat(NOTE_MAX+1));await submit();expect(host.querySelector('[role=alert]')).not.toBeNull();expect(save).not.toHaveBeenCalled();expect(f).not.toHaveBeenCalled();
  });
  it('attendance requires explicit outcome selection before callback',async()=>{const save=vi.fn();await render(form('attendance',save));await submit();expect(save).not.toHaveBeenCalled();expect(host.querySelector('[role=alert]')).not.toBeNull();});
  it('cancel requires explicit party selection before callback',async()=>{const save=vi.fn();await render(form('cancel',save));await submit();expect(save).not.toHaveBeenCalled();expect(host.querySelector('[role=alert]')).not.toBeNull();});
  it('reschedule requires a valid future Cairo date before callback',async()=>{const save=vi.fn();await render(form('reschedule',save));await set('form select','family');await pickDateTime(host,host.querySelector<HTMLButtonElement>('button[data-date-field]')!,cairoDateTimeInput(started.starts_at));await submit();expect(save).not.toHaveBeenCalled();expect(host.querySelector('[role=alert]')).not.toBeNull();});
  it('reschedule converts chosen Cairo date to UTC and shows client preview',async()=>{
    const save=vi.fn();await render(form('reschedule',save));await fill('reschedule','fictional');expect(host.textContent).toContain('القاهرة:');expect(host.textContent).toContain('العميل:');await submit();expect(save).toHaveBeenCalledWith({kind:'reschedule',changed_by_party:'family',starts_at:later.starts_at,note:'fictional'});
  });
  it('substitute choices exclude same and inactive, keep unlinked disabled with a reason, and require explicit selection',async()=>{
    const save=vi.fn();await render(<SubstituteForm lesson={later} teachers={[own,other,{...other,id:'fictional-inactive',active:false},{...other,id:'fictional-unlinked',user_id:null}]} busy={false} onSubmit={save} onCancel={()=>{}}/>);
    const box=host.querySelector<HTMLInputElement>('input[role="combobox"]')!;await act(async()=>{box.focus();});
    // ٩ ديسمبر ٢٠٢٦: من غير حساب بقى ظاهر معطّل بسبب، بدل ما يختفي.
    expect(searchOptions(host).map(o=>o.dataset.key)).toEqual([other.id,'fictional-unlinked']);
    const unlinkedOption=searchOptions(host).find(o=>o.dataset.key==='fictional-unlinked')!;
    expect(unlinkedOption.getAttribute('aria-disabled')).toBe('true');expect(unlinkedOption.textContent).toContain(teacherClient.TEACHER_NO_ACCOUNT_REASON);
    await submit();expect(save).not.toHaveBeenCalled();await chooseSearchOption(host,box,other.id);await submit();expect(save).toHaveBeenCalledWith({kind:'substitute',teacher_id:other.id});
  });
  it('substitute rejects injected nonempty teacher not in offered list before callback',async()=>{
    const save=vi.fn();await render(<SubstituteForm lesson={later} teachers={[other]} busy={false} onSubmit={save} onCancel={()=>{}}/>);
    const box=host.querySelector<HTMLInputElement>('input[role="combobox"]')!;await act(async()=>{box.focus();});expect(searchOptions(host).map(o=>o.dataset.key)).not.toContain('fictional-forged-teacher');
    await submit();expect(save).not.toHaveBeenCalled();expect(host.querySelector('[role=alert]')).not.toBeNull();
  });
  it('reschedule rejects injected nonempty replacement teacher not in offered list',async()=>{
    const save=vi.fn();await render(form('reschedule',save));await fill('reschedule','fictional');
    // ٩ ديسمبر ٢٠٢٦: حقل المدرس بقى بحث — مفيش `<option>` يتزرع فيه. بنكتب الاسم المزوّر زي الموظف
    // من غير ما نختار من القايمة، ونتأكد إن الإرسال مبعتش أي معرّف مش من القايمة.
    const box=host.querySelector<HTMLInputElement>('input[role="combobox"]')!;
    await act(async()=>{box.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(box,'fictional-forged-teacher');box.dispatchEvent(new Event('input',{bubbles:true}));});
    await submit();expect(save).toHaveBeenCalled();expect(save.mock.calls[0]![0]).not.toHaveProperty('teacher_id');
  });
  it('real Lessons teacher profile is loaded via /teachers/me and foreign user cannot reach write UI',async()=>{
    const f=vi.fn(async(url:string)=>urlPath(url)==='/api/teachers/me'?response({teacher:{...own,user_id:other.user_id},availability:[]}):fakeBackend(url));vi.stubGlobal('fetch',f);
    await render(<LessonsShell me={me('teacher')}/>);expect(host.querySelector('[role=alert]')).not.toBeNull();expect(f.mock.calls.filter(([u])=>urlPath(u)==='/api/teachers/me')).toHaveLength(1);expect(f.mock.calls.some(([u])=>urlPath(u)==='/api/lessons')).toBe(false);
  });
  it('real attendance confirms once with current row version, without history or money in form',async()=>{
    let row=started;const calls=vi.fn(async(url:string,init?:RequestInit)=>{if(init?.method==='POST'){row={...row,status:'held',updated_at:version};return response({lesson:{...row,note}});}return fakeBackend(url,{lessons:[{...row,note}]});});vi.stubGlobal('fetch',calls);
    await render(<LessonsShell me={me('teacher')}/>);await click(started.id);await click('تسجيل الحضور');await set('form select','held');await set('textarea','fictional');expect(calls.mock.calls.filter(c=>c[1]?.method==='POST')).toHaveLength(0);
    await submit();const writes=calls.mock.calls.filter(c=>c[1]?.method==='POST');expect(writes).toHaveLength(1);expect(JSON.parse(String(writes[0]![1]?.body))).toEqual({expected_updated_at:started.updated_at,status:'held',note:'fictional'});expect(host.textContent).not.toContain(note);expect(buttons()).not.toContain('تسجيل الحضور');
  });
  it('real substitute form sends only teacher and shown version after confirmation',async()=>{
    let row=later;const f=vi.fn(async(url:string,init?:RequestInit)=>{
      if(init?.method==='POST'){row={...row,teacher_id:other.id,updated_at:version};return response({lesson:row});}
      if(urlPath(url)==='/api/teachers')return response({teachers:[own,other]});
      return fakeBackend(url,{lessons:[row]});
    });vi.stubGlobal('fetch',f);await render(<LessonsShell me={me()}/>);await click(later.id);await click('مدرس بديل');await chooseSearchOption(host,host.querySelector<HTMLInputElement>('form input[role="combobox"]')!,other.id);
    expect(f.mock.calls.filter(c=>c[1]?.method==='POST')).toHaveLength(0);await submit();
    const writes=f.mock.calls.filter(c=>c[1]?.method==='POST');expect(writes).toHaveLength(1);expect(urlPath(writes[0]![0])).toBe('/api/lessons/'+later.id+'/substitute');expect(JSON.parse(String(writes[0]![1]?.body))).toEqual({expected_updated_at:later.updated_at,teacher_id:other.id});expect(host.querySelector('[data-id="'+other.id+'"],[title="'+other.id+'"]')).not.toBeNull();
  });
  it('real cancel form confirms party and version, then removes terminal actions',async()=>{
    let row=started;const f=vi.fn(async(url:string,init?:RequestInit)=>{if(init?.method==='POST'){row={...row,status:'cancelled',changed_by_party:'family',updated_at:version};return response({lesson:row});}return fakeBackend(url,{lessons:[row]});});vi.stubGlobal('fetch',f);
    await render(<LessonsShell me={me()}/>);await click(started.id);await click('إلغاء الحصة');await set('form select','family');await set('textarea','fictional');await submit();
    const writes=f.mock.calls.filter(c=>c[1]?.method==='POST');expect(writes).toHaveLength(1);expect(urlPath(writes[0]![0])).toBe('/api/lessons/'+started.id+'/cancel');expect(JSON.parse(String(writes[0]![1]?.body))).toEqual({expected_updated_at:started.updated_at,changed_by_party:'family',note:'fictional'});expect(buttons()).not.toContain('إلغاء الحصة');
  });
  it('after a reschedule and «رجوع للحصص» no lesson-link card stays on the list',async()=>{
    const withLink=(l:Lesson):Lesson=>({...l,join_url:'https://meet.example.test/x',join_url_source:'lesson'} as Lesson);
    const replacement=withLink({...later,id:'fictional-new-lesson',updated_at:version}),old=withLink(started);let rows:Lesson[]=[old];
    const f=vi.fn(async(url:string,init?:RequestInit)=>{
      if(init?.method==='POST'){rows=[{...old,status:'rescheduled',changed_by_party:'family',rescheduled_to_id:replacement.id,updated_at:version} as Lesson,replacement];return response({lesson:replacement});}
      if(urlPath(url)==='/api/teachers')return response({teachers:[own,other]});
      return fakeBackend(url,{lessons:rows});
    });vi.stubGlobal('fetch',f);await render(<LessonsShell me={me()}/>);await click(started.id);await click('تأجيل الحصة');await fill('reschedule','fictional');await submit();
    await click('رجوع للحصص');
    expect([...host.querySelectorAll('h3')].filter(h=>h.textContent==='رابط الحصة')).toHaveLength(0);
    expect(host.querySelector('form.screen-filters input[type=url]')).toBeNull();
  });
  it('reschedule to a past time shows the reason instead of silently doing nothing',async()=>{
    const save=vi.fn();await render(form('reschedule',save));
    await set('form select','family');await pickDateTime(host,host.querySelector<HTMLButtonElement>('button[data-date-field]')!,'2020-01-01T10:00');await submit();
    expect(save).not.toHaveBeenCalled();expect(host.querySelector('[role=alert]')?.textContent).toContain('الموعد الجديد لازم يكون بعد دلوقتي');
  });
  it('real reschedule form verifies old link before displaying replacement id',async()=>{
    const replacement={...later,id:'fictional-new-lesson',updated_at:version};let rows:Lesson[]=[started];const f=vi.fn(async(url:string,init?:RequestInit)=>{
      if(init?.method==='POST'){rows=[{...started,status:'rescheduled',changed_by_party:'family',rescheduled_to_id:replacement.id,updated_at:version},replacement];return response({lesson:replacement});}
      if(urlPath(url)==='/api/teachers')return response({teachers:[own,other]});
      return fakeBackend(url,{lessons:rows});
    });vi.stubGlobal('fetch',f);await render(<LessonsShell me={me()}/>);await click(started.id);await click('تأجيل الحصة');await fill('reschedule','fictional');await submit();
    const writes=f.mock.calls.filter(c=>c[1]?.method==='POST');expect(writes).toHaveLength(1);expect(urlPath(writes[0]![0])).toBe('/api/lessons/'+started.id+'/reschedule');expect(JSON.parse(String(writes[0]![1]?.body))).toEqual({expected_updated_at:started.updated_at,changed_by_party:'family',starts_at:later.starts_at,note:'fictional'});
    expect(f.mock.calls.some(c=>c[1]?.method==='GET'&&new URL(c[0],'https://fictional.test').searchParams.get('subscription_id')===started.subscription_id)).toBe(true);expect(host.querySelector('[data-id="'+replacement.id+'"],[title="'+replacement.id+'"]')).not.toBeNull();expect(buttons()).not.toContain('تأجيل الحصة');
  });

  it('مدرس الموعد الجديد بقى بحث: نكتب جزء من الاسم فيظهر ونختاره فيتحفظ',async()=>{
    // ٩ ديسمبر ٢٠٢٦: الحقل بقى `SearchSelect` — التست بيثبت البحث والاختيار والحفظ، مش شكل الحقل بس.
    const save=vi.fn(),second={...other,id:'fictional-second-teacher',user_id:'fictional-second-user',name:'مدرسة تانية تجريبية'};
    await render(<LessonChangeForm kind="reschedule" lesson={started} labels={labels} teachers={[other,second]} busy={false} onSubmit={save} onCancel={()=>{}}/>);
    await set('form select','family');
    await pickDateTime(host,host.querySelector<HTMLButtonElement>('button[data-date-field]')!,cairoDateTimeInput(later.starts_at));
    await set('textarea','ملاحظة تجريبية');
    const label=Array.from(host.querySelectorAll('label')).find(l=>(l.textContent??'').trim().startsWith('مدرس الموعد الجديد'));
    const box=(label?.control??label?.querySelector<HTMLInputElement>('input')) as HTMLInputElement;
    expect(box.getAttribute('role')).toBe('combobox');
    const menu=()=>document.getElementById(box.getAttribute('aria-controls')!);
    const shown=()=>[...(menu()?.querySelectorAll<HTMLElement>('[role="option"]')??[])].map(o=>o.textContent??'');
    if(box.getAttribute('aria-expanded')!=='true')await act(async()=>{box.focus();});
    expect(shown()).toContain(other.name);
    await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(box,'تانية');box.dispatchEvent(new Event('input',{bubbles:true}));});
    expect(shown()).toEqual([second.name]);
    const option=[...(menu()?.querySelectorAll<HTMLElement>('[role="option"]')??[])].find(o=>o.dataset.key===second.id)!;
    await act(async()=>{option.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));});
    await submit();
    expect(save).toHaveBeenCalled();
    expect((save.mock.calls[0]![0] as LessonAction & {teacher_id?:string}).teacher_id).toBe(second.id);
  });

});
