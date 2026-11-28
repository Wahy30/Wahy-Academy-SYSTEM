// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Fixed service clocks as in notification-delivery.test.ts; real local D1, no providers or fake timezone implementation.
import { env } from 'cloudflare:test';
import { beforeEach,expect,it } from 'vitest';
import type { ModuleDef } from '../src/contracts/module';
import type { Permission } from '../src/contracts/permissions';
import { CAIRO_TZ,addDays,weekdayOf,zonedToUtc } from '../src/shared/time';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def as trials } from '../src/modules/trials/module';
import { book,rebook,slots } from '../src/modules/trials/service';
import { def as subscriptions } from '../src/modules/subscriptions/module';
import { create,rescheduleLesson } from '../src/modules/subscriptions/service';
import { createCard,req,resetFamilies } from './support/families-harness';
const cases=[
 {from:'2026-04-23',to:'2026-04-24',oldUtc:'2026-04-23T17:00:00.000Z',newUtc:'2026-04-24T16:00:00.000Z',hours:23},
 {from:'2026-10-29',to:'2026-10-30',oldUtc:'2026-10-29T16:00:00.000Z',newUtc:'2026-10-30T17:00:00.000Z',hours:25},
] as const;
const db=env.DB,principal={kind:'user',userId:'u_admin',role:'admin'} as const;
function context(module:ModuleDef,permission:Permission,now:Date){return {db,now,auth:authorize(principal,permission)!,tx:new TxImpl({db,module,actor:'user:u_admin',userId:'u_admin',now:()=>now})};}
beforeEach(async()=>{await resetFamilies();await db.prepare(env.TEST_STAGING_SEED.split('\n').filter(l=>!l.startsWith('--')).join('\n')).run();});
async function fixture(){
 const f=(await createCard('+12125550180',{timezone:'America/New_York'})).family.id;
 const ch=await req('POST','/families/'+f+'/children','admin',{name:'Fake DST Child'});expect(ch.status).toBe(201);
 const t=await req('POST','/teachers','admin',{name:'Fake DST Teacher',gender:'female',subjects:['tajweed'],languages:['ar'],max_weekly_minutes:600,user_id:'u_teacher'});expect(t.status).toBe(201);
 const teacherId=t.json.teacher.id as string,childId=ch.json.children[0].id as string;
 // A narrow availability window detects the stale-offset hour, in either direction.
 for(let weekday=0;weekday<7;weekday++)expect((await req('POST','/teachers/'+teacherId+'/availability','admin',{weekday,start_local:'19:00',end_local:'19:30'})).status).toBe(201);
 return {f,teacherId,childId};
}
const row=(table:'trials'|'lessons',id:string)=>db.prepare('SELECT * FROM '+table+' WHERE id=?1').bind(id).first();
it.each(cases)('trial rebook preserves 19:00 Cairo across $from -> $to',async({from,to,oldUtc,newUtc,hours})=>{
 const {f,teacherId,childId}=await fixture(),now=zonedToUtc(addDays(from,-1),'12:00',CAIRO_TZ);
 const read=()=>context(trials,'trials.read',now),write=()=>context(trials,'trials.write',now);
 const windows=await slots(read(),{teacher_id:teacherId,from,days:'2',duration_min:'30',family_id:f});
 expect(windows.slots).toHaveLength(2);
 expect(windows.slots.map(w=>({utc:w.starts_at,date:w.cairo.date,time:w.cairo.start,end:w.cairo.end}))).toEqual([{utc:oldUtc,date:from,time:'19:00',end:'19:30'},{utc:newUtc,date:to,time:'19:00',end:'19:30'}]);
 const original=(await book(write(),{child_id:childId,teacher_id:teacherId,starts_at:windows.slots[0]!.starts_at,duration_min:30})).trial!;
 expect(original).toMatchObject({starts_at:oldUtc,cairo:{date:from,start:'19:00',end:'19:30'}});
 const before=await row('trials',original.id),wrong=new Date(Date.parse(oldUtc)+86400000).toISOString();
 await expect(rebook(write(),original.id,{starts_at:wrong,expected_updated_at:original.updated_at})).rejects.toMatchObject({code:'conflict',message:"outside the teacher's availability"});
 expect(await row('trials',original.id)).toEqual(before);
 const target=await slots(read(),{teacher_id:teacherId,from:to,days:'1',duration_min:'30',family_id:f});
 expect(target.slots).toHaveLength(1);expect(target.slots[0]!.starts_at).toBe(newUtc);
 const changed=(await rebook(write(),original.id,{starts_at:target.slots[0]!.starts_at,expected_updated_at:original.updated_at})).trial!;
 expect(changed).toMatchObject({starts_at:newUtc,status:'booked',rescheduled_from_id:original.id,duration_min:30,cairo:{date:to,start:'19:00',end:'19:30'}});
 expect(await row('trials',original.id)).toMatchObject({status:'rescheduled',starts_at:oldUtc});
 expect(await row('trials',changed.id)).toMatchObject({starts_at:newUtc,teacher_id:teacherId,child_id:childId});
 expect(Date.parse(changed.starts_at)-Date.parse(original.starts_at)).toBe(hours*3600000);
},120000);
it.each(cases)('lesson reschedule preserves 19:00 Cairo across $from -> $to',async({from,to,oldUtc,newUtc,hours})=>{
 const {teacherId,childId}=await fixture(),now=zonedToUtc(addDays(from,-1),'12:00',CAIRO_TZ),write=()=>context(subscriptions,'subscriptions.write',now);
 // Generate the original Thursday lesson from the existing Cairo weekly schedule; Friday is a free replacement date.
 const created=await create(write(),{child_id:childId,teacher_id:teacherId,package_id:'pkg_m30_w2',currency:'USD',start_date:from,tz:CAIRO_TZ,schedules:[{weekday:weekdayOf(from),start_local:'19:00'},{weekday:weekdayOf(addDays(from,3)),start_local:'19:00'}]});
 const sub=created.subscription!;
 const original=await db.prepare('SELECT id,starts_at,updated_at FROM lessons WHERE subscription_id=?1 AND local_date=?2 AND deleted_at IS NULL').bind(sub.id,from).first<{id:string;starts_at:string;updated_at:string}>();
 expect(original).toMatchObject({starts_at:oldUtc});expect(original).not.toBeNull();
 const before=await row('lessons',original!.id),wrong=new Date(Date.parse(oldUtc)+86400000).toISOString(),body={changed_by_party:'family',expected_updated_at:original!.updated_at};
 await expect(rescheduleLesson(write(),original!.id,{...body,starts_at:wrong})).rejects.toMatchObject({code:'conflict',message:"outside the teacher's availability"});
 expect(await row('lessons',original!.id)).toEqual(before);
 const starts=zonedToUtc(to,'19:00',CAIRO_TZ).toISOString();expect(starts).toBe(newUtc);
 const changed=(await rescheduleLesson(write(),original!.id,{...body,starts_at:starts})).lesson!;
 expect(changed).toMatchObject({starts_at:newUtc,status:'scheduled',duration_min:30,teacher_id:teacherId,subscription_id:sub.id,cairo:{date:to,start:'19:00',end:'19:30'}});
 expect(await row('lessons',original!.id)).toMatchObject({status:'rescheduled',starts_at:oldUtc,changed_by_party:'family',rescheduled_to_id:changed.id});
 expect(await row('lessons',changed.id)).toMatchObject({starts_at:newUtc,teacher_id:teacherId,subscription_id:sub.id});
 expect(Date.parse(changed.starts_at)-Date.parse(original!.starts_at)).toBe(hours*3600000);
},120000);
