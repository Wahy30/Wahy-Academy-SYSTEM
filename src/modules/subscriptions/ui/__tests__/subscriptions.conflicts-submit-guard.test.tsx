import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useConflictMutation } from '../ConflictDetail';
import * as client from '../client';
import type { ConflictAction, ConflictResult, LessonConflict } from '../types';
import { me, deferred, response, without } from './fixtures';
import { otherTeacher } from './fixtures.booking';
import { now, open, context, made, dismissed, cancelled, makeupLesson, makeup, dismiss, privateNote, conflictBackend, posts, reads } from './fixtures.conflicts';
const actor=me();
describe('conflict mutation locks independent of disabled buttons',()=>{
  let host:HTMLDivElement,root:Root,hook:ReturnType<typeof useConflictMutation>;
  function Harness({user=actor}:{user?:typeof actor}){hook=useConflictMutation(user);return <output>{hook.phase}</output>;}
  beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(now);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals();});
  const render=async(user=actor)=>{await act(async()=>root.render(<Harness user={user}/>));};
  async function run(row:LessonConflict=open,a:ConflictAction=dismiss):Promise<ConflictResult|null>{let result:ConflictResult|null=null;await act(async()=>{result=await hook.run(row,a,context,[otherTeacher]);});return result;}
  async function review():Promise<ConflictResult|null>{let result:ConflictResult|null=null;await act(async()=>{result=await hook.review();});return result;}
  it('same tick double run invokes client and POST exactly once',async()=>{
    const slow=deferred<Response>(),f=conflictBackend(()=>slow.promise),write=vi.spyOn(client,'writeConflict');await render();
    let first!:Promise<ConflictResult|null>,second!:Promise<ConflictResult|null>;
    await act(async()=>{first=hook.run(open,dismiss);second=hook.run(open,dismiss);});
    expect(await second).toBeNull();expect(write).toHaveBeenCalledTimes(1);expect(posts(f)).toHaveLength(1);expect(hook.phase).toBe('pending');
    await act(async()=>slow.resolve(response({conflict:dismissed})));expect(await first).toEqual({conflict:dismissed,lesson:null});expect(posts(f)).toHaveLength(1);
  });
  it('pending lock blocks a subsequent different action even via retained direct callback',async()=>{
    const slow=deferred<Response>(),f=conflictBackend(()=>slow.promise);await render();const retained=hook.run;let first!:Promise<ConflictResult|null>;
    await act(async()=>{first=retained(open,dismiss);});expect(hook.busy).toBe(true);expect(await retained(open,makeup,context)).toBeNull();expect(posts(f)).toHaveLength(1);
    await act(async()=>slow.resolve(response({conflict:dismissed})));expect(await first).not.toBeNull();
  });
  it('complete consumes original action and retained callback cannot replay',async()=>{
    const f=conflictBackend();await render();const retained=hook.run;expect(await run()).toEqual({conflict:dismissed,lesson:null});expect(hook.phase).toBe('complete');
    expect(await retained(open,dismiss)).toBeNull();expect(posts(f)).toHaveLength(1);
  });
  it.each(['sales','teacher','marketing'] as const)('hook denies %s before client call',async role=>{
    const write=vi.spyOn(client,'writeConflict').mockResolvedValue({conflict:dismissed,lesson:null});await render(me(role));expect(await run()).toBeNull();expect(write).not.toHaveBeenCalled();
  });
  it.each([made,cancelled])('hook denies non-open row before client %j',async row=>{
    const write=vi.spyOn(client,'writeConflict').mockResolvedValue({conflict:dismissed,lesson:null});await render();expect(await run(row)).toBeNull();expect(write).not.toHaveBeenCalled();
  });
  it('hook rejects malformed original conflict before client call',async()=>{
    const write=vi.spyOn(client,'writeConflict').mockResolvedValue({conflict:dismissed,lesson:null});await render();expect(await run({...open,local_date:'invalid'})).toBeNull();expect(write).not.toHaveBeenCalled();
  });
  it('hook rejects invalid action body before client independently',async()=>{
    const write=vi.spyOn(client,'writeConflict').mockResolvedValue({conflict:made,lesson:makeupLesson});await render();expect(await run(open,{...makeup,starts_at:''})).toBeNull();expect(write).not.toHaveBeenCalled();
  });
  it('hook rejects explicit teacher without permission before client independently',async()=>{
    const write=vi.spyOn(client,'writeConflict').mockResolvedValue({conflict:made,lesson:makeupLesson});await render(without(actor,'teachers.read'));expect(await run(open,{...makeup,teacher_id:otherTeacher.id})).toBeNull();expect(write).not.toHaveBeenCalled();
  });
  it('malformed ACK keeps lock, unchanged review never retries uncertain POST',async()=>{
    const f=conflictBackend(()=>response({conflict:{...dismissed,resolution_key:'makeup'}}));await render();expect(await run()).toBeNull();expect(hook.phase).toBe('uncertain');expect(hook.locked).toBe(true);expect(hook.busy).toBe(false);
    expect(await run()).toBeNull();expect(await review()).toBeNull();expect(hook.phase).toBe('uncertain');expect(await run()).toBeNull();expect(posts(f)).toHaveLength(1);expect(reads(f)).toHaveLength(3);
  });
  it('network failure review succeeds only after exact resolved conflict and verified lesson',async()=>{
    let resolved=false;const f=conflictBackend(()=>Promise.reject(Error(privateNote)),undefined,status=>response({conflicts:resolved?(status==='resolved'?[made]:[]):(status==='open'?[open]:[])}));await render();
    expect(await run(open,makeup)).toBeNull();expect(hook.message).not.toContain(privateNote);expect(await review()).toBeNull();expect(hook.phase).toBe('uncertain');
    resolved=true;expect(await review()).toEqual({conflict:made,lesson:makeupLesson});expect(hook.phase).toBe('complete');expect(await run()).toBeNull();expect(posts(f)).toHaveLength(1);
  });
  it('secondary GET 404 cannot unlock as rejected POST after unchanged read',async()=>{
    const f=conflictBackend(()=>response({conflict:made}),()=>response({error:{code:'not_found'}},404));await render();
    await run(open,makeup);expect(hook.phase).toBe('uncertain');expect(await review()).toBeNull();expect(hook.phase).toBe('uncertain');expect(await run()).toBeNull();expect(posts(f)).toHaveLength(1);
  });
  it('known 409 unlocks only after exact unchanged read and explicit submit, never automatic retry',async()=>{
    let fail=true;const f=conflictBackend(()=>fail?response({error:{code:'conflict'}},409):response({conflict:dismissed}));await render();
    expect(await run()).toBeNull();expect(hook.phase).toBe('uncertain');expect(await run()).toBeNull();expect(await review()).toBeNull();expect(hook.phase).toBe('idle');expect(posts(f)).toHaveLength(1);
    fail=false;expect(await run()).toEqual({conflict:dismissed,lesson:null});expect(posts(f)).toHaveLength(2);
  });
  it('known rejection with changed version remains locked',async()=>{
    const f=conflictBackend(()=>response({error:{code:'conflict'}},409),undefined,status=>response({conflicts:status==='open'?[{...open,updated_at:now.toISOString()}]:[]}));await render();await run();await review();expect(hook.phase).toBe('uncertain');expect(await run()).toBeNull();expect(posts(f)).toHaveLength(1);
  });
  it('failed review keeps lock and later successful read can complete',async()=>{
    let fail=true;const f=conflictBackend(()=>response({}),undefined,status=>fail?response({},500):response({conflicts:status==='resolved'?[dismissed]:[]}));
    await render();await run();expect(await review()).toBeNull();expect(hook.phase).toBe('uncertain');expect(await run()).toBeNull();
    fail=false;expect(await review()).toEqual({conflict:dismissed,lesson:null});expect(posts(f)).toHaveLength(1);
  });
  it('reviewing lock blocks another review and write until read completes',async()=>{
    const slow=deferred<{match:ConflictResult|null;unchanged:boolean}>(),r=vi.spyOn(client,'reviewConflict').mockReturnValue(slow.promise),f=conflictBackend(()=>response({}));await render();await run();
    let first!:Promise<ConflictResult|null>,second!:Promise<ConflictResult|null>;await act(async()=>{first=hook.review();second=hook.review();});
    expect(await second).toBeNull();expect(r).toHaveBeenCalledTimes(1);expect(hook.phase).toBe('reviewing');expect(hook.busy).toBe(true);expect(await run()).toBeNull();
    await act(async()=>slow.resolve({match:{conflict:dismissed,lesson:null},unchanged:false}));expect(await first).toEqual({conflict:dismissed,lesson:null});expect(posts(f)).toHaveLength(1);
  });
  it('review retains neither input note nor historical note even from a direct caller',async()=>{
    const r=vi.spyOn(client,'reviewConflict').mockResolvedValue({match:null,unchanged:false});conflictBackend(()=>response({}));await render();
    const raw={...open,note:privateNote};await run(raw,{...dismiss,note:privateNote});await review();
    expect(r).toHaveBeenCalledTimes(1);const [,row,intent]=r.mock.calls[0]!;expect(row).toEqual(open);expect(intent).toEqual({action:'dismiss'});expect(JSON.stringify([row,intent])).not.toContain(privateNote);
  });
  it('unmounted idle callback cannot submit',async()=>{
    const f=conflictBackend();await render();const retained=hook.run;await act(async()=>root.render(null));expect(await retained(open,dismiss)).toBeNull();expect(f).not.toHaveBeenCalled();
  });
  it('unmount during POST aborts and ignores late response',async()=>{
    const slow=deferred<Response>(),f=conflictBackend(()=>slow.promise);await render();let pending!:Promise<ConflictResult|null>;
    await act(async()=>{pending=hook.run(open,dismiss);});const signal=posts(f)[0]![1]?.signal;expect(signal?.aborted).toBe(false);await act(async()=>root.render(null));expect(signal?.aborted).toBe(true);
    await act(async()=>slow.resolve(response({conflict:dismissed})));expect(await pending).toBeNull();expect(posts(f)).toHaveLength(1);
  });
  it('unmount during review aborts and ignores late match',async()=>{
    const slow=deferred<{match:ConflictResult|null;unchanged:boolean}>(),r=vi.spyOn(client,'reviewConflict').mockReturnValue(slow.promise);conflictBackend(()=>response({}));await render();await run();let pending!:Promise<ConflictResult|null>;
    await act(async()=>{pending=hook.review();});const signal=r.mock.calls[0]![3];expect(signal.aborted).toBe(false);await act(async()=>root.render(null));expect(signal.aborted).toBe(true);
    await act(async()=>slow.resolve({match:{conflict:dismissed,lesson:null},unchanged:false}));expect(await pending).toBeNull();
  });
});
