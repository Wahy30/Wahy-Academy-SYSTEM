import type { FieldProblem, FieldSpec } from '../../../web/form';
import { canonicalZone, isIanaZone, isIsoDate, isLocalTime } from '../../../shared/time';
import { CURRENCIES, type Currency } from '../../../contracts/types';
import { parseMinor } from '../../../shared/ui/money';
import { GENDER_KEYS, LANGUAGE_KEYS, SUBJECT_KEYS, SUSPEND_REASON_KEYS, DEFAULT_AVAILABILITY_TZ } from '../keys';
// النوع انتقل لـ`src/shared/teacher-choice` (٩ ديسمبر ٢٠٢٦) عشان شاشات الموديولات التانية تستعمله
// من غير حافة موديول→موديول. لسه بيتصدّر من هنا زي الأول، فكل الاستيرادات القديمة شغالة.
import type { Teacher } from '../../../shared/teacher-choice';
export type { Teacher } from '../../../shared/teacher-choice';
/**
 * فترة إتاحة واحدة زي ما الشاشة بتشوفها (0208).
 * - `id` = عنوان الفترة في المسار (PATCH/DELETE /availability/:slotId)؛ الخدمة بتلاقي الفترة كلها منه.
 * - `span_id` = الفترة العابرة لنص الليل بتتخزن صفين بنفس الـspan_id، والشاشة بتعرضها **سطر واحد**.
 * - `ids` = الصفوف اللي بتكوّن الفترة (واحد، أو اتنين لو عابرة نص الليل).
 * - `broken` = نص فترة: النص التاني مش موجود. بيظهر بعلامة، مش بيتخفي.
 * التلاتة اختيارية في النوع لأن كل فترة قديمة (من غير span) معناها بالظبط ids=[id] و span_id=null و broken=false؛
 * parsePeriod بيملّيهم من الواير دايمًا، والمساعدين تحت بيعملوا نفس الافتراض في مكان واحد.
 */
export interface Slot { id:string; weekday:number; start_local:string; end_local:string; tz:string; updated_at:string; span_id?:string|null; ids?:string[]; broken?:boolean }
export interface Profile { teacher:Teacher; availability:Slot[]; /** 0092 — موجود بس للأدوار اللي ليها subscriptions.attendance. */ default_join_url?:string|null }
export interface Staff { id:string; name:string; role:string; active:boolean }
export type TeacherDraft={name:string;gender:string;subjects:string[];languages:string[];max_weekly_minutes:string;active:boolean;user_id:string|null};
export type Range={weekday:number;start_local:string;end_local:string;tz:string};
export type SlotDraft={weekday:string;start_local:string;end_local:string;tz:string};
export type TeacherBody={name:string;gender:string;subjects:string[];languages:string[];max_weekly_minutes:number;active:boolean;user_id?:string|null;expected_updated_at?:string};
export const MAX_RANGES=100; // Server technical limit, teachers/service.ts.
export { WEEKDAYS } from '../../../web/labels';
const hasKey=(keys:readonly string[],value:string)=>keys.includes(value);
const keysIn=(values:string[],keys:readonly string[])=>values.every(v=>keys.includes(v));
export const compareText=(a:string,b:string)=>a<b?-1:a>b?1:0;
export const orderedTeachers=(rows:readonly Teacher[])=>[...rows].sort((a,b)=>compareText(a.name,b.name)||compareText(a.id,b.id));
export const periodIds=(s:Slot)=>s.ids??[s.id];
export const periodKey=(s:Slot)=>s.span_id??s.id;
export const isBroken=(s:Slot)=>!!s.broken;
export const isOvernight=(s:Slot)=>s.end_local<s.start_local;
/** الفترة ← فترات بسيطة على الأيام (العابرة لنص الليل = اتنين). مصدر واحد للمقارنة والتداخل. */
export function periodRanges(s:Slot):Range[]{
  if(!isOvernight(s))return [{weekday:s.weekday,start_local:s.start_local,end_local:s.end_local,tz:s.tz}];
  return [{weekday:s.weekday,start_local:s.start_local,end_local:'24:00',tz:s.tz},{weekday:(s.weekday+1)%7,start_local:'00:00',end_local:s.end_local,tz:s.tz}];
}
export const orderedSlots=(rows:readonly Slot[])=>[...rows].sort((a,b)=>a.weekday-b.weekday||compareText(a.start_local,b.start_local)||compareText(periodKey(a),periodKey(b)));
/**
 * خانات ملف المدرس — الوصف هنا، والشاشة بتربط بس (قرار أحمد، ٨ ديسمبر ٢٠٢٦).
 * القواعد بترجّع مفاتيح من كتالوج `web/form/messages.ts`: مفيش نص رسالة في الملف ده ولا في الشاشة.
 */
export const MAX_TEACHER_NAME = 120;
export const MIN_WEEKLY_MINUTES = 1;
export const MAX_WEEKLY_MINUTES = 10080;

