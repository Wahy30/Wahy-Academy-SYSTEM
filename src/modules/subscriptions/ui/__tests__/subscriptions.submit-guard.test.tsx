import { registeredText } from '../../../../shared/error-text';
const uncertainText=registeredText('result_uncertain')!;
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Lessons } from '../Lessons';
import { useSubscriptionMutation } from '../useSubscriptionMutation';
import type { Lesson, LessonAction, LessonWriteResult } from '../types';
import { deferred, fakeBackend, lesson, lessonAt, me, note, response, urlPath } from './fixtures';
import { LessonsShell } from './shell';
const row=lessonAt(lesson.starts_at),now=new Date(Date.parse(row.starts_at)+60*60_000),version='2099-01-01T12:00:00.000Z';
const a:LessonAction={kind:'attendance',status:'held',note:'fictional-private-write-note'};
const ack:Lesson={...row,status:'held',updated_at:version};
const newStart=new Date(Date.parse(row.starts_at)+3*60*60_000).toISOString();
const move:LessonAction={kind:'reschedule',changed_by_party:'family',starts_at:newStart,note:'fictional-private-write-note'};
const replacement:Lesson={...lessonAt(newStart),id:'fictional-rescheduled-lesson',updated_at:version};
const old:Lesson={...row,status:'rescheduled',changed_by_party:'family',rescheduled_to_id:replacement.id,updated_at:version};
const actor=me();
describe('lesson synchronous submit and explicit review guards, independent of disabled buttons',()=>{
  let host:HTMLDivElement,root:Root,hook:ReturnType<typeof useSubscriptionMutation>;
  function Harness(){hook=useSubscriptionMutation(actor,null);return <output>{hook.phase}</output>;}
  beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(now);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals();});
  const render=async(node:ReactNode=<Harness/>)=>{await act(async()=>root.render(node));};
  function backend(post:()=>Promise<Response>|Response,read:()=>Promise<Response>|Response=()=>response({lessons:[row]})){
    const f=vi.fn(async(url:string,init?:RequestInit)=>init?.method==='POST'?post():read());vi.stubGlobal('fetch',f);return f;
  }
  const posts=(f:ReturnType<typeof backend>)=>f.mock.calls.filter(c=>c[1]?.method==='POST');
  const reads=(f:ReturnType<typeof backend>)=>f.mock.calls.filter(c=>c[1]?.method==='GET');
  async function run(action:LessonAction=a,target:Lesson=row){let result:LessonWriteResult|null=null;await act(async()=>{result=await hook.run(target,action);});return result;}
  async function review(){let result:LessonWriteResult|null=null;await act(async()=>{result=await hook.review();});return result;}
  it('same_tick_double_submit_is_blocked_before_react_state_changes',async()=>{
    const slow=deferred<Response>(),f=backend(()=>slow.promise);await render();
    let first!:Promise<LessonWriteResult|null>,second!:Promise<LessonWriteResult|null>;
    await act(async()=>{first=hook.run(row,a);second=hook.run(row,a);expect(posts(f)).toHaveLength(1);});
    expect(await second).toBeNull();expect(hook.phase).toBe('pending');
    await act(async()=>slow.resolve(response({lesson:ack})));expect(await first).toEqual({lesson:ack});expect(posts(f)).toHaveLength(1);
  });
  it('pending_guard_blocks_later_direct_invocation_after_rerender',async()=>{
    const slow=deferred<Response>(),f=backend(()=>slow.promise);await render();
    let first!:Promise<LessonWriteResult|null>;await act(async()=>{first=hook.run(row,a);});expect(hook.phase).toBe('pending');
    expect(await run()).toBeNull();expect(posts(f)).toHaveLength(1);
    await act(async()=>slow.resolve(response({lesson:ack})));await first;
  });
  it('successful_write_consumes_original_version_even_if_stale_callback_is_invoked',async()=>{
    const f=backend(()=>response({lesson:ack}));await render();expect(await run()).toEqual({lesson:ack});
    expect(hook.phase).toBe('idle');expect(await run()).toBeNull();expect(posts(f)).toHaveLength(1);
  });
  it('malformed_ack_locks_direct_writes_until_verified_review',async()=>{
    const f=backend(()=>response({lesson:{...ack,id:'fictional-wrong-id'}}),()=>response({lessons:[ack]}));await render();
    expect(await run()).toBeNull();expect(hook.phase).toBe('uncertain');expect(hook.message).toContain(uncertainText);
    expect(await run()).toBeNull();expect(posts(f)).toHaveLength(1);expect(reads(f)).toHaveLength(0);
    expect(await review()).toEqual({lesson:ack});expect(hook.phase).toBe('idle');expect(await run()).toBeNull();expect(posts(f)).toHaveLength(1);expect(reads(f)).toHaveLength(1);
  });
  it('screen_conflict_maps_to_stale: مقفول وسبب ومراجعة، مش uncertain',async()=>{
    // تعارض معروف (409 من غير رسالة آمنة): مفيش كتابة حصلت، الصف بايت، والطريق مراجعة واحدة.
    const f=backend(()=>response({error:{code:'conflict'}},409),()=>response({lessons:[ack]}));await render();
    expect(await run()).toBeNull();expect(hook.phase).toBe('conflict');
    expect(hook.submitDisabled).toBe(true);expect(hook.busy).toBe(false);expect(hook.showReason).toBe(true);expect(hook.showReview).toBe(true);
    expect(hook.message).not.toContain(uncertainText);
    expect(await run()).toBeNull();expect(posts(f)).toHaveLength(1);
    expect(await review()).toEqual({lesson:ack});expect(hook.phase).toBe('idle');
  });
  it('transport_error_stays_uncertain_and_failed_review_never_unlocks',async()=>{
    let fail=true;const f=backend(()=>Promise.reject(new Error(note)),()=>fail?response({error:{code:'internal',message:note}},500):response({lessons:[ack]}));await render();
    expect(await run()).toBeNull();expect(hook.phase).toBe('uncertain');expect(hook.message).not.toContain(note);
    expect(await review()).toBeNull();expect(hook.phase).toBe('uncertain');expect(await run()).toBeNull();expect(posts(f)).toHaveLength(1);
    fail=false;expect(await review()).toEqual({lesson:ack});expect(hook.phase).toBe('idle');expect(posts(f)).toHaveLength(1);
  });
  it('unchanged_row_is_not_proof_of_uncertain_write_success',async()=>{
    const f=backend(()=>response({lesson:null}),()=>response({lessons:[row]}));await render();
    await run();expect(await review()).toBeNull();expect(hook.phase).toBe('uncertain');expect(await run()).toBeNull();expect(posts(f)).toHaveLength(1);
  });
  it('409_blocks_until_explicit_successful_reload_and_never_replays_old_request',async()=>{
    const fresh={...row,updated_at:version};let fail=true;
    const f=backend(()=>response({error:{code:'conflict',message:note}},409),()=>fail?response({lessons:[]}):response({lessons:[fresh]}));await render();
    await run();expect(hook.phase).toBe('conflict');expect(hook.message).not.toContain(note);
    expect(await run()).toBeNull();expect(reads(f)).toHaveLength(0);
    expect(await review()).toBeNull();expect(hook.phase).toBe('conflict');expect(await run()).toBeNull();expect(posts(f)).toHaveLength(1);
    fail=false;expect(await review()).toEqual({lesson:fresh});expect(hook.phase).toBe('idle');expect(posts(f)).toHaveLength(1);
    expect(await run()).toBeNull();expect(posts(f)).toHaveLength(1);
    await run(a,fresh);expect(posts(f)).toHaveLength(2);expect(JSON.parse(String(posts(f)[1]![1]?.body)).expected_updated_at).toBe(fresh.updated_at);
  });
  it('409_review_with_unchanged_version_allows_only_new_explicit_submission',async()=>{
    const f=backend(()=>response({error:{code:'conflict'}},409));await render();await run();expect(await review()).toEqual({lesson:row});expect(posts(f)).toHaveLength(1);expect(hook.phase).toBe('idle');
    await run();expect(posts(f)).toHaveLength(2);
  });
  it('review_pending_guard_blocks_double_review_and_writes',async()=>{
    const slow=deferred<Response>(),f=backend(()=>response({lesson:null}),()=>slow.promise);await render();await run();
    let first!:Promise<LessonWriteResult|null>,second!:Promise<LessonWriteResult|null>;
    await act(async()=>{first=hook.review();second=hook.review();});expect(await second).toBeNull();expect(reads(f)).toHaveLength(1);expect(hook.phase).toBe('reviewing');
    expect(await run()).toBeNull();expect(posts(f)).toHaveLength(1);
    await act(async()=>slow.resolve(response({lessons:[ack]})));expect(await first).toEqual({lesson:ack});
  });
  it('unverified_reschedule_old_link_locks_and_review_must_match_ack_id',async()=>{
    let valid=false,readCount=0;
    const f=backend(()=>response({lesson:replacement}),()=>{readCount++;return response({lessons:valid?(readCount===3?[old]:[replacement]):[{...old,rescheduled_to_id:'fictional-wrong-link'}]});});
    await render();expect(await run(move)).toBeNull();expect(hook.phase).toBe('uncertain');expect(await run(move)).toBeNull();expect(posts(f)).toHaveLength(1);
    expect(await review()).toBeNull();expect(hook.phase).toBe('uncertain');expect(reads(f)).toHaveLength(2);
    valid=true;expect(await review()).toEqual({lesson:old,replacement});expect(hook.phase).toBe('idle');expect(posts(f)).toHaveLength(1);expect(await run(move)).toBeNull();
  });
  it('known_4xx_validation_does_not_become_uncertain_and_never_retries_automatically',async()=>{
    const f=backend(()=>response({error:{code:'validation',message:note}},400));await render();await run();expect(hook.phase).toBe('idle');expect(hook.message).not.toContain(note);expect(posts(f)).toHaveLength(1);expect(reads(f)).toHaveLength(0);
  });
  it('unmount_aborts_in_flight_write_and_ignores_late_ack',async()=>{
    const slow=deferred<Response>(),f=backend(()=>slow.promise);await render();
    let pending!:Promise<LessonWriteResult|null>;await act(async()=>{pending=hook.run(row,a);});const request=posts(f)[0]![1];expect(request?.signal?.aborted).toBe(false);
    const retained=hook.run;await render(null);expect(request?.signal?.aborted).toBe(true);
    expect(await retained(row,a)).toBeNull();expect(posts(f)).toHaveLength(1);await act(async()=>slow.resolve(response({lesson:ack})));expect(await pending).toBeNull();
  });
  it('retained_review_callback_after_unmount_does_not_read',async()=>{
    const f=backend(()=>response({lesson:null}),()=>response({lessons:[ack]}));await render();await run();
    const retained=hook.review;await render(null);expect(await retained()).toBeNull();expect(reads(f)).toHaveLength(0);expect(posts(f)).toHaveLength(1);
  });
  it('unmount_aborts_in_flight_review_and_ignores_late_result',async()=>{
    const slow=deferred<Response>(),f=backend(()=>response({lesson:null}),()=>slow.promise);await render();await run();
    let pending!:Promise<LessonWriteResult|null>;await act(async()=>{pending=hook.review();});const request=reads(f)[0]![1];expect(request?.signal?.aborted).toBe(false);
    await render(null);expect(request?.signal?.aborted).toBe(true);await act(async()=>slow.resolve(response({lessons:[ack]})));expect(await pending).toBeNull();
  });
  it('screen_uncertain_state_blocks_actions_and_allows_back_until_review_without_replaying_notes',async()=>{
    const secret='fictional-private-write-note',logSpies=(['log','info','warn','error','debug'] as const).map(k=>vi.spyOn(console,k).mockImplementation(()=>{})),storage=vi.spyOn(Storage.prototype,'setItem');
    let reviewed=false,writeCount=0;const f=vi.fn(async(url:string,init?:RequestInit)=>{
      if(init?.method==='POST'){writeCount++;return response({lesson:{...ack,id:'fictional-wrong-id',note:secret}});}
      if(urlPath(url)==='/api/lessons')return response({lessons:[reviewed?{...ack,note:secret}:{...row,note:secret}]});
      // م٤: السجل المفتوح بيتقرا من `/api/lessons/<id>` — نفس الحالة اللي القايمة بترجّعها.
      if(/^\/api\/lessons\/[^/]+$/.test(urlPath(url)))return response({lesson:reviewed?{...ack,note:secret}:{...row,note:secret}});
      return fakeBackend(url);
    });vi.stubGlobal('fetch',f);
    await render(<LessonsShell me={actor}/>);
    const button=(text:string)=>Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b=>(b.textContent===text||b.dataset.id===text))!;
    const click=async(text:string)=>{expect(button(text)).toBeDefined();await act(async()=>button(text).click());};
    await click(row.id);await click('تسجيل الحضور');
    await act(async()=>{const select=host.querySelector<HTMLSelectElement>('form select')!;select.value='held';select.dispatchEvent(new Event('change',{bubbles:true}));const area=host.querySelector('textarea')!;Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(area,secret);area.dispatchEvent(new Event('input',{bubbles:true}));});
    await click('تأكيد الحضور');expect(writeCount).toBe(1);expect(host.textContent).toContain(uncertainText);// قرار ٨ ديسمبر ٢٠٢٦: الرجوع يتبع busy (مسموح في uncertain) والإجراءات تتبع submitDisabled (مقفولة).
    expect(button('رجوع للحصص').disabled).toBe(false);expect(button('تسجيل الحضور').disabled).toBe(true);const kept=host.querySelector<HTMLTextAreaElement>('textarea');expect(kept).not.toBeNull();expect(kept!.disabled).toBe(true);expect(kept!.value).toBe(secret);
    await click('مراجعة الحصة من النظام');expect(host.textContent).toContain(uncertainText);expect(button('رجوع للحصص').disabled).toBe(false);expect(writeCount).toBe(1);
    reviewed=true;await click('مراجعة الحصة من النظام');expect(button('رجوع للحصص').disabled).toBe(false);expect(button('تسجيل الحضور')).toBeUndefined();expect(writeCount).toBe(1);
    expect(host.textContent).not.toContain(secret);expect(f.mock.calls.every(c=>!c[0].includes(secret))).toBe(true);expect(storage).not.toHaveBeenCalled();
    for(const spy of logSpies)expect(JSON.stringify(spy.mock.calls)).not.toContain(secret);
  });
});
