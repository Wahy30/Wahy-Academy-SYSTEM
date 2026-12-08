import { registeredText } from '../../../../shared/error-text';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as apiModule from '../../../../web/api';
import * as client from '../client';
import * as validation from '../validation';
import { LessonActions } from '../LessonActions';
import { useSubscriptionMutation } from '../useSubscriptionMutation';
import type { Lesson, LessonAction, LessonWriteResult } from '../types';
import { deferred, lessonAt, lessonLabels, me, own, response, sig, transport, without } from './fixtures';

const actor=me(),now=new Date('2026-12-01T12:00:00.000Z'),version=now.toISOString();
const row=lessonAt('2026-11-30T12:00:00.000Z'),future=lessonAt('2026-12-02T12:00:00.000Z');
const at='2027-01-10T22:30:00.000Z',teacher='fictional-other-teacher';
const attendance:LessonAction={kind:'attendance',status:'held',note:''};
const absence:LessonAction={kind:'attendance',status:'student_absent',note:''};
const move:Extract<LessonAction,{kind:'reschedule'}>={kind:'reschedule',changed_by_party:'family',starts_at:at,note:''};
const held:Lesson={...row,status:'held',updated_at:version};
const replacement:Lesson={...lessonAt(at),id:'fictional-new-lesson',updated_at:version};
const old:Lesson={...row,status:'rescheduled',changed_by_party:'family',rescheduled_to_id:replacement.id,updated_at:version};
const conflictText='البيانات اتغيّرت. لازم تراجع الحصة قبل المحاولة مرة تانية.';
const uncertainText=registeredText('result_uncertain')!;
const malformed={status:500,code:'internal'};
const conflict=()=>response({error:{code:'conflict'}},409);
function shift(l:Lesson,at:string):Lesson{const t=lessonAt(at);return {...l,starts_at:t.starts_at,ends_at:t.ends_at,cairo:t.cairo,client:t.client};}
function readDate(url:string){return new URL(url,'https://fictional.test').searchParams.get('from');}
function backend(post:()=>Response|Promise<Response>,read:(url:string)=>Response|Promise<Response>){
  const f=vi.fn(async(url:string,init?:RequestInit)=>init?.method==='POST'?post():read(url));vi.stubGlobal('fetch',f);return f;
}
const posts=(f:ReturnType<typeof backend>)=>f.mock.calls.filter(c=>c[1]?.method==='POST');
const reads=(f:ReturnType<typeof backend>)=>f.mock.calls.filter(c=>c[1]?.method==='GET');
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});

