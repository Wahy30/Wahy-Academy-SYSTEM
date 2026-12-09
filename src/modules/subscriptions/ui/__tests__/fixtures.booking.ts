import { vi } from 'vitest';
import { CAIRO_TZ } from '../../../../shared/time';
import type { BookingCapacity, BookingDraft, BookingFamily, BookingSlot, Package, Schedule, Subscription } from '../types';
import { family, lessonAt, own, pkg, response, stamp, sub, urlPath } from './fixtures';
export const bookingNow=new Date('2026-12-01T12:00:00.000Z'),bookingDay='2026-12-01';
export const bookingFamilyFixture:BookingFamily={...family,timezone:CAIRO_TZ,stage_key:'qualified',deleted_at:null,merged_into_id:null,anonymized_at:null};
export const bookingTeacher=own,otherTeacher={...own,id:'fictional-teacher-two',user_id:'fictional-user-two',name:'مدرس تجريبي آخر'};
export const bookingPackage:Package={...pkg,prices:undefined};
export const otherPackage:Package={id:'fictional-package-two',key:'m45_w2',lesson_minutes:45,lessons_per_week:2,active:true};
export const slots:BookingSlot[]=[{weekday:1,start_local:'12:00'},{weekday:3,start_local:'13:00'}];
export const bookingDraftFixture:BookingDraft={family_id:family.id,child_id:sub.child_id,teacher_id:own.id,package_id:pkg.id,currency:'EGP',start_date:bookingDay,end_date:'',tz:CAIRO_TZ,schedules:slots,override_reason:'',override_note:'',backdate_reason:''};
export const capacity:BookingCapacity={used_minutes:600,max_minutes:600,percent:100,warn_percent:91,near_limit:true,at_limit:true};
export const schedules:Schedule[]=slots.map((s,i)=>{const l=lessonAt(i===0?'2026-11-30T10:00:00.000Z':'2026-12-02T11:00:00.000Z',CAIRO_TZ);return {...s,id:'fictional-schedule-'+i,tz:CAIRO_TZ,next:{starts_at:l.starts_at,local:l.cairo,cairo:l.cairo}};});
export const oldSubscription:Subscription={...sub,start_date:'2026-11-30',schedules,stop_note:null,pause_note:null};
export const createdSubscription:Subscription={...oldSubscription,id:'fictional-created-subscription',start_date:bookingDay,created_at:bookingNow.toISOString(),updated_at:bookingNow.toISOString(),currency:'EGP'};
export const changedDraft:BookingDraft={...bookingDraftFixture,teacher_id:otherTeacher.id,currency:'',start_date:''};
export const changedSubscription:Subscription={...createdSubscription,id:'fictional-changed-subscription',teacher_id:otherTeacher.id,currency:'USD',replaces_subscription_id:oldSubscription.id};
export const closedSubscription:Subscription={...oldSubscription,status:'stopped',stop_reason_key:'changed',end_date:bookingDay,updated_at:bookingNow.toISOString()};
export const conflictResponse=()=>response({error:{code:'conflict',message:'fictional private no price message'}},409);
export function bookingBackend(post:()=>Response|Promise<Response>=()=>response({subscription:createdSubscription,capacity}),read:()=>Response|Promise<Response>=()=>response({subscriptions:[]})){
  const f=vi.fn(async(url:string,init?:RequestInit)=>init?.method==='POST'?post():urlPath(url)==='/api/subscriptions'?read():response({error:{code:'not_found'}},404));vi.stubGlobal('fetch',f);return f;
}
export const writes=(f:ReturnType<typeof bookingBackend>)=>f.mock.calls.filter(c=>c[1]?.method==='POST');
export const reads=(f:ReturnType<typeof bookingBackend>)=>f.mock.calls.filter(c=>c[1]?.method==='GET');
