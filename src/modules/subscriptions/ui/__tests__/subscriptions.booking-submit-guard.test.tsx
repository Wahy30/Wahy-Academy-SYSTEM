import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useBookingMutation } from '../SubscriptionActions';
import type { BookingDraft, BookingResult, Subscription } from '../types';
import { deferred, me, response } from './fixtures';
import { bookingNow, bookingFamilyFixture as family, bookingTeacher as teacher, bookingPackage as pkg, otherTeacher, bookingDraftFixture as draft, changedDraft, oldSubscription as old, createdSubscription as created, changedSubscription as changed, closedSubscription as closed, capacity, conflictResponse, bookingBackend, reads, writes } from './fixtures.booking';
const actor=me(),ack={subscription:created,capacity};
describe('booking mutation: independent synchronous lock, rejection and read-only review',()=>{
  let host:HTMLDivElement,root:Root,hook:ReturnType<typeof useBookingMutation>;
  function Harness(){hook=useBookingMutation(actor);return <output>{hook.phase}</output>;}
  beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(bookingNow);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals();});
  const render=async(node:ReactNode=<Harness/>)=>{await act(async()=>root.render(node));};
  async function run(d:BookingDraft=draft,o?:Subscription):Promise<BookingResult|null>{
    let result:BookingResult|null=null;await act(async()=>{result=await hook.run(d,family,o?otherTeacher:teacher,pkg,o);});return result;
  }
  async function review():Promise<Subscription|null>{let result:Subscription|null=null;await act(async()=>{result=await hook.review();});return result;}
  it('same tick submissions before baseline response produce one preflight and one POST',async()=>{
    const slow=deferred<Response>(),f=bookingBackend(()=>response(ack),()=>slow.promise);await render();
    let a!:Promise<BookingResult|null>,b!:Promise<BookingResult|null>;
    await act(async()=>{a=hook.run(draft,family,teacher,pkg);b=hook.run(draft,family,teacher,pkg);});
    expect(await b).toBeNull();expect(reads(f)).toHaveLength(1);expect(writes(f)).toHaveLength(0);expect(hook.phase).toBe('pending');
    await act(async()=>slow.resolve(response({subscriptions:[]})));expect(await a).toEqual(ack);expect(writes(f)).toHaveLength(1);
  });
  it('pending POST blocks direct later invocations independent of disabled UI',async()=>{
    const slow=deferred<Response>(),f=bookingBackend(()=>slow.promise);await render();
    let pending!:Promise<BookingResult|null>;await act(async()=>{pending=hook.run(draft,family,teacher,pkg);});
    expect(writes(f)).toHaveLength(1);expect(hook.busy).toBe(true);expect(await run()).toBeNull();expect(reads(f)).toHaveLength(1);
    await act(async()=>slow.resolve(response(ack)));expect(await pending).toEqual(ack);expect(writes(f)).toHaveLength(1);
  });
  it('completion consumes this form and stale callback cannot replay',async()=>{
    const f=bookingBackend();await render();expect(await run()).toEqual(ack);expect(hook.phase).toBe('complete');expect(hook.submitDisabled).toBe(true);
    expect(await run()).toBeNull();expect(writes(f)).toHaveLength(1);expect(reads(f)).toHaveLength(1);
  });
  it('change synchronous lock covers baseline and POST with original expected version',async()=>{
    const slow=deferred<Response>(),f=bookingBackend(()=>slow.promise,()=>response({subscriptions:[old]}));await render();
    let a!:Promise<BookingResult|null>,b!:Promise<BookingResult|null>;
    await act(async()=>{a=hook.run(changedDraft,family,otherTeacher,pkg,old);b=hook.run(changedDraft,family,otherTeacher,pkg,old);});
    expect(await b).toBeNull();expect(writes(f)).toHaveLength(1);expect(reads(f)).toHaveLength(1);
    expect(JSON.parse(String(writes(f)[0]![1]?.body)).expected_updated_at).toBe(old.updated_at);
    await act(async()=>slow.resolve(response({subscription:changed,capacity})));expect(await a).toEqual({subscription:changed,capacity});expect(writes(f)).toHaveLength(1);
  });
  it('invalid form input rejected by hook before baseline fetch',async()=>{
    const f=bookingBackend();await render();expect(await run({...draft,currency:''})).toBeNull();expect(hook.phase).toBe('idle');expect(f).not.toHaveBeenCalled();
  });
  it('baseline limit reached blocks POST rather than accepting incomplete reconciliation baseline',async()=>{
    const f=bookingBackend(undefined,()=>response({subscriptions:Array.from({length:200},(_,i)=>({...old,id:'fictional-old-'+i}))}));await render();
    expect(await run()).toBeNull();expect(hook.phase).toBe('idle');expect(reads(f)).toHaveLength(1);expect(writes(f)).toHaveLength(0);
  });
  it.each([['missing',[]],['stale',[{...old,updated_at:bookingNow.toISOString()}]],['stopped',[closed]]] as const)('preflight change rejects %s original before POST',async(_name,rows)=>{
    const f=bookingBackend(undefined,()=>response({subscriptions:rows}));await render();
    expect(await run(changedDraft,old)).toBeNull();expect(hook.phase).toBe('idle');expect(writes(f)).toHaveLength(0);
  });
  it('preflight read failure is not a sent write and may be explicitly retried',async()=>{
    let fail=true;const f=bookingBackend(undefined,()=>fail?response({error:{code:'internal'}},500):response({subscriptions:[]}));
    await render();expect(await run()).toBeNull();expect(hook.phase).toBe('idle');expect(writes(f)).toHaveLength(0);fail=false;
    expect(await run()).toEqual(ack);expect(writes(f)).toHaveLength(1);
  });
  it('ack with ID already present before submit is uncertain and not success',async()=>{
    const f=bookingBackend(undefined,()=>response({subscriptions:[created]}));await render();
    expect(await run()).toBeNull();expect(hook.phase).toBe('uncertain');expect(await review()).toBeNull();expect(hook.phase).toBe('uncertain');expect(writes(f)).toHaveLength(1);
  });
  it('malformed ack locks without replay and unchanged empty review cannot unlock',async()=>{
    const f=bookingBackend(()=>response({subscription:{...created,teacher_id:otherTeacher.id},capacity}));await render();
    expect(await run()).toBeNull();expect(hook.phase).toBe('uncertain');expect(await run()).toBeNull();expect(writes(f)).toHaveLength(1);
    expect(await review()).toBeNull();expect(hook.phase).toBe('uncertain');expect(await run()).toBeNull();expect(writes(f)).toHaveLength(1);expect(reads(f)).toHaveLength(2);
  });
  it('failed review keeps uncertain locked, subsequent read may confirm new matching row',async()=>{
    let step=0;const f=bookingBackend(()=>Promise.reject(new Error('fictional-private-note')),()=>{step++;return step===1?response({subscriptions:[]}):step===2?response({error:{code:'internal'}},500):response({subscriptions:[created]});});
    await render();expect(await run()).toBeNull();expect(hook.phase).toBe('uncertain');expect(hook.message).not.toContain('fictional-private-note');
    expect(await review()).toBeNull();expect(hook.phase).toBe('uncertain');expect(await run()).toBeNull();expect(writes(f)).toHaveLength(1);
    expect(await review()).toEqual(created);expect(hook.phase).toBe('complete');expect(await run()).toBeNull();expect(writes(f)).toHaveLength(1);
  });
  it('change uncertain review stays locked until both replacement and old closure exist',async()=>{
    let step=0;const f=bookingBackend(()=>response({}),()=>{step++;return response({subscriptions:step===1?[old]:step===2?[old,changed]:[closed,changed]});});
    await render();expect(await run(changedDraft,old)).toBeNull();expect(hook.phase).toBe('uncertain');expect(await review()).toBeNull();expect(hook.phase).toBe('uncertain');
    expect(await review()).toEqual(changed);expect(hook.phase).toBe('complete');expect(writes(f)).toHaveLength(1);
  });
  it('a 409 that carries a known server reason explains itself and leaves the form open',async()=>{
    const f=bookingBackend(()=>response({error:{code:'conflict',message:'price missing for this package',reason:'price_missing'}},409));await render();
    expect(await run()).toBeNull();expect(hook.phase).toBe('idle');expect(hook.submitDisabled).toBe(false);expect(hook.message).toContain('الباقات والأسعار');
    expect(writes(f)).toHaveLength(1);expect(reads(f)).toHaveLength(1);
  });
  it('409 known rejection opens submit with the safe reason, no automatic retry',async()=>{
    let fail=true;const f=bookingBackend(()=>fail?conflictResponse():response(ack));await render();
    expect(await run()).toBeNull();expect(hook.phase).toBe('rejected');expect(hook.message).toBe('البيانات اتغيّرت من وقت ما فتحت الصفحة. حدّثها وراجع التغيير قبل ما تأكّد تاني.');expect(hook.message).not.toContain('fictional');
    // الرفض المعروف مايقفلش الإرسال: السبب ظاهر والزرار شغّال، ومفيش إعادة إرسال من غير ضغطة.
    expect(writes(f)).toHaveLength(1);expect(hook.submitDisabled).toBe(false);expect(hook.busy).toBe(false);expect(hook.showReason).toBe(true);expect(hook.showReview).toBe(false);
    fail=false;expect(await run()).toEqual(ack);expect(writes(f)).toHaveLength(2);
  });
  it('known rejection plus review that sees a new row becomes uncertain and locks',async()=>{
    let step=0;const f=bookingBackend(conflictResponse,()=>response({subscriptions:++step===1?[]:[old]}));await render();
    await run();await review();expect(hook.phase).toBe('uncertain');expect(hook.submitDisabled).toBe(true);expect(await run()).toBeNull();expect(writes(f)).toHaveLength(1);
  });
  it('known rejection with incomplete reread remains locked',async()=>{
    let step=0;const rows=Array.from({length:200},(_,i)=>({...old,id:'fictional-old-'+i})),f=bookingBackend(conflictResponse,()=>response({subscriptions:++step===1?rows.slice(0,199):rows}));await render();
    await run();await review();expect(hook.phase).toBe('uncertain');expect(hook.submitDisabled).toBe(true);expect(await run()).toBeNull();expect(writes(f)).toHaveLength(1);
  });
  it('known rejected change cannot unlock on changed original version',async()=>{
    let step=0;const f=bookingBackend(conflictResponse,()=>response({subscriptions:++step===1?[old]:[{...old,updated_at:bookingNow.toISOString()}]}));await render();
    await run(changedDraft,old);await review();expect(hook.phase).toBe('uncertain');expect(hook.submitDisabled).toBe(true);expect(await run(changedDraft,old)).toBeNull();expect(writes(f)).toHaveLength(1);
  });
  it('review lock blocks double review and write, pending review busy',async()=>{
    let step=0;const slow=deferred<Response>(),f=bookingBackend(()=>response({}),()=>++step===1?response({subscriptions:[]}):slow.promise);await render();await run();
    let first!:Promise<Subscription|null>,second!:Promise<Subscription|null>;await act(async()=>{first=hook.review();second=hook.review();});
    expect(await second).toBeNull();expect(hook.phase).toBe('reviewing');expect(hook.busy).toBe(true);expect(await run()).toBeNull();expect(reads(f)).toHaveLength(2);expect(writes(f)).toHaveLength(1);
    await act(async()=>slow.resolve(response({subscriptions:[created]})));expect(await first).toEqual(created);expect(hook.busy).toBe(false);
  });
  it('retained idle run after unmount cannot send baseline read or write',async()=>{
    const f=bookingBackend();await render();const retained=hook.run;await render(null);expect(await retained(draft,family,teacher,pkg)).toBeNull();expect(f).not.toHaveBeenCalled();
  });
  it('unmount during preflight aborts and ignores late read, never sends POST',async()=>{
    const slow=deferred<Response>(),f=bookingBackend(undefined,()=>slow.promise);await render();
    let pending!:Promise<BookingResult|null>;await act(async()=>{pending=hook.run(draft,family,teacher,pkg);});
    const signal=reads(f)[0]![1]?.signal;expect(signal?.aborted).toBe(false);await render(null);expect(signal?.aborted).toBe(true);
    await act(async()=>slow.resolve(response({subscriptions:[]})));expect(await pending).toBeNull();expect(writes(f)).toHaveLength(0);
  });
  it('unmount during write aborts and ignores late success',async()=>{
    const slow=deferred<Response>(),f=bookingBackend(()=>slow.promise);await render();
    let pending!:Promise<BookingResult|null>;await act(async()=>{pending=hook.run(draft,family,teacher,pkg);});
    const signal=writes(f)[0]![1]?.signal;expect(signal?.aborted).toBe(false);await render(null);expect(signal?.aborted).toBe(true);
    await act(async()=>slow.resolve(response(ack)));expect(await pending).toBeNull();expect(writes(f)).toHaveLength(1);
  });
  it('unmount during review aborts and ignores late success',async()=>{
    let step=0;const slow=deferred<Response>(),f=bookingBackend(()=>response({}),()=>++step===1?response({subscriptions:[]}):slow.promise);await render();await run();
    let pending!:Promise<Subscription|null>;await act(async()=>{pending=hook.review();});const signal=reads(f)[1]![1]?.signal;expect(signal?.aborted).toBe(false);
    await render(null);expect(signal?.aborted).toBe(true);await act(async()=>slow.resolve(response({subscriptions:[created]})));expect(await pending).toBeNull();expect(writes(f)).toHaveLength(1);
  });
});