export function teacherFields(_draft: TeacherDraft): readonly FieldSpec<TeacherDraft>[] {
  return [
    {
      name: 'name', id: 'teacher-name', label: 'اسم المدرس', required: true, live: true,
      rule: value => value.trim().length > MAX_TEACHER_NAME ? { key: 'maxLength', params: { max: MAX_TEACHER_NAME } } : null,
    },
    { name: 'gender', id: 'teacher-gender', label: 'النوع', required: true, kind: 'select' },
    {
      name: 'max_weekly_minutes', id: 'teacher-max_weekly_minutes', label: 'الحد الأسبوعي بالدقائق', required: true, live: true,
      rule: (value): FieldProblem | null => {
        // الفاضي رسالته «مطلوب»؛ القاعدة دي بتحكم على اللي اتكتب بس.
        if (!value.trim()) return null;
        const minutes = Number(value);
        if (!Number.isInteger(minutes)) return 'wholeNumber';
        return minutes < MIN_WEEKLY_MINUTES || minutes > MAX_WEEKLY_MINUTES
          ? { key: 'numberRange', params: { min: MIN_WEEKLY_MINUTES, max: MAX_WEEKLY_MINUTES } }
          : null;
      },
    },
  ];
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
export function splitRange(d:SlotDraft):Range[]|null {
  const weekday=Number(d.weekday);
  if(d.weekday===''||!Number.isInteger(weekday)||weekday<0||weekday>6||!isLocalTime(d.start_local)||!isLocalTime(d.end_local,true)||!isIanaZone(d.tz))return null;
  // 0208: نفس القاعدة على الإنشاء والتعديل — «00:00» في النهاية = آخر اليوم، والنهاية الأقل من البداية = فترة عابرة.
  const start=d.start_local,end=d.end_local==='00:00'&&start!=='00:00'?'24:00':d.end_local,tz=canonicalZone(d.tz);
  if(start===end)return null;
  if(end>start)return [{weekday,start_local:start,end_local:end,tz}];
  return [{weekday,start_local:start,end_local:'24:00',tz},{weekday:(weekday+1)%7,start_local:'00:00',end_local:end,tz}];
}
export function slotChange(d:SlotDraft,slots:readonly Slot[],original?:Slot):{body:Range&{expected_updated_at?:string};ranges:Range[]}|null {
  const ranges=splitRange(d);
  if(!ranges)return null;
  // استبعاد الفترة اللي بتتعدّل كلها (صف واحد أو اتنين)، مش صف واحد بس.
  const skip=original?periodIds(original):[];
  const other=slots.filter(s=>!skip.includes(s.id)).flatMap(periodRanges);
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

/** سعر ساعة المدرس (0209): سعر جديد بتاريخ سريان، والقديم بيفضل — مفيش تعديل ولا حذف. */
export interface Rate { id:string; rate_per_hour:number; currency:string; effective_from:string; updated_at:string }
export type RateDraft={amount:string;currency:string;effective_from:string};
/**
 * مبلغ السعر ← قروش. **الصفر مقبول** (قرار المنسق ٩ ديسمبر، ناقل عن أحمد: السيرفر بيقبل `rate_per_hour >= 0`
 * ومدرس متطوع بسعر صفر حالة حقيقية) — فالشاشة مش أضيق من السيرفر. `parseMinor` بتاعت المدفوعات بتفضل
 * أكبر من صفر لأن الفاتورة بصفر مالهاش معنى؛ القاعدة هنا أوسع عن قصد.
 */
export function rateMinor(input:string):number|null{
  const s=input.trim().replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x660)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-0x6f0)).replace('٫','.');
  if(!/^\d{1,13}(?:\.\d{1,2})?$/.test(s))return null;
  const [whole='',fraction='']=s.split('.'),n=BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
  return n<=BigInt(Number.MAX_SAFE_INTEGER)?Number(n):null;
}
/** حقول «سعر جديد»: المبلغ والقروش والتاريخ. القواعد بمفاتيح الكتالوج، والشاشة بتربط بس. */
export const rateFields=(today:string):FieldSpec<RateDraft>[]=>[
  { name:'amount', label:'سعر الساعة', id:'rate-amount', required:true, rule:(value)=>rateMinor(value)===null?'rateAmount':null },
  { name:'effective_from', label:'تاريخ السريان', id:'rate-from', required:true, kind:'date', rule:(value)=>value>=today?null:'dateTooEarly' },
];
/** نفس قواعد الشاشة، على السيرفر: المبلغ بالقرش عدد صحيح (صفر مسموح)، والعملة من القايمة، والتاريخ ISO. */
export function rateBody(d:RateDraft):{rate_per_hour:number;currency:string;effective_from:string}|null{
  const minor=rateMinor(d.amount);
  if(minor===null||!CURRENCIES.includes(d.currency as Currency)||!isIsoDate(d.effective_from))return null;
  return {rate_per_hour:minor,currency:d.currency,effective_from:d.effective_from};
}
export const orderedRates=(rows:readonly Rate[])=>[...rows].sort((a,b)=>compareText(b.effective_from,a.effective_from)||compareText(b.id,a.id));
