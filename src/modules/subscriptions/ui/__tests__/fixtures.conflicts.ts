import { vi } from 'vitest';
import type { ConflictAction, ConflictSubscription, Lesson, LessonConflict } from '../types';
import { bookingNow, otherTeacher, oldSubscription } from './fixtures.booking';
import { lessonAt, response, side, stamp, urlPath } from './fixtures';
export const now=bookingNow,at='2026-12-03T10:00:00.000Z',makeupAt='2026-12-04T13:00:00.000Z',resolvedAt=now.toISOString();
export const context:ConflictSubscription={id:oldSubscription.id,family_id:oldSubscription.family_id,teacher_id:otherTeacher.id,status:'active'};
export const open:LessonConflict={id:'fictional-conflict',subscription_id:context.id,family_id:context.family_id,schedule_id:'fictional-schedule',local_date:'2026-12-03',teacher_id:oldSubscription.teacher_id,starts_at:at,duration_min:30,reason_key:'teacher_busy',status:'open',opened_at:stamp,resolution_key:null,resolved_lesson_id:null,resolved_at:null,updated_at:stamp,cairo:side(at,'2026-12-03T10:30:00.000Z')};
export const makeup:Extract<ConflictAction,{action:'makeup'}>={action:'makeup',starts_at:makeupAt},regenerate:Extract<ConflictAction,{action:'regenerate'}>={action:'regenerate'},dismiss:Extract<ConflictAction,{action:'dismiss'}>={action:'dismiss',note:''};
export const makeupLesson:Lesson={...lessonAt(makeupAt),id:'fictional-makeup',teacher_id:context.teacher_id,updated_at:resolvedAt};
export const regenLesson:Lesson={...lessonAt(at),id:'fictional-regenerated',teacher_id:context.teacher_id,schedule_id:open.schedule_id,local_date:open.local_date,updated_at:resolvedAt};
export const made:LessonConflict={...open,status:'resolved',resolution_key:'makeup',resolved_lesson_id:makeupLesson.id,resolved_at:resolvedAt,updated_at:resolvedAt};
export const regenerated:LessonConflict={...made,resolution_key:'regenerated',resolved_lesson_id:regenLesson.id};
export const dismissed:LessonConflict={...made,resolution_key:'dismissed',resolved_lesson_id:null};
export const cancelled:LessonConflict={...dismissed,status:'cancelled',resolution_key:'subscription_closed'};
export const privateNote='fictional-private-conflict-note';
export function conflictBackend(post:()=>Response|Promise<Response>=()=>response({conflict:dismissed}),lesson:()=>Response|Promise<Response>=()=>response({lessons:[makeupLesson]}),list:(status:string)=>Response|Promise<Response>=status=>response({conflicts:status==='open'?[open]:[]})){
  const f=vi.fn(async(url:string,init?:RequestInit)=>{const path=urlPath(url);if(init?.method==='POST')return post();if(path==='/api/lessons')return lesson();if(path==='/api/lesson-conflicts')return list(new URL(url,'https://fictional.test').searchParams.get('status')??'');if(path.startsWith('/api/subscriptions/'))return response({subscription:context});return response({},404);});
  vi.stubGlobal('fetch',f);return f;
}
export const posts=(f:ReturnType<typeof conflictBackend>)=>f.mock.calls.filter(c=>c[1]?.method==='POST');
export const reads=(f:ReturnType<typeof conflictBackend>)=>f.mock.calls.filter(c=>c[1]?.method==='GET');
