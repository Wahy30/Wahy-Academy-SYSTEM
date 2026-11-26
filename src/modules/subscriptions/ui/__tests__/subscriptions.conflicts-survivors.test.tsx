import { afterEach, describe, expect, it, vi } from 'vitest';
import * as access from '../../../../web/access';
import * as apiModule from '../../../../web/api';
import { canResolveConflict, conflictSubscription, listConflicts, readConflicts, reviewConflict, writeConflict } from '../client';
import { conflictRequest, defaultConflicts, validBookingTeacher } from '../validation';
import type { ConflictAction, LessonConflict } from '../types';
import { me, sig, transport, response, without } from './fixtures';
import { otherTeacher } from './fixtures.booking';
import { now, open, context, makeup, regenerate, dismiss, made, regenerated, dismissed, makeupLesson, regenLesson, conflictBackend, posts, reads } from './fixtures.conflicts';

const actor=me(),q=defaultConflicts(),denied={status:403,code:'forbidden'},invalid={status:400,code:'validation'},bad={status:500,code:'internal'};
const dismissIntent=conflictRequest(open,dismiss,undefined,[],now)!.intent;
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
describe('conflict survivor guards: isolate permission boundary, envelope and reconciliation',()=>{
  it.each(['teacher','marketing'] as const)('S01/S02 %s denied even if lower permission boundary grants ALL subscription read',async role=>{
    // The current role matrix already excludes these roles from ALL read. Simulate a future
    // scope expansion at the lower boundary to exercise the independent explicit role allowlist.
    const user=me(role),granted={...user,permissions:[...user.permissions,'subscriptions.read']},original=access.permissionScope;
    const scope=vi.spyOn(access,'permissionScope').mockImplementation((m,p)=>p==='subscriptions.read'?'all':original(m,p));
    const f=transport({conflicts:[open]});
    expect(access.permissionScope(granted,'subscriptions.read')).toBe('all');
    expect(readConflicts(granted)).toBe(false);
    await expect(listConflicts(granted,q,sig)).rejects.toMatchObject(denied);
    expect(scope).toHaveBeenCalledWith(granted,'subscriptions.read');expect(f).not.toHaveBeenCalled();
  });
  it.each(['teacher','marketing'] as const)('S03 %s denied resolution even if lower policy grants both ALL read and write',async role=>{
    // With the real current role matrix this is redundant, but independently test the UI policy
    // against a simulated expansion of the underlying permission boundary.
    const user=me(role),granted={...user,permissions:[...user.permissions,'subscriptions.read','subscriptions.write']},original=access.permissionScope;
    vi.spyOn(access,'permissionScope').mockImplementation((m,p)=>p==='subscriptions.read'||p==='subscriptions.write'?'all':original(m,p));
    expect(access.permissionScope(granted,'subscriptions.read')).toBe('all');expect(access.permissionScope(granted,'subscriptions.write')).toBe('all');
    expect(canResolveConflict(granted,open)).toBe(false);
    const f=transport({conflict:dismissed});await expect(writeConflict(granted,open,dismiss,sig,undefined,[],now)).rejects.toMatchObject(denied);expect(f).not.toHaveBeenCalled();
  });
  it.each(['','   '])('S04 blank subscription id %j rejected before GET',async subscription_id=>{
    const f=transport({subscription:{...context,id:subscription_id}});
    await expect(conflictSubscription(actor,{...open,subscription_id},sig)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();
  });
  it.each([['null',null],['array',[]],['string','fictional envelope']] as const)('S05 lower API returned %s: malformed HttpError rather than TypeError',async(_label,value)=>{
    // api normally converts JSON null to RequestError; bypass only that lower boundary.
    const lower=vi.spyOn(apiModule,'api').mockResolvedValue(value);
    await expect(conflictSubscription(actor,open,sig)).rejects.toMatchObject(bad);
    expect(lower).toHaveBeenCalledTimes(1);expect(lower).toHaveBeenCalledWith('GET','/subscriptions/'+open.subscription_id,undefined,sig);
  });
  it('S05 non-record array with otherwise valid subscription property still rejected',async()=>{
    const lower=vi.spyOn(apiModule,'api').mockResolvedValue(Object.assign([],{subscription:context}));
    await expect(conflictSubscription(actor,open,sig)).rejects.toMatchObject(bad);expect(lower).toHaveBeenCalledTimes(1);
  });
  it('S06 selects resolved lesson by id even when another valid lesson sorts first',async()=>{
    const first={...makeupLesson,id:'aaa-fictional-other-lesson'},last={...makeupLesson,id:'zzz-fictional-other-lesson'};
    const f=conflictBackend(()=>response({conflict:made}),()=>response({lessons:[last,first,makeupLesson]}));
    expect(await writeConflict(actor,open,makeup,sig,context,[],now)).toEqual({conflict:made,lesson:makeupLesson});
    expect(posts(f)).toHaveLength(1);expect(reads(f)).toHaveLength(1);
  });
  it('S06 absence of resolved id despite other well-formed lessons is malformed',async()=>{
    const first={...makeupLesson,id:'aaa-fictional-other-lesson'},last={...makeupLesson,id:'zzz-fictional-other-lesson'};
    const f=conflictBackend(()=>response({conflict:made}),()=>response({lessons:[first,last]}));
    await expect(writeConflict(actor,open,makeup,sig,context,[],now)).rejects.toMatchObject(bad);expect(posts(f)).toHaveLength(1);expect(reads(f)).toHaveLength(1);
  });
  it('S08 regenerate ignores an injected teacher_id even with no teachers.read grant',async()=>{
    const user=without(actor,'teachers.read'),injected={...regenerate,teacher_id:'fictional-injected-teacher'};
    const f=conflictBackend(()=>response({conflict:regenerated}),()=>response({lessons:[regenLesson]}));
    expect(await writeConflict(user,open,injected,sig,context,[],now)).toEqual({conflict:regenerated,lesson:regenLesson});
    expect(JSON.parse(String(posts(f)[0]![1]?.body))).toStrictEqual({expected_updated_at:open.updated_at,action:'regenerate'});expect(reads(f)).toHaveLength(1);
  });
  it('S08 dismiss likewise ignores an injected teacher_id without teacher permission',async()=>{
    const user=without(actor,'teachers.read'),injected={...dismiss,teacher_id:'fictional-injected-teacher'},f=conflictBackend();
    expect(await writeConflict(user,open,injected,sig,undefined,[],now)).toEqual({conflict:dismissed,lesson:null});
    expect(JSON.parse(String(posts(f)[0]![1]?.body))).toStrictEqual({expected_updated_at:open.updated_at,action:'dismiss',note:null});
  });
  it.each([['read-only sales',me('sales'),open],['resolved conflict',actor,dismissed]] as const)('S09 review denies %s before any GET',async(_label,user,row)=>{
    const f=conflictBackend();await expect(reviewConflict(user,row,dismissIntent,sig)).rejects.toMatchObject(denied);expect(f).not.toHaveBeenCalled();
  });
  it('S10 review selects only original id even with other conflicts in same subscription and across statuses',async()=>{
    const unrelatedOpen={...open,id:'fictional-other-open'},unrelatedResolved={...dismissed,id:'fictional-other-resolved'};
    const f=conflictBackend(undefined,undefined,status=>response({conflicts:status==='open'?[unrelatedOpen]:status==='resolved'?[unrelatedResolved,dismissed]:[]}));
    expect(await reviewConflict(actor,open,dismissIntent,sig)).toEqual({match:{conflict:dismissed,lesson:null},unchanged:false});
    expect(posts(f)).toHaveLength(0);expect(reads(f)).toHaveLength(3);
  });
  it('S10 unrelated same-subscription conflict does not prove original unchanged',async()=>{
    const f=conflictBackend(undefined,undefined,status=>response({conflicts:status==='open'?[{...open,id:'fictional-other-open'}]:[]}));
    expect(await reviewConflict(actor,open,dismissIntent,sig)).toEqual({match:null,unchanged:false});
    expect(posts(f)).toHaveLength(0);expect(reads(f)).toHaveLength(3);
  });
  it('S11 status-only change to resolved is not unchanged even when all version and resolution fields equal',async()=>{
    const current:LessonConflict={...open,status:'resolved'},f=conflictBackend(undefined,undefined,status=>response({conflicts:status==='resolved'?[current]:[]}));
    expect(await reviewConflict(actor,open,dismissIntent,sig)).toEqual({match:null,unchanged:false});
    expect(posts(f)).toHaveLength(0);expect(reads(f)).toHaveLength(3);
  });
});
describe('conflict survivor guards: action and teacher identity independent of other validation',()=>{
  it.each(['delete','',undefined])('S12 unknown action %j with otherwise valid makeup fields is rejected before POST',async action=>{
    const injected={...makeup,action} as unknown as ConflictAction,f=transport({conflict:made});
    expect(conflictRequest(open,injected,context,[otherTeacher],now)).toBeNull();
    await expect(writeConflict(actor,open,injected,sig,context,[otherTeacher],now)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();
  });
  it.each(['','   '])('S13 blank teacher id %j rejected even if lower teacher boundary supplies matching active linked profile',async teacher_id=>{
    // validBookingTeacher checks active/user_id, not the ID. The ordinary directory parser
    // rejects blank IDs earlier; directly supply a matching malformed profile to isolate this guard.
    const teacher={...otherTeacher,id:teacher_id},a={...makeup,teacher_id},f=transport({conflict:made});
    expect(validBookingTeacher(teacher)).toBe(true);
    expect(conflictRequest(open,a,context,[teacher],now)).toBeNull();
    await expect(writeConflict(actor,open,a,sig,context,[teacher],now)).rejects.toMatchObject(invalid);expect(f).not.toHaveBeenCalled();
  });
});
