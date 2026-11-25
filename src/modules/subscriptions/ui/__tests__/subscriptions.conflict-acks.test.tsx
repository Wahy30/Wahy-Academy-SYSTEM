import { afterEach, describe, expect, it, vi } from 'vitest';
import * as apiModule from '../../../../web/api';
import { writeConflict, reviewConflict } from '../client';
import { conflictRequest } from '../validation';
import type { ConflictAction, Lesson, LessonConflict } from '../types';
import { me, sig, response, transport } from './fixtures';
import { otherTeacher } from './fixtures.booking';
import { now, open, context, at, makeupAt, makeup, regenerate, dismiss, made, regenerated, dismissed, cancelled, makeupLesson, regenLesson, privateNote, conflictBackend, posts, reads } from './fixtures.conflicts';
const actor=me(),bad={status:500,code:'internal'};
const write=(a:ConflictAction,c=open)=>writeConflict(actor,c,a,sig,context,[otherTeacher],now);
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
describe('conflict ACK and actual lesson verification',()=>{
  it('dismiss exact version/action/note body and no secondary lesson read',async()=>{
    const f=conflictBackend(()=>response({conflict:{...dismissed,note:privateNote,amount:123}}));
    expect(await write({...dismiss,note:'  fictional note  '})).toEqual({conflict:dismissed,lesson:null});
    expect(posts(f)).toHaveLength(1);expect(reads(f)).toHaveLength(0);
    expect(posts(f)[0]![0]).toBe('/api/lesson-conflicts/'+open.id+'/resolve');
    expect(JSON.parse(String(posts(f)[0]![1]?.body))).toStrictEqual({expected_updated_at:open.updated_at,action:'dismiss',note:'fictional note'});
  });
  it('makeup defaults to subscription teacher, not conflict teacher; verifies exact Cairo day and lesson',async()=>{
    const f=conflictBackend(()=>response({conflict:made}));
    expect(context.teacher_id).not.toBe(open.teacher_id);expect(await write(makeup)).toEqual({conflict:made,lesson:makeupLesson});
    expect(JSON.parse(String(posts(f)[0]![1]?.body))).toStrictEqual({expected_updated_at:open.updated_at,action:'makeup',starts_at:makeupAt});
    expect(reads(f)).toHaveLength(1);const url=new URL(reads(f)[0]![0],'https://fictional.test');
    expect(url.pathname).toBe('/api/lessons');expect(Object.fromEntries(url.searchParams)).toEqual({subscription_id:open.subscription_id,from:'2026-12-04',to:'2026-12-05',limit:'200'});
  });
  it('makeup with explicit valid teacher uses requested teacher rather than default',async()=>{
    const teacher={...otherTeacher,id:'fictional-substitute'},lesson={...makeupLesson,teacher_id:teacher.id};
    const f=conflictBackend(()=>response({conflict:made}),()=>response({lessons:[lesson]}));
    expect(await writeConflict(actor,open,{...makeup,teacher_id:teacher.id},sig,context,[teacher],now)).toEqual({conflict:made,lesson});
    expect(JSON.parse(String(posts(f)[0]![1]?.body))).toStrictEqual({expected_updated_at:open.updated_at,action:'makeup',starts_at:makeupAt,teacher_id:teacher.id});
  });
  it('regenerate has no inputs and verifies original date, schedule and default teacher',async()=>{
    const f=conflictBackend(()=>response({conflict:regenerated}),()=>response({lessons:[regenLesson]}));
    expect(await write(regenerate)).toEqual({conflict:regenerated,lesson:regenLesson});
    expect(JSON.parse(String(posts(f)[0]![1]?.body))).toStrictEqual({expected_updated_at:open.updated_at,action:'regenerate'});
    const url=new URL(reads(f)[0]![0],'https://fictional.test');expect(url.searchParams.get('from')).toBe('2026-12-03');expect(url.searchParams.get('to')).toBe('2026-12-04');
  });
  const mismatch:readonly [string,Partial<LessonConflict>][]=[['id',{id:'fictional-other'}],['subscription',{subscription_id:'fictional-other'}],['family',{family_id:'fictional-other'}],['schedule',{schedule_id:'fictional-other'}],['local date',{local_date:'2026-12-05'}],['teacher',{teacher_id:context.teacher_id}],['original time',{starts_at:makeupAt}],['duration',{duration_min:45}],['reason',{reason_key:'child_busy'}],['opened at',{opened_at:now.toISOString()}],['status',{status:'open'}],['key',{resolution_key:'regenerated'}],['version',{updated_at:open.updated_at,resolved_at:open.updated_at}],['resolution timestamp missing',{resolved_at:null}],['resolution timestamp wrong',{resolved_at:open.updated_at}],['lesson unexpectedly present',{resolved_lesson_id:makeupLesson.id}]];
  it.each(mismatch)('dismiss ACK rejects wrong %s with no follow-up read',async(_name,patch)=>{
    const f=conflictBackend(()=>response({conflict:{...dismissed,...patch}}));await expect(write(dismiss)).rejects.toMatchObject(bad);expect(posts(f)).toHaveLength(1);expect(reads(f)).toHaveLength(0);
  });
  it.each([[makeup,made],[regenerate,regenerated]] as const)('%j requires resulting lesson ID',async(a,ack)=>{
    const f=conflictBackend(()=>response({conflict:{...ack,resolved_lesson_id:null}}));await expect(write(a)).rejects.toMatchObject(bad);expect(reads(f)).toHaveLength(0);
  });
  it.each([[makeup,made,'regenerated'],[regenerate,regenerated,'makeup']] as const)('resolution key must match %j',async(a,ack,key)=>{
    conflictBackend(()=>response({conflict:{...ack,resolution_key:key}}));await expect(write(a)).rejects.toMatchObject(bad);
  });
  const lessonMismatch:readonly [string,Partial<Lesson>][]=[['id',{id:'fictional-wrong-lesson'}],['subscription',{subscription_id:'fictional-other'}],['family',{family_id:'fictional-other'}],['teacher',{teacher_id:open.teacher_id}],['time',{starts_at:'2026-12-04T14:00:00.000Z',ends_at:'2026-12-04T14:30:00.000Z'}],['duration',{duration_min:45,ends_at:'2026-12-04T13:45:00.000Z'}],['status',{status:'held'}],['schedule',{schedule_id:open.schedule_id}],['local date',{local_date:open.local_date}]];
  it.each(lessonMismatch)('makeup reread rejects incorrect %s',async(_name,patch)=>{
    const f=conflictBackend(()=>response({conflict:made}),()=>response({lessons:[{...makeupLesson,...patch}]}));await expect(write(makeup)).rejects.toMatchObject(bad);expect(reads(f)).toHaveLength(1);
  });
  it.each([{schedule_id:'fictional-wrong'},{local_date:'2026-12-05'},{teacher_id:open.teacher_id}] as const)('regenerate reread rejects %j',async patch=>{
    conflictBackend(()=>response({conflict:regenerated}),()=>response({lessons:[{...regenLesson,...patch}]}));await expect(write(regenerate)).rejects.toMatchObject(bad);
  });
  it('missing result cannot be treated as success',async()=>{
    conflictBackend(()=>response({conflict:made}),()=>response({lessons:[]}));await expect(write(makeup)).rejects.toMatchObject(bad);
  });
  it('incomplete lesson list cannot establish verified result',async()=>{
    conflictBackend(()=>response({conflict:made}),()=>response({lessons:[makeupLesson,...Array.from({length:199},(_,i)=>({...makeupLesson,id:'fictional-lesson-'+i}))]}));await expect(write(makeup)).rejects.toMatchObject(bad);
  });
  it('secondary GET rejection after successful POST is uncertain, not a known write rejection',async()=>{
    conflictBackend(()=>response({conflict:made}),()=>response({error:{code:'not_found'}},404));await expect(write(makeup)).rejects.toMatchObject(bad);
  });
  it('non-record ACK from lower API boundary rejected as malformed, not TypeError',async()=>{
    const lower=vi.spyOn(apiModule,'api').mockResolvedValue(null);
    await expect(write(dismiss)).rejects.toMatchObject(bad);expect(lower).toHaveBeenCalledTimes(1);
  });
  it('malformed ACK rejected',async()=>{transport({});await expect(write(dismiss)).rejects.toMatchObject(bad);});
  it('URL encodes conflict id independently of returned DTO identity',async()=>{
    const c={...open,id:'a/b?c'},f=conflictBackend(()=>response({conflict:{...dismissed,id:c.id}}));
    await write(dismiss,c);expect(posts(f)[0]![0]).toBe('/api/lesson-conflicts/a%2Fb%3Fc/resolve');
  });
});
describe('read-only conflict review across all status lists',()=>{
  const intent=conflictRequest(open,makeup,context,[],now)!.intent,dismissIntent=conflictRequest(open,dismiss,undefined,[],now)!.intent;
  it('finds resolved makeup then verifies actual lesson',async()=>{
    const f=conflictBackend(undefined,undefined,s=>response({conflicts:s==='resolved'?[made]:[]}));
    expect(await reviewConflict(actor,open,intent,sig)).toEqual({match:{conflict:made,lesson:makeupLesson},unchanged:false});expect(posts(f)).toHaveLength(0);expect(reads(f)).toHaveLength(4);
    const lists=reads(f).slice(0,3).map(([url])=>new URL(url,'https://fictional.test'));expect(lists.map(u=>u.searchParams.get('status'))).toEqual(['open','resolved','cancelled']);expect(lists.every(u=>u.searchParams.get('subscription_id')===open.subscription_id)).toBe(true);
  });
  it('unchanged exact open row enables review result but not a POST',async()=>{
    const f=conflictBackend();expect(await reviewConflict(actor,open,intent,sig)).toEqual({match:null,unchanged:true});expect(posts(f)).toHaveLength(0);expect(reads(f)).toHaveLength(3);
  });
  it.each([{updated_at:now.toISOString()},{resolution_key:'dismissed'},{resolved_lesson_id:makeupLesson.id},{resolved_at:now.toISOString()},{teacher_id:context.teacher_id}] as const)('open but changed row %j is not unchanged',async patch=>{
    conflictBackend(undefined,undefined,s=>response({conflicts:s==='open'?[{...open,...patch}]:[]}));expect(await reviewConflict(actor,open,intent,sig)).toEqual({match:null,unchanged:false});
  });
  it('missing original row not proof of success',async()=>{conflictBackend(undefined,undefined,()=>response({conflicts:[]}));expect(await reviewConflict(actor,open,intent,sig)).toEqual({match:null,unchanged:false});});
  it('ambiguous across status lists not proof',async()=>{
    conflictBackend(undefined,undefined,s=>response({conflicts:s==='resolved'?[made]:s==='open'?[open]:[]}));expect(await reviewConflict(actor,open,intent,sig)).toEqual({match:null,unchanged:false});
  });
  it('cancelled row is not successful dismissal',async()=>{
    conflictBackend(undefined,undefined,s=>response({conflicts:s==='cancelled'?[cancelled]:[]}));expect(await reviewConflict(actor,open,dismissIntent,sig)).toEqual({match:null,unchanged:false});
  });
  it('capped list cannot prove unchanged or successful resolution',async()=>{
    conflictBackend(undefined,undefined,s=>response({conflicts:s==='open'?[open,...Array.from({length:199},(_,i)=>({...open,id:'fictional-conflict-'+i}))]:[]}));expect(await reviewConflict(actor,open,intent,sig)).toEqual({match:null,unchanged:false});
  });
  it('matching conflict ACK but wrong resulting lesson does not verify',async()=>{
    conflictBackend(undefined,()=>response({lessons:[{...makeupLesson,teacher_id:open.teacher_id}]}),s=>response({conflicts:s==='resolved'?[made]:[]}));expect(await reviewConflict(actor,open,intent,sig)).toEqual({match:null,unchanged:false});
  });
  it('successful dismissal review does not request lessons',async()=>{
    const f=conflictBackend(undefined,undefined,s=>response({conflicts:s==='resolved'?[dismissed]:[]}));expect(await reviewConflict(actor,open,dismissIntent,sig)).toEqual({match:{conflict:dismissed,lesson:null},unchanged:false});expect(reads(f)).toHaveLength(3);
  });
});