describe('Commit 2 survivors: client boundary and validation',()=>{
  it('S01 matching active teacher without attendance scope cannot attend',async()=>{
    const user=without(me('teacher'),'subscriptions.attendance'),f=transport({lesson:held});
    expect(client.canAttendLesson(user,row,own)).toBe(false);
    await expect(client.writeLesson(user,row,own,attendance,sig,now)).rejects.toMatchObject({status:403});
    expect(f).not.toHaveBeenCalled();
  });
  it.each([['array',[]],['string','fictional invalid envelope']] as const)('S02 rejects non-object %s before calling nested parser',async(_kind,data)=>{
    const parser=vi.spyOn(validation,'parseLesson'),f=transport(data);
    await expect(client.writeLesson(actor,row,null,attendance,sig,now)).rejects.toMatchObject(malformed);
    expect(f).toHaveBeenCalledTimes(1);expect(parser).not.toHaveBeenCalled();
  });
  it('S02 null at API boundary rejects as malformed rather than TypeError',async()=>{
    // The actual HTTP API rejects null itself. Mock that boundary to isolate ackLesson.
    const api=vi.spyOn(apiModule,'api').mockResolvedValue(null),parser=vi.spyOn(validation,'parseLesson');
    await expect(client.writeLesson(actor,row,null,attendance,sig,now)).rejects.toMatchObject(malformed);
    expect(api).toHaveBeenCalledTimes(1);expect(parser).not.toHaveBeenCalled();
  });
  it('S02 nested parser spy positive control',async()=>{
    const parser=vi.spyOn(validation,'parseLesson');transport({lesson:held});
    expect(await client.writeLesson(actor,row,null,attendance,sig,now)).toEqual({lesson:held});
    expect(parser).toHaveBeenCalledTimes(1);expect(parser).toHaveBeenCalledWith(held);
  });
  it('S03 omitted teacher requires replacement to keep the original teacher',async()=>{
    const f=backend(()=>response({lesson:{...replacement,teacher_id:teacher}}),()=>response({lessons:[old]}));
    await expect(client.writeLesson(actor,row,null,move,sig,now)).rejects.toMatchObject(malformed);
    expect(posts(f)).toHaveLength(1);expect(reads(f)).toHaveLength(0);
  });
  it('S05 review uses Cairo next calendar day rather than UTC date prefix',async()=>{
    expect(replacement.cairo.date).toBe('2027-01-11');expect(at.slice(0,10)).toBe('2027-01-10');
    const f=backend(()=>response({}),url=>response({lessons:readDate(url)===row.cairo.date?[old]:readDate(url)==='2027-01-11'?[replacement]:[]}));
    expect(await client.reviewLessonWrite(actor,row,null,validation.lessonIntent(move),sig,replacement.id)).toEqual({lesson:old,replacement});
    expect(posts(f)).toHaveLength(0);expect(reads(f)).toHaveLength(2);
    const q=new URL(reads(f)[1]![0],'https://fictional.test').searchParams;
    expect(q.get('from')).toBe('2027-01-11');expect(q.get('to')).toBe('2027-01-12');
  });
  it('S07 special lesson id is encoded in the POST path',async()=>{
    const special={...row,id:'a/b?c'},ack={...held,id:special.id},f=transport({lesson:ack});
    expect(await client.writeLesson(actor,special,null,attendance,sig,now)).toEqual({lesson:ack});
    expect(f).toHaveBeenCalledTimes(1);expect(f.mock.calls[0]![0]).toBe('/api/lessons/a%2Fb%3Fc/attendance');
  });
  it.each([['number',123],['array',['fictional']],['object',{length:1,trim:()=> 'fictional'}]] as const)('S08 rejects non-string %s note at both validation boundaries',(_kind,note)=>{
    const a={...attendance,note} as unknown as LessonAction;
    expect(validation.validNote(note)).toBe(false);
    expect(validation.lessonActionBody(row,a,now)).toBeNull();
  });
  it('S09 omitted teacher is absent from the body object before JSON serialization and from the wire',async()=>{
    const expected={expected_updated_at:row.updated_at,changed_by_party:'family',starts_at:at,note:null};
    const body=validation.lessonActionBody(row,move,now);
    expect(body).toStrictEqual(expected);expect(Object.keys(body!).sort()).toEqual(Object.keys(expected).sort());
    const f=backend(()=>response({lesson:replacement}),()=>response({lessons:[old]}));
    expect(await client.writeLesson(actor,row,null,move,sig,now)).toEqual({lesson:old,replacement});
    expect(JSON.parse(String(posts(f)[0]![1]?.body))).toStrictEqual(expected);
  });
});

