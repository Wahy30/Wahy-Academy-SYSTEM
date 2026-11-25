import { afterEach, describe, expect, it, vi } from 'vitest';
import { RequestError } from '../../../../web/api';
import { reviewLesson, reviewLessonWrite, UnverifiedLessonWrite, writeLesson } from '../client';
import { lessonIntent } from '../validation';
import type { Lesson, LessonAction } from '../types';
import { lessonAt, me, note, own, response, sig, transport, urlPath } from './fixtures';
const now=new Date('2026-12-01T12:00:00.000Z'),version=now.toISOString();
const past=lessonAt('2026-11-30T12:00:00.000Z'),future=lessonAt('2026-12-02T12:00:00.000Z'),at='2026-12-03T12:00:00.000Z';
const teacher='fictional-replacement-teacher';
const attendance:LessonAction={kind:'attendance',status:'held',note:'fictional test note'};
const substitute:LessonAction={kind:'substitute',teacher_id:teacher};
const cancel:LessonAction={kind:'cancel',changed_by_party:'family',note:'fictional test note'};
const reschedule:Extract<LessonAction,{kind:'reschedule'}>={kind:'reschedule',changed_by_party:'academy',starts_at:at,teacher_id:teacher,note:'fictional test note'};
const held:Lesson={...past,status:'held',updated_at:version},substituted:Lesson={...future,teacher_id:teacher,updated_at:version},cancelled:Lesson={...past,status:'cancelled',changed_by_party:'family',updated_at:version};
const replacement:Lesson={...lessonAt(at),id:'fictional-new-lesson',teacher_id:teacher,updated_at:version};
const old:Lesson={...past,status:'rescheduled',changed_by_party:'academy',rescheduled_to_id:replacement.id,updated_at:version};
const malformed={status:500,code:'internal'};
function duration(row:Lesson):Partial<Lesson>{return {duration_min:45,ends_at:new Date(Date.parse(row.starts_at)+45*60_000).toISOString()};}
function shifted(row:Lesson):Partial<Lesson>{const r=lessonAt(new Date(Date.parse(row.starts_at)+60*60_000).toISOString());return {starts_at:r.starts_at,ends_at:r.ends_at,cairo:r.cairo,client:r.client};}
function mockReschedule(ack:unknown= replacement,rows:unknown[]=[old],readStatus=200){
  const f=vi.fn(async(url:string,init?:RequestInit)=>init?.method==='POST'?response({lesson:ack}):response(readStatus===200?{lessons:rows}:{error:{code:'forbidden',message:note}},readStatus));vi.stubGlobal('fetch',f);return f;
}
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
describe('lesson action acknowledgement, independent semantic mismatches',()=>{
  it.each([['attendance',past,attendance,held],['substitute',future,substitute,substituted],['cancel',past,cancel,cancelled]] as const)('%s returns only parsed DTO and sends exact versioned payload',async(_kind,row,a,ack)=>{
    const f=transport({lesson:{...ack,note,amount:12345,currency:'USD'}});
    const result=await writeLesson(me(),row,null,a,sig,now);
    expect(result).toEqual({lesson:ack});expect(f).toHaveBeenCalledTimes(1);
    const [url,init]=f.mock.calls[0]!;expect(url).toBe('/api/lessons/'+row.id+'/'+a.kind);expect(init?.method).toBe('POST');
    const body=JSON.parse(String(init?.body));
    const expected=a.kind==='attendance'?{status:'held',note:'fictional test note'}:a.kind==='substitute'?{teacher_id:teacher}:{changed_by_party:'family',note:'fictional test note'};
    expect(body).toEqual({expected_updated_at:row.updated_at,...expected});expect(url).not.toContain('note');
  });
  const sameMismatch:readonly [string,Partial<Lesson>][]=[
    ['id',{id:'fictional-wrong-id'}],['subscription',{subscription_id:'fictional-other-subscription'}],['family',{family_id:'fictional-other-family'}],
    ['teacher',{teacher_id:'fictional-other-teacher'}],['status',{status:'student_absent'}],['start',shifted(held)],['duration',duration(held)],
    ['party',{changed_by_party:'academy'}],['version_equal',{updated_at:past.updated_at}],['version_older',{updated_at:'2026-11-24T09:00:00.000Z'}]
  ];
  it.each(sameMismatch)('attendance rejects otherwise valid ack with mismatching %s',async(_field,patch)=>{
    const f=transport({lesson:{...held,...patch}});await expect(writeLesson(me(),past,null,attendance,sig,now)).rejects.toMatchObject(malformed);expect(f).toHaveBeenCalledTimes(1);
  });
  it.each([['status',{status:'held'}],['teacher',{teacher_id:future.teacher_id}],['party',{changed_by_party:'family'}]] as const)('substitute rejects mismatching %s',async(_field,patch)=>{
    transport({lesson:{...substituted,...patch}});await expect(writeLesson(me(),future,null,substitute,sig,now)).rejects.toMatchObject(malformed);
  });
  it.each([['status',{status:'held'}],['party',{changed_by_party:'teacher'}],['teacher',{teacher_id:teacher}]] as const)('cancel rejects mismatching %s',async(_field,patch)=>{
    transport({lesson:{...cancelled,...patch}});await expect(writeLesson(me(),past,null,cancel,sig,now)).rejects.toMatchObject(malformed);
  });
  it.each([{}, {lesson:null},{lesson:{...held,status:'unknown'}}])('rejects malformed write envelope %j',async data=>{
    transport(data);await expect(writeLesson(me(),past,null,attendance,sig,now)).rejects.toMatchObject(malformed);
  });
  it('null HTTP response body is an uncertain transport result',async()=>{transport(null);await expect(writeLesson(me(),past,null,attendance,sig,now)).rejects.toBeInstanceOf(RequestError);});
  const replacementMismatch:readonly [string,Partial<Lesson>][]=[
    ['id_same_as_old',{id:past.id}],['subscription',{subscription_id:'fictional-other-subscription'}],['family',{family_id:'fictional-other-family'}],['teacher',{teacher_id:past.teacher_id}],
    ['status',{status:'cancelled'}],['start',shifted(replacement)],['duration',duration(replacement)],['party',{changed_by_party:'academy'}],['version_equal',{updated_at:past.updated_at}]
  ];
  it.each(replacementMismatch)('reschedule rejects otherwise valid new ack with mismatching %s before verification',async(_field,patch)=>{
    const f=mockReschedule({...replacement,...patch});await expect(writeLesson(me(),past,null,reschedule,sig,now)).rejects.toMatchObject(malformed);expect(f).toHaveBeenCalledTimes(1);
  });
  it('reschedule verifies old linkage with a bounded read of the original Cairo day',async()=>{
    const f=mockReschedule({...replacement,note},[{...old,note}]);
    expect(await writeLesson(me(),past,null,reschedule,sig,now)).toEqual({lesson:old,replacement});
    expect(f).toHaveBeenCalledTimes(2);const [post,init]=f.mock.calls[0]!;
    expect(post).toBe('/api/lessons/'+past.id+'/reschedule');
    expect(JSON.parse(String(init?.body))).toEqual({expected_updated_at:past.updated_at,changed_by_party:'academy',starts_at:at,teacher_id:teacher,note:'fictional test note'});
    const [read,readInit]=f.mock.calls[1]!,url=new URL(read,'https://fictional.test');
    expect(url.pathname).toBe('/api/lessons');expect(Object.fromEntries(url.searchParams)).toEqual({from:past.cairo.date,to:'2026-12-01',limit:'200',subscription_id:past.subscription_id});
    expect(readInit?.method).toBe('GET');expect(readInit?.body).toBeUndefined();
  });
  it('reschedule without explicit teacher preserves current teacher and omits teacher_id',async()=>{
    const a={...reschedule,teacher_id:undefined},ack={...replacement,teacher_id:past.teacher_id};
    const f=mockReschedule(ack);expect((await writeLesson(me(),past,null,a,sig,now)).replacement).toEqual(ack);
    expect(JSON.parse(String(f.mock.calls[0]![1]?.body))).not.toHaveProperty('teacher_id');
  });
  it.each([['status',{status:'scheduled'}],['party',{changed_by_party:'family'}],['link',{rescheduled_to_id:'fictional-wrong-link'}],['teacher',{teacher_id:teacher}],['duration',duration(old)],['version',{updated_at:past.updated_at}]] as const)('reschedule stays uncertain when old read mismatches %s',async(_field,patch)=>{
    const f=mockReschedule(replacement,[{...old,...patch}]);await expect(writeLesson(me(),past,null,reschedule,sig,now)).rejects.toMatchObject({replacementId:replacement.id});expect(f).toHaveBeenCalledTimes(2);
  });
  it('reschedule stays uncertain when original row missing',async()=>{
    const f=mockReschedule(replacement,[]);await expect(writeLesson(me(),past,null,reschedule,sig,now)).rejects.toBeInstanceOf(UnverifiedLessonWrite);expect(f).toHaveBeenCalledTimes(2);
  });
  it('reschedule read 4xx after successful POST is uncertain, not a retryable HttpError',async()=>{
    const f=mockReschedule(replacement,[],403);await expect(writeLesson(me(),past,null,reschedule,sig,now)).rejects.toBeInstanceOf(UnverifiedLessonWrite);expect(f).toHaveBeenCalledTimes(2);
  });
  it('review rejects old row from wrong family',async()=>{
    transport({lessons:[{...past,family_id:'fictional-other-family'}]});await expect(reviewLesson(me(),past,null,sig)).rejects.toMatchObject(malformed);
  });
  it('review rejects version older than shown',async()=>{
    transport({lessons:[{...past,updated_at:'2026-11-24T09:00:00.000Z'}]});await expect(reviewLesson(me(),past,null,sig)).rejects.toMatchObject(malformed);
  });
  it('explicit review does not accept a link different from the acknowledged replacement id',async()=>{
    const f=transport({lessons:[{...old,rescheduled_to_id:'fictional-other-new-id'}]});
    await expect(reviewLessonWrite(me(),past,null,lessonIntent(reschedule),sig,replacement.id)).rejects.toMatchObject(malformed);expect(f).toHaveBeenCalledTimes(1);
  });
  it.each([['missing_link',null],['self_link',past.id]] as const)('explicit review rejects %s before reading new day',async(_field,id)=>{
    const f=transport({lessons:[{...old,rescheduled_to_id:id}]});await expect(reviewLessonWrite(me(),past,null,lessonIntent(reschedule),sig)).rejects.toMatchObject(malformed);expect(f).toHaveBeenCalledTimes(1);
  });
  it('explicit review verifies the new row from the requested Cairo day, never writes',async()=>{
    const f=vi.fn(async(url:string)=>response({lessons:new URL(url,'https://fictional.test').searchParams.get('from')===past.cairo.date?[old]:[replacement]}));vi.stubGlobal('fetch',f);
    expect(await reviewLessonWrite(me(),past,null,lessonIntent(reschedule),sig,replacement.id)).toEqual({lesson:old,replacement});expect(f).toHaveBeenCalledTimes(2);
    expect(f.mock.calls.every(([url])=>urlPath(url)==='/api/lessons')).toBe(true);
  });
  it('explicit review rejects missing replacement row even with verified old link',async()=>{
    const f=vi.fn(async(url:string)=>response({lessons:new URL(url,'https://fictional.test').searchParams.get('from')===past.cairo.date?[old]:[]}));vi.stubGlobal('fetch',f);
    await expect(reviewLessonWrite(me(),past,null,lessonIntent(reschedule),sig,replacement.id)).rejects.toMatchObject(malformed);expect(f).toHaveBeenCalledTimes(2);
  });
  it('teacher attendance ack preserves actual assigned teacher and discards note',async()=>{
    transport({lesson:{...held,note}});expect(await writeLesson(me('teacher'),past,own,attendance,sig,now)).toEqual({lesson:held});
  });
});
