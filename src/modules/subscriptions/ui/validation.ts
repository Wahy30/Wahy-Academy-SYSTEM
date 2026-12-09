import { CAIRO_TZ, addDays, canonicalZone, isIanaZone, isIsoDate, isLocalTime, localDate } from '../../../shared/time';
import { CURRENCIES, type Currency } from '../../../contracts/types';
import { CAPACITY_OVERRIDE_KEYS, CONFLICT_REASON_KEYS, CHANGED_BY_PARTY_KEYS, LESSON_MINUTES, LESSON_STATUS_KEYS, LIST_LIMIT_MAX, NOTE_MAX, hasPhoneLike, validJoinUrl, STOP_REASON_KEYS, SYSTEM_STOP_REASONS, SUBSCRIPTION_STATUS_KEYS } from '../keys';
import { HttpError } from '../../../web/api';
import type { Teacher } from '../../../shared/teacher-choice';
import type { ConflictAction, ConflictIntent, ConflictQuery, ConflictSubscription, LessonConflict, LifecycleAction, LifecycleIntent, LifecycleKind, BookingCapacity, BookingDraft, BookingFamily, BookingPlan, BookingSlot, Package, LessonAction, LessonIntent, Lesson, LessonQuery, LocalSide, PackageRef, Price, Schedule, Subscription, SubscriptionQuery } from './types';
export const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export const nonempty=(v:unknown):v is string=>typeof v==='string'&&!!v.trim();
export const instant=(v:unknown):v is string=>nonempty(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
export const minute=(v:unknown):v is string=>instant(v)&&v.endsWith(':00.000Z');
export const oneOf=<T extends string|number>(v:unknown,keys:readonly T[]):v is T=>keys.includes(v as T);
export const nullableId=(v:unknown):v is string|null=>v===null||nonempty(v);
export const nullableDate=(v:unknown):v is string|null=>v===null||isIsoDate(v);
export const nullableInstant=(v:unknown):v is string|null=>v===null||instant(v);
export const validWeekday=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=6;
export const validMoney=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
export const validCurrency=(v:unknown):v is Currency=>oneOf(v,CURRENCIES);
export const malformed=()=>new HttpError(500,'internal');
export const unique=(rows:readonly {id:string}[])=>new Set(rows.map(r=>r.id)).size===rows.length;
export const defaultSubscriptions=():SubscriptionQuery=>({status:'',teacher_id:'',child_id:'',family_id:'',pause_reservation_state:'',reference:'',limit:100}); // TODO(owner): unconfirmed, owner to confirm.
export const defaultLessons=(now=new Date()):LessonQuery=>{const from=localDate(now,CAIRO_TZ);return {status:'',teacher_id:'',subscription_id:'',from,to:addDays(from,7),limit:100};}; // TODO(owner): unconfirmed, owner to confirm.
export const validLimit=(n:number)=>Number.isInteger(n)&&n>=1&&n<=LIST_LIMIT_MAX;
const optionalId=(v:string)=>v===''||nonempty(v);
export const validSubscriptionQuery=(q:SubscriptionQuery)=>validLimit(q.limit)&&(q.reference===''||/^SUB\/\d{4}\/\d{5}$/.test(q.reference))&&(q.status===''||oneOf(q.status,SUBSCRIPTION_STATUS_KEYS))&&optionalId(q.teacher_id)&&optionalId(q.child_id)&&optionalId(q.family_id)&&(q.pause_reservation_state===''||oneOf(q.pause_reservation_state,['held','released']));
export const validLessonQuery=(q:LessonQuery)=>validLimit(q.limit)&&(q.status===''||oneOf(q.status,LESSON_STATUS_KEYS))&&optionalId(q.teacher_id)&&optionalId(q.subscription_id)&&isIsoDate(q.from)&&isIsoDate(q.to)&&q.from<q.to;
export const orderedSubscriptions=(rows:readonly Subscription[])=>[...rows].sort((a,b)=>b.start_date.localeCompare(a.start_date)||a.id.localeCompare(b.id));
export const orderedLessons=(rows:readonly Lesson[])=>[...rows].sort((a,b)=>a.starts_at.localeCompare(b.starts_at)||a.id.localeCompare(b.id));
export const orderedPackages=<T extends PackageRef>(rows:readonly T[])=>[...rows].sort((a,b)=>a.lesson_minutes-b.lesson_minutes||a.lessons_per_week-b.lessons_per_week);
export const orderedSchedules=(rows:readonly Schedule[])=>[...rows].sort((a,b)=>a.weekday-b.weekday||a.start_local.localeCompare(b.start_local)||a.id.localeCompare(b.id));
export function parseSide(v:unknown):LocalSide {
  if(!record(v)||!isIanaZone(v.tz)||!isIsoDate(v.date)||!isIsoDate(v.end_date)||!validWeekday(v.weekday)||!isLocalTime(v.start)||!isLocalTime(v.end,true))throw malformed();
  return {tz:v.tz,date:v.date,end_date:v.end_date,weekday:v.weekday,start:v.start,end:v.end};
}
export function parseCairo(v:unknown):LocalSide{const s=parseSide(v);if(s.tz!==CAIRO_TZ)throw malformed();return s;}
export function parsePackageRef(v:unknown):PackageRef {
  // عيب QA 5 ديسمبر: باقة بـ7 حصص في الأسبوع (مفتاحها مش في القائمة المقفولة) كانت بتخرّب قايمة الباقات كلها وتخفي
  // حقل «الباقة» من فورم الاشتراك مع بانر خطأ عام. المفتاح بقى بيتشتق من الأرقام ويتأكد إنه مطابق لها.
  if(!record(v)||!nonempty(v.id)||!oneOf(v.lesson_minutes,LESSON_MINUTES)||!Number.isInteger(v.lessons_per_week)||(v.lessons_per_week as number)<1||(v.lessons_per_week as number)>7||v.key!=='m'+v.lesson_minutes+'_w'+v.lessons_per_week)throw malformed();
  return {id:v.id,key:v.key as string,lesson_minutes:v.lesson_minutes,lessons_per_week:v.lessons_per_week as number};
}
export function parsePrice(v:unknown):Price{
  if(!record(v)||!nonempty(v.id)||!validMoney(v.amount)||!validCurrency(v.currency)||!isIsoDate(v.effective_from))throw malformed();
  return {id:v.id,amount:v.amount,currency:v.currency,effective_from:v.effective_from};
}
export function parseSchedule(v:unknown):Schedule{
  if(!record(v)||!nonempty(v.id)||!validWeekday(v.weekday)||!isLocalTime(v.start_local)||!isIanaZone(v.tz))throw malformed();
  // قرار ٧ ديسمبر ٢٠٢٦: الموعد الجاي بقى ممكن يكون null (اشتراك موقوف أو خلص تاريخه) والشاشة بتقول «مفيش موعد جاي».
  if(v.next===null)return {id:v.id,weekday:v.weekday,start_local:v.start_local,tz:v.tz,next:null};
  if(!record(v.next)||!minute(v.next.starts_at))throw malformed();
  const local=parseSide(v.next.local);if(local.tz!==v.tz)throw malformed();
  return {id:v.id,weekday:v.weekday,start_local:v.start_local,tz:v.tz,next:{starts_at:v.next.starts_at,local,cairo:parseCairo(v.next.cairo)}};
}
export function parseLesson(v:unknown):Lesson{
  if(!record(v)||!nonempty(v.id)||!nonempty(v.subscription_id)||!nonempty(v.family_id)||!nonempty(v.teacher_id)||!nullableId(v.schedule_id)||!nullableDate(v.local_date)||!minute(v.starts_at)||!instant(v.ends_at)||!oneOf(v.duration_min,LESSON_MINUTES)||!oneOf(v.status,LESSON_STATUS_KEYS)||!(v.changed_by_party===null||oneOf(v.changed_by_party,CHANGED_BY_PARTY_KEYS))||!nullableId(v.rescheduled_to_id)||!nullableId(v.makeup_of_id)||!instant(v.updated_at))throw malformed();
  if(Date.parse(v.ends_at)-Date.parse(v.starts_at)!==v.duration_min*60_000)throw malformed();
  if('join_url' in v&&!(v.join_url===null||validJoinUrl(v.join_url)))throw malformed();
  if('join_url_source' in v&&!(v.join_url_source===null||v.join_url_source==='lesson'||v.join_url_source==='teacher'))throw malformed();
  // Explicit allowlist: never copy lesson notes or unknown personal fields.
  return {id:v.id,subscription_id:v.subscription_id,family_id:v.family_id,teacher_id:v.teacher_id,schedule_id:v.schedule_id,local_date:v.local_date,starts_at:v.starts_at,ends_at:v.ends_at,duration_min:v.duration_min,cairo:parseCairo(v.cairo),client:v.client===null?null:parseSide(v.client),status:v.status,changed_by_party:v.changed_by_party,rescheduled_to_id:v.rescheduled_to_id,makeup_of_id:v.makeup_of_id,updated_at:v.updated_at,...('join_url' in v?{join_url:v.join_url as string|null}:{}),...('join_url_source' in v?{join_url_source:v.join_url_source as 'lesson'|'teacher'|null}:{}),...(typeof v.child_name==='string'&&v.child_name?{child_name:v.child_name}:{})};
}

export const ATTENDANCE_STATUSES=['held','student_absent','teacher_absent'] as const;
export const validNote=(v:unknown):v is string=>typeof v==='string'&&v.length<=NOTE_MAX&&!hasPhoneLike(v);
export const futureMinute=(v:unknown,now:Date)=>minute(v)&&Date.parse(v)>now.getTime();
export function lessonActionBody(row:Lesson,a:LessonAction,now=new Date()):Record<string,unknown>|null{
  if(!nonempty(row.id)||!instant(row.updated_at))return null;
  const version={expected_updated_at:row.updated_at};
  if(a.kind==='substitute')return nonempty(a.teacher_id)&&a.teacher_id!==row.teacher_id?{...version,teacher_id:a.teacher_id}:null;
  if(!validNote(a.note))return null;
  const note=a.note.trim()||null;
  if(a.kind==='attendance')return oneOf(a.status,ATTENDANCE_STATUSES)?{...version,status:a.status,note}:null;
  if(!oneOf(a.changed_by_party,CHANGED_BY_PARTY_KEYS))return null;
  if(a.kind==='cancel')return {...version,changed_by_party:a.changed_by_party,note};
  if(a.kind!=='reschedule'||!futureMinute(a.starts_at,now)||(a.teacher_id!==undefined&&!nonempty(a.teacher_id)))return null;
  return {...version,changed_by_party:a.changed_by_party,starts_at:a.starts_at,...(a.teacher_id===undefined?{}:{teacher_id:a.teacher_id}),note};
}
/** Keep only non-personal intent for explicit read-only review; never retain notes for replay. */
export function lessonIntent(a:LessonAction):LessonIntent{
  switch(a.kind){
    case 'attendance':return {kind:a.kind,status:a.status};
    case 'substitute':return {kind:a.kind,teacher_id:a.teacher_id};
    case 'cancel':return {kind:a.kind,changed_by_party:a.changed_by_party};
    case 'reschedule':return {kind:a.kind,changed_by_party:a.changed_by_party,starts_at:a.starts_at,teacher_id:a.teacher_id};
  }
}

/** سبب عدم أهلية الأسرة للحجز — كل سبب ليه رسالته، مش رسالة واحدة للكل.
 *  «أسرة من غير أطفال» **مش** سبب عدم أهلية (قرار أحمد، ٩ ديسمبر ٢٠٢٦): الحالة ليها رسالتها في
 *  `FamilyChildPicker` ومعاها زرار «افتح بطاقة الأسرة» — الرسالة بتقول للموظف يعمل إيه. رسالة أهلية
 *  تانية لنفس الحالة كانت بتخلي الشاشة تقول المعلومة مرتين، والتانية من غير طريق. */
export type FamilyEligibilityIssue='family_not_eligible'|'family_contact_stopped';
export const familyEligibilityIssue=(f:BookingFamily):FamilyEligibilityIssue|null=>{
  if(f.deleted_at||f.merged_into_id||f.anonymized_at||f.stage_key==='disqualified')return 'family_not_eligible';
  if(f.contact_opt_out===1)return 'family_contact_stopped';
  return null;
};
export const eligibleFamily=(f:BookingFamily)=>familyEligibilityIssue(f)===null;
export const validBookingTeacher=(t:Teacher)=>t.active&&nonempty(t.user_id);
export function bookingDraft(old?:Subscription):BookingDraft{
  return {family_id:old?.family_id??'',child_id:old?.child_id??'',teacher_id:old?.teacher_id??'',package_id:old?.package?.id??'',currency:'',start_date:'',end_date:'',tz:old?.schedule_tz??'',schedules:old?.schedules.map(s=>({weekday:s.weekday,start_local:s.start_local}))??[],override_reason:'',override_note:'',backdate_reason:''};
}
/** إدخال اشتراك بتاريخ بداية في الماضي (قرار 7 ديسمبر 2026): المالك والأدمن بس، وبسبب مكتوب إلزامي. */
export const canBackdateEntry=(me:{user:{role:string}})=>me.user.role==='owner'||me.user.role==='admin';
const validBackdateReason=(v:unknown):v is string=>typeof v==='string'&&v.trim()===v&&v.length>=3&&v.length<=300;
export const slotKey=(s:BookingSlot)=>s.weekday+'|'+s.start_local;
export const sortedSlots=(s:readonly BookingSlot[])=>s.map(x=>({weekday:x.weekday,start_local:x.start_local})).sort((a,b)=>a.weekday-b.weekday||a.start_local.localeCompare(b.start_local));
export const sameSlots=(a:readonly BookingSlot[],b:readonly BookingSlot[])=>JSON.stringify(sortedSlots(a))===JSON.stringify(sortedSlots(b));
export function bookingPlan(d:BookingDraft,f:BookingFamily,t:Teacher,p:Package,allowOverride:boolean,old?:Subscription,now=new Date(),canBackdate=false):BookingPlan|null{
  if(!eligibleFamily(f)||!nonempty(d.family_id)||f.id!==d.family_id||!nonempty(d.child_id)||!f.children.some(c=>c.id===d.child_id))return null;
  if(!nonempty(d.teacher_id)||t.id!==d.teacher_id||!validBookingTeacher(t)||!nonempty(d.package_id)||p.id!==d.package_id||(!p.active&&p.id!==old?.package?.id))return null;
  if(!isIanaZone(d.tz)||!Array.isArray(d.schedules)||d.schedules.length!==p.lessons_per_week||!d.schedules.every(s=>record(s)&&validWeekday(s.weekday)&&isLocalTime(s.start_local))||new Set(d.schedules.map(slotKey)).size!==d.schedules.length)return null;
  if(d.override_reason&&(!allowOverride||!oneOf(d.override_reason,CAPACITY_OVERRIDE_KEYS)))return null;
  const today=localDate(now,CAIRO_TZ),tz=canonicalZone(d.tz),schedules=sortedSlots(d.schedules);
  const overrideNote=d.override_reason?(d.override_note??'').trim():'';
  const common={family_id:f.id,child_id:d.child_id,teacher_id:t.id,package:{id:p.id,key:p.key,lesson_minutes:p.lesson_minutes,lessons_per_week:p.lessons_per_week},tz,schedules,...(!old&&d.end_date?{end_date:d.end_date}:{}),...(d.override_reason?{override_reason:d.override_reason,override_note:overrideNote}:{}),...(canBackdate&&d.start_date<today?{backdate_reason:d.backdate_reason}:{})};
  if(old){
    if(old.status!=='active'||!nonempty(old.id)||!instant(old.updated_at)||!isIsoDate(old.start_date)||old.family_id!==f.id||old.child_id!==d.child_id||!old.package||d.currency!==''||d.start_date!=='')return null;
    if(old.package.id===p.id&&old.teacher_id===t.id&&canonicalZone(old.schedule_tz)===tz&&sameSlots(old.schedules,schedules))return null;
    return {...common,start_date:old.start_date>today?old.start_date:today,replaces_subscription_id:old.id,expected_updated_at:old.updated_at,...(old.currency===undefined?{}:{currency:old.currency}),...(old.package.id===p.id?{keptMoney:{...(old.agreed_amount===undefined?{}:{agreed_amount:old.agreed_amount}),...(old.price_list_id===undefined?{}:{price_list_id:old.price_list_id})}}:{})};
  }
  if(!isIsoDate(d.start_date)||(!canBackdate&&d.start_date<today)||!validCurrency(d.currency))return null;
  // D6: تاريخ النهاية اختياري وغير شامل ولازم بعد البداية (مسار التغيير بيورّث النهاية في السيرفر).
  if(!old&&d.end_date&&(!isIsoDate(d.end_date)||d.end_date<=d.start_date))return null;
  // تاريخ في الماضي: لازم سبب مكتوب، والسيرفر بيرفضه لو الدور مش مالك/أدمن أو السبب ناقص.
  if(canBackdate&&d.start_date<today&&!validBackdateReason(d.backdate_reason))return null;
  return {...common,start_date:d.start_date,currency:d.currency,replaces_subscription_id:null};
}
/** عدد الحصص بالعربي بالأرقام اللاتينية: حصة واحدة / حصتين / 3 حصص / 11 حصة. */
export const lessonsText=(n:number):string=>n===1?'حصة واحدة':n===2?'حصتين':n<=10?`${n} حصص`:`${n} حصة`;
/** B8-01: الخانة الناقصة نفسها بعد ما الأسرة والمدرس والباقة والجدول يتظبطوا. */
export function bookingMissing(d:BookingDraft,old?:Subscription,opts?:{today:string;canBackdate:boolean}):string|null{
  if(!old&&!isIsoDate(d.start_date))return 'حدد تاريخ البداية (القاهرة).';
  // البداية في الماضي محتاجة سبب مكتوب: دي كانت الحالة اللي بتوقف الناس، وكانت بتقع على النص الاحتياطي العام.
  if(!old&&opts?.canBackdate&&d.start_date<opts.today&&!validBackdateReason(d.backdate_reason))return 'اكتب سبب الإدخال بأثر رجعي.';
  if(!old&&d.end_date&&(!isIsoDate(d.end_date)||d.end_date<=d.start_date))return 'تاريخ النهاية لازم يكون بعد تاريخ البداية.';
  if(!old&&!validCurrency(d.currency))return 'اختار عملة الاشتراك.';
  if(!isIanaZone(d.tz))return 'اكتب منطقة زمنية صحيحة، مثال: Africa/Cairo.';
  if(!Array.isArray(d.schedules)||d.schedules.some(s=>!record(s)||!validWeekday(s.weekday)||!isLocalTime(s.start_local)))return 'اختار اليوم ووقت البداية لكل موعد.';
  if(new Set(d.schedules.map(slotKey)).size!==d.schedules.length)return 'فيه موعدين بنفس اليوم والوقت، غيّر واحد منهم.';
  if(d.override_reason&&!oneOf(d.override_reason,CAPACITY_OVERRIDE_KEYS))return 'اختار سبب تجاوز السعة من القائمة.';
  // ٩ ديسمبر ٢٠٢٦ (قرار المالك): المفتاح تصنيف، والملاحظة هي السبب — والاتنين إجباريين مع بعض.
  return null;
}
/** سبب تعطيل زرار التأكيد بالاسم (٩ ديسمبر ٢٠٢٦): كل حالة من حالات `bookingPlan` بترجّع null ليها
 *  رسالة بتسمّي الحقل والخطوة. النص الاحتياطي القديم كان بيسمّي أربع حقول وهو مش عارف أي واحد ناقص،
 *  فالموظف كان بيغيّر اختياراته ويضغط تاني ويقف مكانه. الشبكة الأخيرة بتقول إننا مش قادرين نجهّز
 *  الاشتراك بالبيانات دي، ومش بتكذب. */
export interface BookingBlockCtx{family:BookingFamily|null;teacher:Teacher|undefined;pkg:Package|undefined;today:string;canBackdate:boolean}
/**
 * مانع الحفظ اللي **مش خانة ناقصة**: بيتنده بعد ما عقد الحقول يقول إن الخانات كلها سليمة.
 * قرار المالك (٩ ديسمبر ٢٠٢٦): الخانة الناقصة ليها مصدر واحد وبس — العقد والملخص. الدالة دي مابتقولش
 * «اختار الأسرة» ولا «اختار المدرس» تاني: دي بقت مهمة العقد، والنصين مع بعض كانوا بيظهروا
 * بشكل متناقض (سطر تعطيل قديم + ملخص جديد). اللي فضل هنا الحالات اللي مالهاش خانة.
 */
export function bookingBlockReason(d:BookingDraft,c:BookingBlockCtx,old?:Subscription):string|null{
  // القوائم المحمّلة والمختار مش متطابقين (صفحة قديمة أو سجل اتغيّر تحت الإيد) — دي مش خانة ناقصة، دي بيانات الشاشة بايظة.
  if(!old){
    if(!c.family)return 'لسه بنحمّل بيانات الأسرة. استنى لحطة.';
    if(c.family.id!==d.family_id)return 'الأسرة اللي اتحمّلت مش هي المختارة. حمّل الصفحة تاني واختار الأسرة من الأول.';
    if(!c.family.children.some(x=>x.id===d.child_id))return 'الطفل المختار مش من أطفال الأسرة دي. اختار الطفل من القايمة.';
  }
  if(!c.teacher||c.teacher.id!==d.teacher_id)return 'المدرس المختار مش في القايمة المحمّلة. حمّل الصفحة تاني واختار المدرس.';
  if(!validBookingTeacher(c.teacher))return 'المدرس المختار مش قابل للحجز (موقوف أو من غير حساب). اختار مدرس تاني.';
  if(!c.pkg||c.pkg.id!==d.package_id)return 'الباقة المختارة مش في القايمة المحمّلة. حمّل الصفحة تاني واختار الباقة.';
  if(!c.pkg.active&&c.pkg.id!==old?.package?.id)return 'الباقة دي مش نشطة. اختار باقة نشطة.';
  return old?'مفيش تغيير في الاشتراك. عدّل المدرس أو الباقة أو المواعيد الأول.':'مش قادرين نجهّز الاشتراك بالبيانات دي. حمّل الصفحة تاني وجرب.';
}
export function bookingBody(p:BookingPlan):Record<string,unknown>{
  const common={teacher_id:p.teacher_id,package_id:p.package.id,tz:p.tz,...(p.end_date?{end_date:p.end_date}:{}),schedules:p.schedules.map(s=>({weekday:s.weekday,start_local:s.start_local})),...(p.override_reason?{capacity_override_reason_key:p.override_reason,...(p.override_note?{capacity_override_note:p.override_note}:{})}:{})};
  return p.replaces_subscription_id===null?{...common,child_id:p.child_id,currency:p.currency,start_date:p.start_date,...(p.backdate_reason?{backdate_reason:p.backdate_reason}:{})}:{...common,expected_updated_at:p.expected_updated_at};
}
export function parseCapacity(v:unknown):BookingCapacity{
  const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
  if(!record(v)||!finite(v.used_minutes)||!Number.isInteger(v.used_minutes)||!finite(v.max_minutes)||!Number.isInteger(v.max_minutes)||v.max_minutes===0||!finite(v.percent)||!finite(v.warn_percent)||v.warn_percent>100||typeof v.near_limit!=='boolean'||typeof v.at_limit!=='boolean')throw malformed();
  return {used_minutes:v.used_minutes,max_minutes:v.max_minutes,percent:v.percent,warn_percent:v.warn_percent,near_limit:v.near_limit,at_limit:v.at_limit};
}
export function matchesBooking(s:Subscription,p:BookingPlan){
  return s.family_id===p.family_id&&s.child_id===p.child_id&&s.teacher_id===p.teacher_id&&s.package?.id===p.package.id&&s.package.key===p.package.key&&s.start_date===p.start_date&&s.schedule_tz===p.tz&&s.schedules.length===p.schedules.length&&s.schedules.every((x,i)=>x.tz===p.tz&&x.weekday===p.schedules[i]?.weekday&&x.start_local===p.schedules[i]?.start_local)&&s.status==='active'&&s.replaces_subscription_id===p.replaces_subscription_id&&s.id!==p.replaces_subscription_id;
}

/** Financial acknowledgement only; never derive a price from the current package list. */
export function matchesBookingMoney(s:Subscription,p:BookingPlan):boolean{
  if(!validMoney(s.agreed_amount))return false;
  const kept=p.keptMoney;
  return kept===undefined||(s.agreed_amount===kept.agreed_amount&&nullableId(kept.price_list_id)&&s.price_list_id===kept.price_list_id);
}

export const MANUAL_STOP_REASONS=STOP_REASON_KEYS.filter(k=>!SYSTEM_STOP_REASONS.includes(k));
export function lifecycleState(s:Subscription,kind:LifecycleKind){
  if(kind==='pause')return s.status==='active';
  if(kind==='stop')return s.status==='active'||s.status==='paused';
  if(kind==='resume')return s.status==='paused'&&s.pause_reservation_state==='held';
  return kind==='rereserve'&&s.status==='paused'&&s.pause_reservation_state==='released';
}
export const heldCanResume=(s:Subscription,now=new Date())=>isIsoDate(s.pause_hold_until)&&s.pause_hold_until>localDate(now,CAIRO_TZ);
export const validReturnDate=(date:unknown,now=new Date())=>isIsoDate(date)&&date>localDate(now,CAIRO_TZ)&&date<=addDays(localDate(now,CAIRO_TZ),366);
/** Ahmed 29 Nov 2026: the hold end follows the agreement with the family (optional; empty = the default hold). */
export const validHoldUntil=(date:unknown,now=new Date())=>isIsoDate(date)&&date>=addDays(localDate(now,CAIRO_TZ),2)&&date<=addDays(localDate(now,CAIRO_TZ),366);
export function lifecycleRequest(s:Subscription,a:LifecycleAction,allowOverride:boolean,teacher?:Teacher,now=new Date()):{body:Record<string,unknown>;intent:LifecycleIntent}|null{
  if(!lifecycleState(s,a.kind)||!nonempty(s.id)||!instant(s.updated_at))return null;
  const version={expected_updated_at:s.updated_at},today=localDate(now,CAIRO_TZ);
  if(a.kind==='pause'){
    if(!validReturnDate(a.return_date,now)||!validNote(a.note))return null;
    if(a.hold_until!==undefined&&a.hold_until!==''&&!validHoldUntil(a.hold_until,now))return null;
    return {body:{...version,return_date:a.return_date,...(a.hold_until?{hold_until:a.hold_until}:{}),note:a.note.trim()||null},intent:{kind:a.kind,return_date:a.return_date}};
  }
  if(a.kind==='stop'){
    if(!oneOf(a.stop_reason_key,MANUAL_STOP_REASONS)||!validNote(a.note))return null;
    return {body:{...version,stop_reason_key:a.stop_reason_key,note:a.note.trim()||null},intent:{kind:a.kind,stop_reason_key:a.stop_reason_key,end_date:s.start_date>today?s.start_date:today}};
  }
  if(a.kind==='resume')return heldCanResume(s,now)?{body:version,intent:{kind:'resume'}}:null;
  if(a.kind!=='rereserve'||!s.package||!teacher||!validBookingTeacher(teacher)||teacher.id!==a.teacher_id||!isIanaZone(a.tz)||!Array.isArray(a.schedules)||a.schedules.length!==s.package.lessons_per_week||!a.schedules.every(x=>record(x)&&validWeekday(x.weekday)&&isLocalTime(x.start_local))||new Set(a.schedules.map(slotKey)).size!==a.schedules.length)return null;
  if(a.override_reason&&(!allowOverride||!oneOf(a.override_reason,CAPACITY_OVERRIDE_KEYS)))return null;
  if(a.override_reason&&!(a.override_note??'').trim())return null;
  const plan:BookingPlan={family_id:s.family_id,child_id:s.child_id,teacher_id:a.teacher_id,package:s.package,start_date:s.start_date>today?s.start_date:today,tz:canonicalZone(a.tz),schedules:sortedSlots(a.schedules),replaces_subscription_id:s.id,expected_updated_at:s.updated_at};
  // Resume released keeps the historical package and price even if the package is inactive.
  return {body:{...version,teacher_id:plan.teacher_id,tz:plan.tz,schedules:plan.schedules,...(a.override_reason?{capacity_override_reason_key:a.override_reason,...(a.override_note?{capacity_override_note:a.override_note}:{})}:{})},intent:{kind:'rereserve',plan}};
}

export const CONFLICT_STATUSES=['open','resolved','cancelled'] as const;
export const CONFLICT_RESOLUTIONS=['makeup','regenerated','dismissed','subscription_closed','family_anonymized'] as const;
export const defaultConflicts=():ConflictQuery=>({status:'open',subscription_id:''});
export const validConflictQuery=(q:ConflictQuery)=>oneOf(q.status,CONFLICT_STATUSES)&&(q.subscription_id===''||nonempty(q.subscription_id));
export const orderedConflicts=(rows:readonly LessonConflict[])=>[...rows].sort((a,b)=>a.starts_at.localeCompare(b.starts_at)||a.id.localeCompare(b.id));
export function parseConflict(v:unknown):LessonConflict{
  if(!record(v)||!nonempty(v.id)||!nonempty(v.subscription_id)||!nonempty(v.family_id)||!nonempty(v.schedule_id)||!isIsoDate(v.local_date)||!nonempty(v.teacher_id)||!minute(v.starts_at)||!oneOf(v.duration_min,LESSON_MINUTES)||!oneOf(v.reason_key,CONFLICT_REASON_KEYS)||!oneOf(v.status,CONFLICT_STATUSES)||!instant(v.opened_at)||!(v.resolution_key===null||oneOf(v.resolution_key,CONFLICT_RESOLUTIONS))||!nullableId(v.resolved_lesson_id)||!nullableInstant(v.resolved_at)||!instant(v.updated_at))throw malformed();
  // Historical conflict notes are deliberately never retained or displayed (including write roles).
  return {id:v.id,subscription_id:v.subscription_id,family_id:v.family_id,schedule_id:v.schedule_id,local_date:v.local_date,teacher_id:v.teacher_id,starts_at:v.starts_at,duration_min:v.duration_min,reason_key:v.reason_key,status:v.status,opened_at:v.opened_at,resolution_key:v.resolution_key,resolved_lesson_id:v.resolved_lesson_id,resolved_at:v.resolved_at,updated_at:v.updated_at,cairo:parseCairo(v.cairo)};
}
export function conflictRequest(c:LessonConflict,a:ConflictAction,sub?:ConflictSubscription,teachers:readonly Teacher[]=[],now=new Date()):{body:Record<string,unknown>;intent:ConflictIntent}|null{
  if(c.status!=='open'||!nonempty(c.id)||!instant(c.updated_at))return null;
  const version={expected_updated_at:c.updated_at};
  if(a.action==='dismiss')return validNote(a.note)?{body:{...version,action:a.action,note:a.note.trim()||null},intent:{action:a.action}}:null;
  if(a.action!=='makeup'&&a.action!=='regenerate')return null;
  if(!sub||sub.id!==c.subscription_id||sub.family_id!==c.family_id||sub.status!=='active'||!nonempty(sub.teacher_id))return null;
  if(a.action==='regenerate')return futureMinute(c.starts_at,now)?{body:{...version,action:a.action},intent:{action:a.action,starts_at:c.starts_at,teacher_id:sub.teacher_id}}:null;
  if(!futureMinute(a.starts_at,now)||(a.teacher_id!==undefined&&(!nonempty(a.teacher_id)||!teachers.some(t=>t.id===a.teacher_id&&validBookingTeacher(t)))))return null;
  return {body:{...version,action:a.action,starts_at:a.starts_at,...(a.teacher_id===undefined?{}:{teacher_id:a.teacher_id})},intent:{action:a.action,starts_at:a.starts_at,teacher_id:a.teacher_id??sub.teacher_id}};
}
export function sameConflict(a:LessonConflict,b:LessonConflict){
  return a.id===b.id&&a.subscription_id===b.subscription_id&&a.family_id===b.family_id&&a.schedule_id===b.schedule_id&&a.local_date===b.local_date&&a.teacher_id===b.teacher_id&&a.starts_at===b.starts_at&&a.duration_min===b.duration_min&&a.reason_key===b.reason_key&&a.opened_at===b.opened_at;
}
export function assertConflictAck(old:LessonConflict,c:LessonConflict,intent:ConflictIntent){
  const key=intent.action==='regenerate'?'regenerated':intent.action==='dismiss'?'dismissed':'makeup';
  if(!sameConflict(old,c)||c.status!=='resolved'||c.resolution_key!==key||c.updated_at<=old.updated_at||c.resolved_at===null||c.resolved_at!==c.updated_at||(intent.action==='dismiss'?c.resolved_lesson_id!==null:!nonempty(c.resolved_lesson_id)))throw malformed();
}
export function assertConflictLesson(c:LessonConflict,l:Lesson,intent:Exclude<ConflictIntent,{action:'dismiss'}>){
  if(l.id!==c.resolved_lesson_id||l.subscription_id!==c.subscription_id||l.family_id!==c.family_id||l.teacher_id!==intent.teacher_id||l.starts_at!==intent.starts_at||l.duration_min!==c.duration_min||l.status!=='scheduled'||l.schedule_id!==(intent.action==='regenerate'?c.schedule_id:null)||l.local_date!==(intent.action==='regenerate'?c.local_date:null))throw malformed();
}