describe('Commit 2 survivors: direct hook and component tests',()=>{
  let host:HTMLDivElement,root:Root,hook:ReturnType<typeof useSubscriptionMutation>;
  function Harness(){hook=useSubscriptionMutation(actor,null);return <output>{hook.phase}</output>;}
  beforeEach(()=>{
    vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(now);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    host=document.createElement('div');document.body.append(host);root=createRoot(host);
  });
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.useRealTimers();});
  const render=async(node:ReactNode=<Harness/>)=>{await act(async()=>root.render(node));};
  async function run(a:LessonAction=attendance,target:Lesson=row){let result:LessonWriteResult|null=null;await act(async()=>{result=await hook.run(target,a);});return result;}
  async function review():Promise<LessonWriteResult|null>{let result:LessonWriteResult|null=null;await act(async()=>{result=await hook.review();});return result;}
  const oldMismatch:readonly [string,Lesson][]=[
    ['status',{...old,status:'scheduled'}],
    ['teacher',{...old,teacher_id:teacher}],
    ['party',{...old,changed_by_party:'academy'}],
    ['start',shift(old,'2026-11-30T13:00:00.000Z')],
    ['duration',{...old,duration_min:45,ends_at:'2026-11-30T12:45:00.000Z',cairo:{...old.cairo,end:'14:45'},client:old.client?{...old.client,end:'07:45'}:null}]
  ];
  it.each(oldMismatch)('S04 uncertain review rejects old lesson mismatching %s',async(_field,wrong)=>{
    const f=backend(()=>response({}),url=>response({lessons:readDate(url)===row.cairo.date?[wrong]:[replacement]}));
    await render();expect(await run(move)).toBeNull();expect(hook.phase).toBe('uncertain');
    expect(await review()).toBeNull();expect(hook.phase).toBe('uncertain');expect(reads(f)).toHaveLength(1);
    expect(await run(move)).toBeNull();expect(posts(f)).toHaveLength(1);
  });
  const replacementMismatch:readonly [string,Lesson][]=[
    ['teacher',{...replacement,teacher_id:teacher}],
    ['start',shift(replacement,'2027-01-10T23:00:00.000Z')],
    ['status',{...replacement,status:'cancelled'}],
    ['family',{...replacement,family_id:'fictional-other-family'}]
  ];
  it.each(replacementMismatch)('S06 uncertain review rejects found replacement mismatching %s',async(_field,wrong)=>{
    const f=backend(()=>response({}),url=>response({lessons:readDate(url)===row.cairo.date?[old]:[wrong]}));
    await render();expect(await run(move)).toBeNull();expect(hook.phase).toBe('uncertain');
    expect(await review()).toBeNull();expect(hook.phase).toBe('uncertain');expect(reads(f)).toHaveLength(2);
    expect(await run(move)).toBeNull();expect(posts(f)).toHaveLength(1);
  });
  it.each([['null',null],['array',[]],['string','fictional invalid envelope']] as const)('S02 non-object %s response leaves write uncertain',async(_kind,data)=>{
    const f=backend(()=>response(data),()=>response({lessons:[held]}));
    await render();expect(await run()).toBeNull();expect(hook.phase).toBe('uncertain');expect(hook.submitDisabled).toBe(true);expect(posts(f)).toHaveLength(1);
  });
  it('S10 uncertain student_absent review rejects held and accepts only requested outcome',async()=>{
    let outcome=held;const f=backend(()=>response({}),()=>response({lessons:[outcome]}));
    await render();expect(await run(absence)).toBeNull();expect(hook.phase).toBe('uncertain');
    expect(await review()).toBeNull();expect(hook.phase).toBe('uncertain');
    outcome={...held,status:'student_absent'};expect(await review()).toEqual({lesson:outcome});expect(hook.phase).toBe('idle');expect(posts(f)).toHaveLength(1);
  });
  it('S11 retained run from idle mount cannot send after unmount',async()=>{
    const f=backend(()=>response({lesson:held}),()=>response({lessons:[]}));
    await render();expect(hook.phase).toBe('idle');const retained=hook.run;await render(null);
    expect(await retained(row,attendance)).toBeNull();expect(f).not.toHaveBeenCalled();
  });
  it('S12 initial conflict and failed review show exact conflict message',async()=>{
    const f=backend(conflict,()=>response({lessons:[]}));
    await render();await run();expect(hook.phase).toBe('conflict');expect(hook.message).toBe(conflictText);
    await review();expect(hook.phase).toBe('conflict');expect(hook.message).toBe(conflictText);expect(posts(f)).toHaveLength(1);
  });
  it('S12 uncertain result and failed review show exact uncertainty message',async()=>{
    const f=backend(()=>response({}),()=>response({lessons:[]}));
    await render();await run();expect(hook.phase).toBe('uncertain');expect(hook.message).toBe(uncertainText);
    await review();expect(hook.phase).toBe('uncertain');expect(hook.message).toBe(uncertainText);expect(posts(f)).toHaveLength(1);
  });
  it('S13 conflict review with unchanged version permits a new explicit submit only after reread',async()=>{
    const f=backend(conflict,()=>response({lessons:[{...row}]}));
    await render();await run();expect(await run()).toBeNull();expect(posts(f)).toHaveLength(1);
    const refreshed=await review();expect(refreshed).toEqual({lesson:row});expect(hook.phase).toBe('idle');expect(posts(f)).toHaveLength(1);
    await run(attendance,refreshed!.lesson);expect(posts(f)).toHaveLength(2);expect(JSON.parse(String(posts(f)[1]![1]?.body)).expected_updated_at).toBe(row.updated_at);
  });
  it('S13 changed conflict review consumes old version but allows explicit new version',async()=>{
    const fresh={...row,updated_at:version},f=backend(conflict,()=>response({lessons:[fresh]}));
    await render();await run();expect(await review()).toEqual({lesson:fresh});
    expect(await run(attendance,row)).toBeNull();expect(posts(f)).toHaveLength(1);
    await run(attendance,fresh);expect(posts(f)).toHaveLength(2);expect(JSON.parse(String(posts(f)[1]![1]?.body)).expected_updated_at).toBe(version);
  });
  // S14: behavior test only. Clearing block.current is observationally redundant with
  // transition('idle') + lock.current !== b.phase; no public path can reuse the stale block.
  it('S14 second review after successful review is a no-op',async()=>{
    const f=backend(conflict,()=>response({lessons:[row]}));
    await render();await run();expect(await review()).toEqual({lesson:row});expect(hook.phase).toBe('idle');
    expect(await review()).toBeNull();expect(reads(f)).toHaveLength(1);expect(posts(f)).toHaveLength(1);
  });
  it.each(['conflict','uncertain'] as const)('S15 busy true only while pending or reviewing from %s',async phase=>{
    const slow=deferred<Response>(),f=backend(phase==='conflict'?conflict:()=>response({}),()=>slow.promise);
    await render();expect(hook.busy).toBe(false);await run();expect(hook.phase).toBe(phase);expect(hook.busy).toBe(false);
    let pending!:Promise<LessonWriteResult|null>;await act(async()=>{pending=hook.review();});
    expect(hook.phase).toBe('reviewing');expect(hook.busy).toBe(true);expect(hook.submitDisabled).toBe(true);
    await act(async()=>slow.resolve(response({lessons:phase==='conflict'?[row]:[held]})));
    expect(await pending).not.toBeNull();expect(hook.phase).toBe('idle');expect(hook.busy).toBe(false);expect(reads(f)).toHaveLength(1);
  });
  const click=async(label:string)=>{
    const b=Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(x=>x.textContent===label);
    expect(b).toBeDefined();await act(async()=>b!.click());
  };
  const button=(label:string)=>Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(x=>x.textContent===label);
  it('S16 open substitute form disappears at start while other actions remain permitted',async()=>{
    const loader=vi.spyOn(client,'listActionTeachers').mockResolvedValue([{...own,id:teacher,user_id:'fictional-other-user'}]);
    const save=vi.fn(),view=()=> <LessonActions me={actor} lesson={future} own={null} labels={lessonLabels} busy={false} onSubmit={save}/>;
    await render(view());await click('مدرس بديل');expect(host.querySelector('form')).not.toBeNull();expect(loader).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date(future.starts_at));await render(view());
    expect(button('مدرس بديل')).toBeUndefined();expect(host.querySelector('form')).toBeNull();expect(button('تسجيل الحضور')?.disabled).toBe(false);expect(button('إلغاء الحصة')?.disabled).toBe(false);expect(save).not.toHaveBeenCalled();
  });
  it('S17 successful submit closes open form after pending lock is released without relying on a row remount',async()=>{
    const save=vi.fn(),view=(locked:boolean)=><LessonActions me={actor} lesson={row} own={null} labels={lessonLabels} busy={locked} onSubmit={save}/>;
    await render(view(false));await click('تسجيل الحضور');
    const select=host.querySelector<HTMLSelectElement>('form select')!;
    await act(async()=>{select.value='held';select.dispatchEvent(new Event('change',{bubbles:true}));});
    await click('تأكيد الحضور');expect(save).toHaveBeenCalledTimes(1);
    await render(view(true));await render(view(false));
    expect(host.querySelector('form')).toBeNull();expect(button('تسجيل الحضور')?.disabled).toBe(false);expect(button('إلغاء الحصة')?.disabled).toBe(false);
  });
});
