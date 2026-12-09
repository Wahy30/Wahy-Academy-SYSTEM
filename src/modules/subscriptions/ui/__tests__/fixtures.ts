import { vi } from 'vitest';
import { ROLE_GRANTS } from '../../../../contracts/permissions';
import type { Me, Role } from '../../../../web/api';
import { CAIRO_TZ, utcToZoned, zonedToUtc, weekdayOf } from '../../../../shared/time';
import { todayInCairo } from '../../../../web/format';
import type { Teacher } from '../../../teachers/ui/client';
import type { FamilyNames, Lesson, LessonLabels, LocalSide, Package, Subscription, SubscriptionLabels } from '../types';
export const me=(role:Role='owner',id='fictional-user'):Me=>({user:{id,name:'موظف تجريبي',username:'fictional',role,totp_enabled:true,mfa_required:false},permissions:Object.keys(ROLE_GRANTS[role])});
export const without=(actor:Me,p:string):Me=>({...actor,permissions:actor.permissions.filter(k=>k!==p)});
export const stamp='2026-11-25T09:00:00.000Z',day=todayInCairo(),start=zonedToUtc(day,'12:00',CAIRO_TZ).toISOString();
export function side(start:string,end:string,tz=CAIRO_TZ):LocalSide{const a=utcToZoned(new Date(start),tz),b=utcToZoned(new Date(end),tz);return {tz,date:a.date,weekday:a.weekday,start:a.time,end:b.time,end_date:b.date};}
export const own:Teacher={id:'fictional-teacher',user_id:'fictional-user',name:'مدرس تجريبي',gender:'male',subjects:[],languages:[],max_weekly_minutes:600,active:true,updated_at:stamp};
export const pkg:Package={id:'fictional-package',key:'m30_w2',lesson_minutes:30,lessons_per_week:2,active:true,prices:[{id:'fictional-price',currency:'USD',amount:12345,effective_from:day}]};
export const note='fictional-private-note-000000',phone='fictional-private-phone',family:FamilyNames={id:'fictional-family',assignee_id:'fictional-user',parent_name:'اسم أسرة تجريبي',children:[{id:'fictional-child',name:'اسم طفل تجريبي'}]};
export function lessonAt(at=start,tz:string|null='America/New_York'):Lesson{const end=new Date(Date.parse(at)+30*60_000).toISOString();return {id:'fictional-lesson',subscription_id:'fictional-subscription',family_id:family.id,teacher_id:own.id,schedule_id:null,local_date:null,starts_at:at,ends_at:end,duration_min:30,cairo:side(at,end),client:tz?side(at,end,tz):null,status:'scheduled',changed_by_party:null,rescheduled_to_id:null,makeup_of_id:null,updated_at:stamp};}
export const lesson=lessonAt(),schedule={id:'fictional-schedule',weekday:weekdayOf(day),start_local:'12:00',tz:CAIRO_TZ,next:{starts_at:start,local:lesson.cairo,cairo:lesson.cairo}};
export const sub:Subscription={reference:'SUB/2026/00001',id:lesson.subscription_id,child_id:family.children[0]!.id,family_id:family.id,teacher_id:own.id,package:{id:pkg.id,key:pkg.key,lesson_minutes:30,lessons_per_week:2},source:'manual',status:'active',start_date:day,end_date:null,paused_at:null,pause_return_date:null,pause_reservation_state:null,pause_hold_until:null,pause_warning_on:null,pause_released_on:null,stop_reason_key:null,replaces_subscription_id:null,schedule_tz:CAIRO_TZ,lessons_generated_until:null,schedules:[schedule],created_at:stamp,updated_at:stamp,agreed_amount:67890,currency:'USD',price_list_id:'fictional-price-old',stop_note:note,pause_note:note};
export const label=(key:string,label:string)=>({key,label,default_label:label,customized:true});
export const subLabels:SubscriptionLabels={packages:[label(pkg.key,'باقة تجريبية مخصصة')],subscription_statuses:[label('active','اشتراك نشط مخصص'),label('paused','اشتراك موقوف مؤقتًا'),label('stopped','اشتراك موقوف')],stop_reasons:[label('other','سبب تجريبي')]};
export const lessonLabels:LessonLabels={lesson_statuses:[label('scheduled','حصة مجدولة مخصصة')],changed_by_parties:[label('family','طرف تجريبي')]};
export const response=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status});
export const sig=new AbortController().signal;
export function transport(data:unknown){const f=vi.fn(async(_url:string,_init?:RequestInit)=>response(data));vi.stubGlobal('fetch',f);return f;}
export function deferred<T>(){let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return {promise,resolve};}
export function urlPath(url:string){return new URL(url,'https://fictional.test').pathname;}
export function fakeBackend(url:string,override?:{subscriptions?:unknown[];lessons?:unknown[];family?:FamilyNames;subscription?:Subscription}):Response{
  const p=urlPath(url);
  if(p.startsWith('/api/settings/labels/'))return response({labels:({...subLabels,...lessonLabels} as Record<string,unknown>)[p.split('/').at(-1)??'']??[]});
  if(p==='/api/teachers/me')return response({teacher:own,availability:[]});
  if(p==='/api/subscriptions/packages')return response({packages:[pkg]});
  if(p==='/api/subscriptions')return response({subscriptions:override?.subscriptions??[sub]});
  if(p==='/api/subscriptions/'+sub.id)return response({subscription:override?.subscription??sub});
  if(p==='/api/lessons')return response({lessons:override?.lessons??[{...lesson,note,parent_name:family.parent_name,phone}]});
  // م٤: الحصة بسجل في المسار — الرابط المباشر بيقرا `GET /api/lessons/<id>` (نفس صف القايمة أو 404).
  const one=/^\/api\/lessons\/([^/]+)$/.exec(p);
  if(one){const all=(override?.lessons??[{...lesson,note,parent_name:family.parent_name,phone}]) as {id:string}[];const row=all.find(r=>r.id===decodeURIComponent(one[1]!));return row?response({lesson:row}):response({error:{code:'not_found',message:note}},404);}
  if(p==='/api/families/'+family.id)return response({family:{...(override?.family??family),primary_phone:phone,notes:note},children:(override?.family??family).children,contacts:[{phone_e164:phone}]});
  return response({error:{code:'not_found',message:note}},404);
}
