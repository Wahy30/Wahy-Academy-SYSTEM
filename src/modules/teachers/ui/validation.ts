import { canonicalZone, isIanaZone, isLocalTime } from '../../../shared/time';
import { GENDER_KEYS, LANGUAGE_KEYS, SUBJECT_KEYS, SUSPEND_REASON_KEYS, DEFAULT_AVAILABILITY_TZ } from '../keys';
export interface Teacher { id:string; user_id:string|null; name:string; gender:string; subjects:string[]; languages:string[]; max_weekly_minutes:number; active:boolean; updated_at:string }
export interface Slot { id:string; weekday:number; start_local:string; end_local:string; tz:string; updated_at:string }
export interface Profile { teacher:Teacher; availability:Slot[]; /** 0092 — موجود بس للأدوار اللي ليها subscriptions.attendance. */ default_join_url?:string|null }
export interface Staff { id:string; name:string; role:string; active:boolean }
export type TeacherDraft={name:string;gender:string;subjects:string[];languages:string[];max_weekly_minutes:string;active:boolean;user_id:string|null};
export type Range={weekday:number;start_local:string;end_local:string;tz:string};
export type SlotDraft={weekday:string;start_local:string;end_local:string;tz:string};
export type TeacherBody={name:string;gender:string;subjects:string[];languages:string[];max_weekly_minutes:number;active:boolean;user_id?:string|null;expected_updated_at?:string};
export const MAX_RANGES=100; // Server technical limit, teachers/service.ts.
export const WEEKDAYS=['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'] as const;
const hasKey=(keys:readonly string[],value:string)=>keys.includes(value);
const keysIn=(values:string[],keys:readonly string[])=>values.every(v=>keys.includes(v));
export const compareText=(a:string,b:string)=>a<b?-1:a>b?1:0;
export const orderedTeachers=(rows:readonly Teacher[])=>[...rows].sort((a,b)=>compareText(a.name,b.name)||compareText(a.id,b.id));
export const orderedSlots=(rows:readonly Slot[])=>[...rows].sort((a,b)=>a.weekday-b.weekday||compareText(a.start_local,b.start_local)||compareText(a.id,b.id));
/** B8-16: الخانات الإلزامية اللي ناقصة فعلًا، بالترتيب اللي بيتقال بيه الرسالة. */
export type TeacherFieldKey='name'|'gender'|'max_weekly_minutes';
export const TEACHER_FIELD_LABELS:Record<TeacherFieldKey,string>={name:'اسم المدرس',gender:'النوع',max_weekly_minutes:'الحد الأسبوعي بالدقائق'};
export const TEACHER_FIELD_MESSAGES:Record<TeacherFieldKey,string>={name:'اكتب اسم المدرس، 120 حرف كحد أقصى.',gender:'اختار النوع.',max_weekly_minutes:'اكتب الحد الأسبوعي بالدقائق، من 1 إلى 10080.'};
export function teacherMissing(d:TeacherDraft):TeacherFieldKey[]{
  const name=d.name.trim(),minutes=Number(d.max_weekly_minutes),out:TeacherFieldKey[]=[];
  if(!name||name.length>120)out.push('name');
  if(!hasKey(GENDER_KEYS,d.gender))out.push('gender');
  if(d.max_weekly_minutes.trim()===''||!Number.isInteger(minutes)||minutes<1||minutes>10080)out.push('max_weekly_minutes');
  return out;
}
export const teacherDraft=(t?:Teacher):TeacherDraft=>({name:t?.name??'',gender:t?.gender??'',subjects:t?[...t.subjects]:[],languages:t?[...t.languages]:[],max_weekly_minutes:t?String(t.max_weekly_minutes):'',active:t?.active??true,user_id:t?.user_id??null});
export function teacherBody(d:TeacherDraft,original:Teacher|undefined,staff:readonly Staff[],canLink:boolean):TeacherBody|null {
  const name=d.name.trim(), minutes=Number(d.max_weekly_minutes);
  if(!name||name.length>120||!hasKey(GENDER_KEYS,d.gender)||!keysIn(d.subjects,SUBJECT_KEYS)||!keysIn(d.languages,LANGUAGE_KEYS)||!Number.isInteger(minutes)||minutes<1||minutes>10080)return null;
  const body:TeacherBody={name,gender:d.gender,subjects:SUBJECT_KEYS.filter(k=>d.subjects.includes(k)),languages:LANGUAGE_KEYS.filter(k=>d.languages.includes(k)),max_weekly_minutes:minutes,active:d.active};
  if(d.user_id!==(original?.user_id??null)){
    if(d.user_id!==null&&(!canLink||!staff.some(u=>u.id===d.user_id&&u.active&&u.role==='teacher')))return null;
    body.user_id=d.user_id;
  }
  if(original)body.expected_updated_at=original.updated_at;
  return body;
}
export const slotDraft=(slots:readonly Slot[],slot?:Slot):SlotDraft=>({weekday:slot?String(slot.weekday):'',start_local:slot?.start_local??'',end_local:slot?.end_local??'',tz:slot?.tz??slots[0]?.tz??DEFAULT_AVAILABILITY_TZ});
export function splitRange(d:SlotDraft,editing:boolean):Range[]|null {
  const weekday=Number(d.weekday);
  if(d.weekday===''||!Number.isInteger(weekday)||weekday<0||weekday>6||!isLocalTime(d.start_local)||!isLocalTime(d.end_local,true)||!isIanaZone(d.tz))return null;
  const start=d.start_local,end=!editing&&d.end_local==='00:00'&&start!=='00:00'?'24:00':d.end_local,tz=canonicalZone(d.tz);
  if(start===end)return null;
  if(end>start)return [{weekday,start_local:start,end_local:end,tz}];
  if(editing)return null;
  return [{weekday,start_local:start,end_local:'24:00',tz},{weekday:(weekday+1)%7,start_local:'00:00',end_local:end,tz}];
}
export function slotChange(d:SlotDraft,slots:readonly Slot[],original?:Slot):{body:Range&{expected_updated_at?:string};ranges:Range[]}|null {
  const ranges=splitRange(d,!!original);
  if(!ranges)return null;
  const other=slots.filter(s=>s.id!==original?.id);
  if(!original&&slots.length+ranges.length>MAX_RANGES)return null;
  if(other.some(s=>canonicalZone(s.tz)!==ranges[0]!.tz))return null;
  if(ranges.some(r=>other.some(s=>s.weekday===r.weekday&&s.start_local<r.end_local&&s.end_local>r.start_local)))return null;
  const body:Range&{expected_updated_at?:string}={weekday:Number(d.weekday),start_local:d.start_local,end_local:d.end_local,tz:ranges[0]!.tz};
  if(original)body.expected_updated_at=original.updated_at;
  return {body,ranges};
}
export function suspendBody(reason:string,note:string,teacher:Teacher):{reason_key:string;note:string;expected_updated_at:string}|null {
  const clean=note.trim();
  if(!hasKey(SUSPEND_REASON_KEYS,reason)||clean.length<5||clean.length>300)return null;
  return {reason_key:reason,note:clean,expected_updated_at:teacher.updated_at};
}
