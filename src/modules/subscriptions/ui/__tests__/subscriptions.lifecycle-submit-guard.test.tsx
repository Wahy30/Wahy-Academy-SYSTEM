import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLifecycleMutation } from '../SubscriptionActions';
import * as client from '../client';
import type { LifecycleAction, LifecycleResult, Subscription } from '../types';
import { deferred, me, response } from './fixtures';
import { otherTeacher } from './fixtures.booking';
import { now, active, released, held, pausedAck, stoppedAck, replacement, closed, pause, stop, resume, rereserve, pauseEnvelope, releaseEnvelope, lifecycleBackend, posts, reads } from './fixtures.lifecycle';
const actor=me();
describe('lifecycle hook: write lock and explicit review independent of DOM disabled controls',()=>{
  let host:HTMLDivElement,root:Root,hook:ReturnType<typeof useLifecycleMutation>;
  function Harness(){hook=useLifecycleMutation(actor);return <output>{hook.phase}</output>;}
  beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(now);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals();});
  const render=async(node:ReactNode=<Harness/>)=>{await act(async()=>root.render(node));};
  async function run(row:Subscription=active,a:LifecycleAction=pause):Promise<LifecycleResult|null>{let result:LifecycleResult|null=null;await act(async()=>{result=await hook.run(row,a,a.kind==='rereserve'?otherTeacher:undefined);});return result;}
  async function review():Promise<LifecycleResult|null>{let result:LifecycleResult|null=null;await act(async()=>{result=await hook.review();});return result;}
  it('same tick double submit sends one POST',async()=>{
    const slow=deferred<Response>(),f=lifecycleBackend(()=>slow.promise);await render();
    let a!:Promise<LifecycleResult|null>,b!:Promise<LifecycleResult|null>;
    await act(async()=>{a=hook.run(active,pause);b=hook.run(active,pause);});expect(await b).toBeNull();expect(posts(f)).toHaveLength(1);expect(hook.phase).toBe('pending');
    await act(async()=>slow.resolve(response(pauseEnvelope)));expect(await a).toEqual({subscription:pausedAck});expect(posts(f)).toHaveLength(1);
  });
  it('pending request locks later direct callback without relying on button',async()=>{
    const slow=deferred<Response>(),f=lifecycleBackend(()=>slow.promise);await render();let pending!:Promise<LifecycleResult|null>;
    await act(async()=>{pending=hook.run(active,pause);});expect(hook.busy).toBe(true);expect(await run(active,stop)).toBeNull();expect(posts(f)).toHaveLength(1);
    await act(async()=>slow.resolve(response(pauseEnvelope)));expect(await pending).not.toBeNull();expect(posts(f)).toHaveLength(1);
  });
  it('success consumes form and retained callback cannot replay',async()=>{
    const f=lifecycleBackend();await render();expect(await run()).toEqual({subscription:pausedAck});expect(hook.phase).toBe('complete');expect(await run()).toBeNull();expect(posts(f)).toHaveLength(1);
  });
  it('hook rejects invalid state before client call independently',async()=>{
    const w=vi.spyOn(client,'writeLifecycle').mockResolvedValue({subscription:pausedAck});await render();expect(await run(held,pause)).toBeNull();expect(w).not.toHaveBeenCalled();
  });
  it('hook rejects invalid date before client call independently',async()=>{
    const w=vi.spyOn(client,'writeLifecycle').mockResolvedValue({subscription:pausedAck});await render();expect(await run(active,{...pause,return_date:''})).toBeNull();expect(w).not.toHaveBeenCalled();
  });
  it('malformed ack locks; unchanged review does not unlock uncertain request',async()=>{
    const f=lifecycleBackend(()=>response({subscription:{...pausedAck,pause_return_date:'2026-12-11'}}));await render();
    expect(await run()).toBeNull();expect(hook.phase).toBe('uncertain');expect(hook.submitDisabled).toBe(true);expect(hook.busy).toBe(false);
    expect(await run()).toBeNull();expect(await review()).toBeNull();expect(hook.phase).toBe('uncertain');expect(await run()).toBeNull();expect(posts(f)).toHaveLength(1);expect(reads(f)).toHaveLength(1);
  });
  it('failed review stays uncertain, valid subsequent review completes without replay',async()=>{
    let fail=true;const f=lifecycleBackend(()=>Promise.reject(new Error('fictional-private-note')),()=>fail?response({error:{code:'internal'}},500):response({subscription:pausedAck}));
    await render();expect(await run()).toBeNull();expect(hook.message).not.toContain('fictional-private-note');expect(await review()).toBeNull();expect(hook.phase).toBe('uncertain');expect(await run()).toBeNull();
    fail=false;expect(await review()).toEqual({subscription:pausedAck});expect(hook.phase).toBe('complete');expect(await run()).toBeNull();expect(posts(f)).toHaveLength(1);
  });
  it('stop uncertain review requires requested reason',async()=>{
    let current:Subscription={...stoppedAck,stop_reason_key:'changed'};const f=lifecycleBackend(()=>response({}),()=>response({subscription:current}));
    await render();await run(active,stop);expect(await review()).toBeNull();expect(hook.phase).toBe('uncertain');current=stoppedAck;expect(await review()).toEqual({subscription:stoppedAck});expect(posts(f)).toHaveLength(1);
  });
  it('released resume review checks old closure and unique matching new row',async()=>{
    let current:Subscription=released;const f=lifecycleBackend(()=>response({}),()=>response({subscription:current}),()=>response({subscriptions:[closed,replacement]}));
    await render();expect(await run(released,rereserve)).toBeNull();expect(await review()).toBeNull();expect(hook.phase).toBe('uncertain');expect(reads(f)).toHaveLength(1);
    current=closed;expect(await review()).toEqual({subscription:replacement});expect(hook.phase).toBe('complete');expect(reads(f)).toHaveLength(3);expect(posts(f)).toHaveLength(1);
  });
  it('known 409 opens submit with the safe reason, no automatic retry',async()=>{
    let fail=true;const f=lifecycleBackend(()=>fail?response({error:{code:'conflict',message:'fictional'}},409):response(pauseEnvelope));await render();
    expect(await run()).toBeNull();expect(hook.phase).toBe('rejected');expect(hook.message).toBe('البيانات اتغيّرت من وقت ما فتحت الصفحة. حدّثها وراجع التغيير قبل ما تأكّد تاني.');expect(hook.submitDisabled).toBe(false);expect(hook.showReview).toBe(false);expect(posts(f)).toHaveLength(1);
    expect(await review()).toBeNull();expect(hook.phase).toBe('idle');expect(posts(f)).toHaveLength(1);
    fail=false;expect(await run()).toEqual({subscription:pausedAck});expect(posts(f)).toHaveLength(2);
  });
  it('known rejection cannot unlock when original version changed',async()=>{
    const f=lifecycleBackend(()=>response({error:{code:'conflict'}},409),()=>response({subscription:{...active,updated_at:now.toISOString()}}));
    await render();await run();await review();expect(hook.phase).toBe('uncertain');expect(hook.submitDisabled).toBe(true);expect(await run()).toBeNull();expect(posts(f)).toHaveLength(1);
  });
  it('review lock blocks write and second review while busy',async()=>{
    const slow=deferred<Response>(),f=lifecycleBackend(()=>response({}),()=>slow.promise);await render();await run();
    let first!:Promise<LifecycleResult|null>,second!:Promise<LifecycleResult|null>;await act(async()=>{first=hook.review();second=hook.review();});
    expect(await second).toBeNull();expect(hook.phase).toBe('reviewing');expect(hook.busy).toBe(true);expect(await run()).toBeNull();expect(reads(f)).toHaveLength(1);
    await act(async()=>slow.resolve(response({subscription:pausedAck})));expect(await first).toEqual({subscription:pausedAck});expect(hook.busy).toBe(false);expect(posts(f)).toHaveLength(1);
  });
  it('review block stores no historical or submitted note',async()=>{
    const privateNote='fictional-private-note-123',reviewSpy=vi.spyOn(client,'reviewLifecycle').mockResolvedValue({match:null,unchanged:false});
    lifecycleBackend(()=>response({}));await render();await run({...active,pause_note:privateNote,stop_note:privateNote},{...pause,note:privateNote});
    await review();const [,row,intent]=reviewSpy.mock.calls[0]!;expect(row).not.toHaveProperty('pause_note');expect(row).not.toHaveProperty('stop_note');expect(intent).toEqual({kind:'pause',return_date:pause.return_date});expect(JSON.stringify([row,intent])).not.toContain(privateNote);
  });
  it('unmounted idle callback never calls POST',async()=>{
    const f=lifecycleBackend();await render();const retained=hook.run;await render(null);expect(await retained(active,pause)).toBeNull();expect(f).not.toHaveBeenCalled();
  });
  it('unmount during POST aborts and ignores late acknowledgement',async()=>{
    const slow=deferred<Response>(),f=lifecycleBackend(()=>slow.promise);await render();let pending!:Promise<LifecycleResult|null>;
    await act(async()=>{pending=hook.run(released,rereserve,otherTeacher);});const signal=posts(f)[0]![1]?.signal;expect(signal?.aborted).toBe(false);await render(null);expect(signal?.aborted).toBe(true);
    await act(async()=>slow.resolve(response(releaseEnvelope)));expect(await pending).toBeNull();expect(posts(f)).toHaveLength(1);
  });
  it('unmount during review aborts and ignores late result',async()=>{
    const slow=deferred<Response>(),f=lifecycleBackend(()=>response({}),()=>slow.promise);await render();await run();let pending!:Promise<LifecycleResult|null>;
    await act(async()=>{pending=hook.review();});const signal=reads(f)[0]![1]?.signal;expect(signal?.aborted).toBe(false);await render(null);expect(signal?.aborted).toBe(true);
    await act(async()=>slow.resolve(response({subscription:pausedAck})));expect(await pending).toBeNull();expect(posts(f)).toHaveLength(1);
  });
  it('held resume cannot accidentally send a replacement payload',async()=>{
    const f=lifecycleBackend(()=>response({subscription:{...active,updated_at:now.toISOString()},conflicts:0,regenerated:0,teacher_unavailable:false}));await render();
    expect(await run(held,resume)).not.toBeNull();expect(JSON.parse(String(posts(f)[0]![1]?.body))).toEqual({expected_updated_at:held.updated_at});
  });
});
