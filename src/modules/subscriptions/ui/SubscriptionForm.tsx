import { ActionButton, DateField, EmptyState, ErrorState, LabelSelect, LoadingState, LOCAL_ACTION, MutationError, Panel, SearchSelect, StatusNotice, ltrIsolate } from '../../../web/ui';
import { FormErrorSummary, TextArea, errorForId, useValidatedForm, validateFields } from '../../../web/form';
import { phaseRules } from '../../../shared/phase-rules';
import { useEffect, useState } from 'react';
import type { Me } from '../../../web/api';
import { CURRENCIES } from '../../../contracts/types';
import { useResource } from '../../../web/useResource';
import { formatDate, todayInCairo } from '../../../web/format';
import { moneyText } from '../../../shared/ui/money';
import { bookingClash, bookingFamily, bookingPackages, bookingPrice, bookingSnapshot, bookingTeachers, canBookSubscription, canChangeSubscription, canOverrideCapacity, getBookingCapacity, seePrices } from './client';
import { teacherChoices } from '../../../shared/teacher-choice';
import { labelFor, WEEKDAYS } from '../../../web/labels';
import { bookingBlockReason, bookingDraft, bookingPlan, canBackdateEntry, sameSlots } from './validation';
import { bookingFields, bookingScheduleProblem } from './booking-fields';
import { FamilyChildPicker } from './FamilyChildPicker';
import { PackagePicker } from './PackagePicker';
import { ScheduleEditor } from './ScheduleEditor';
import { CapacityOverride, CapacityWarning } from './CapacityWarning';
import { useBookingMutation } from './SubscriptionActions';
import type { BookingCapacity, BookingClashRow, BookingDraft, Subscription, SubscriptionLabels } from './types';
/**
 * D4 (٩ ديسمبر ٢٠٢٦): القفل ونصه والزر من مصدر واحد — الطور.
 *
 * العيب اللي الدالة دي بتقفله: النص كان مربوط بـ`submitDisabled` لوحده، والقفل ده بيبقى true في
 * `pending` و`reviewing` (الطلب في الطير) وفي `complete` كمان، مش بس في الأطوار اللي فيها مخرج
 * مراجعة (`stale` و`uncertain`). فالموظف كان بيقرأ «اضغط «مراجعة اشتراكات الطفل من النظام» تحت
 * الفورم» في تلات أطوار الزرار مش بيتـرسم فيها، ويدوّر على زرار مش موجود.
 *
 * الشرط اللي كان بيخلي القفل يظهر أو يختفي: النص بيظهر أول ما `submitDisabled` يبقى true،
 * فبيبان لو الرد ما وصلش قبل الرسم (طلب بطيء أو رفض بيرجع بعد لحظة) وبيختفي لو الرد رجع قبل
 * الرسم. عشان كده نفس البناء اتصرف مختلف بين محاولتين.
 *
 * القاعدة هنا: النص بيذكر المراجعة **بس** لما `showReview` (نفس الشرط اللي بيرسم الزرار)، وكل
 * طور مقفول تاني بيقول خطوة الموظف يقدر يعملها فعلًا. الدالة نقية: نفس الطور → نفس القفل.
 */
export function formLock(phase:string):{message:string|null;review:boolean}{
  const rules=phaseRules(phase);
  if(!rules.submitDisabled)return {message:null,review:false};
  if(rules.showReview)return {message:'الاشتراك مقفول بعد محاولة إرسال سابقة. اضغط «مراجعة اشتراكات الطفل من النظام» تحت الفورم، وبعدها جرّب تاني.',review:true};
  if(phase==='pending')return {message:'بنرسل الاشتراك… استنى لحد ما تظهر النتيجة.',review:false};
  if(phase==='reviewing')return {message:'بنراجع الاشتراك مع النظام… استنى لحد ما تظهر النتيجة.',review:false};
  if(phase==='complete')return {message:'الاشتراك اتسجل. جاري فتح صفحته.',review:false};
  return {message:'الاشتراك مقفول دلوقتي. حدّث الصفحة وجرّب تاني، ولو فضل مقفول كلّم الإدارة.',review:false};
}
/**
 * ٩ ديسمبر ٢٠٢٦ (قرار المالك): التحذير بيسمّي **إيه اللي بيتكرر بالظبط** — الباقة، المدرس، المواعيد —
 * ولو أكتر من واحد بيتذكروا كلهم. تحذير مش منع: الزرار بيفضل شغال.
 */
export function duplicateRepeats(s:Subscription,draft:BookingDraft):string[]{
  const out:string[]=[];
  if(s.package?.id===draft.package_id)out.push('نفس الباقة');
  if(s.teacher_id===draft.teacher_id)out.push('نفس المدرس');
  if(sameSlots(s.schedules.map(x=>({weekday:x.weekday,start_local:x.start_local})),draft.schedules))out.push('نفس المواعيد');
  return out;
}
export function duplicateText(s:Subscription,draft:BookingDraft,labels:SubscriptionLabels):string{
  const pkg=s.package?labelFor(labels.packages,s.package.key):'باقة مش محددة';
  const repeats=duplicateRepeats(s,draft);
  const what=repeats.length?`المتكرر: ${repeats.join(' و ')}.`:'مفيش تشابه في الباقة ولا المدرس ولا المواعيد، بس الفترتين متداخلتين.';
  // ٠٢٠٧: التحذير بيعرض رقم الاشتراك المقروء (SUB/YYYY/NNNNN) بدل الـULID — الـULID مش رقم بيتقال للأسرة.
  // ٩ ديسمبر ٢٠٢٦ (QA): كان لسه فيه طريق يطلّع الـULID — اشتراك قديم/مستورد بلا رقم. دلوقتي النص بيقول
  // إنه من غير رقم، ومابيطبعش المعرّف الداخلي أبدًا.
  const which=s.reference?`اشتراك ${ltrIsolate(s.reference)}`:'اشتراك قديم من غير رقم';
  return `الطفل عنده اشتراك نشط في نفس الفترة: ${pkg} · ${which} · من ${formatDate(s.start_date)} ${s.end_date?'لحد '+formatDate(s.end_date):'(مفتوح)'}. ${what} لو كمّلت، الطفل هياخد حصص من الاتنين والأسرة هتتحاسب مرتين.`;
}
/** نص تعارض المواعيد: بسمّي الطرف (باسم المدرس لو متاح) واليوم والساعة والتاريخ. */
export function clashText(c:BookingClashRow,teacherName:string|null):string{
  const who=c.side==='both'?'المدرس والطفل الاتنين عندهم حصة تانية':c.side==='teacher'?(teacherName?`المدرس ${teacherName} عنده حصة تانية`:'المدرس عنده حصة تانية'):'الطفل عنده حصة تانية';
  const day=WEEKDAYS[c.weekday]??'يوم غير محدد';
  return `${who} يوم ${day} الساعة ${c.start_local}${c.date?` (${formatDate(c.date)})`:''}. اختار ميعاد تاني.`;
}
export function SubscriptionForm({me,old,labels,onCancel,onSaved,onDirty,saveRef,onOpenFamily}:{me:Me;old?:Subscription;labels:SubscriptionLabels;onCancel:()=>void;onSaved:(s:Subscription,capacity?:BookingCapacity)=>void;onDirty?:(dirty:boolean)=>void;saveRef?:{current:(()=>Promise<boolean>)|null};onOpenFamily?:(id:string)=>void}){
  const [draft,setDraft]=useState(()=>bookingDraft(old)),[initial]=useState(()=>JSON.stringify(bookingDraft(old)));
  // B8-03: العلم يطلع للأب؛ تعديل المنطقة الزمنية التلقائي من الأسرة مش بيعدّ تغيير لوحده (الأسرة نفسها تغيير).
  const dirty=JSON.stringify(draft)!==initial;
  useEffect(()=>{onDirty?.(dirty);},[dirty]);
  useEffect(()=>()=>onDirty?.(false),[]);
  const allowed=old?canChangeSubscription(me,old):canBookSubscription(me);
  const families=useResource(allowed&&draft.family_id?draft.family_id:null,s=>bookingFamily(me,draft.family_id,s));
  const teachers=useResource(allowed?'booking-teachers':null,s=>bookingTeachers(me,s));
  const currentPackageId=old?.package?.id;
  const packages=useResource(allowed?'booking-packages:'+(currentPackageId??''):null,s=>bookingPackages(me,s,currentPackageId));
  const family=families.resource.status==='ready'?families.resource.data:null,teacher=teachers.resource.status==='ready'?teachers.resource.data.find(t=>t.id===draft.teacher_id):undefined,pkg=packages.resource.status==='ready'?packages.resource.data.find(p=>p.id===draft.package_id):undefined;
  const capacity=useResource(allowed&&teacher?teacher.id:null,s=>getBookingCapacity(me,teacher!.id,s));
  // عدد المواعيد المطلوب من الباقة — الفحص والشرط والزرار كلهم بيقروا نفس القيمة.
  const slotsNeeded=pkg?.lessons_per_week??0;
  // تحذير الاشتراك المكرر (٩ ديسمبر ٢٠٢٦، قرار المالك): اشتراك نشط لنفس الطفل على نفس الباقة ومداه بيتقاطع مع
  // البداية الجديدة. **تحذير مش منع** — أودو نفسه مابيمنعش، والاستبدال والتجديد بيدخلوا بنفس الشكل، فالمنع بيقفل
  // شغل حقيقي. اللي بيخلي الموظف ياخد باله: الغلطة بتدي الطفل حصص مضاعفة وتحمّل الأسرة مرتين.
  // القراءة بتبدأ بس لما الفورم يبقى جاهز للحفظ (نفس شرط الإرسال) وده شاشة إنشاء بس: مش بنسحب بيانات
  // على كل حرف بيكتبه الموظف، ولا في شاشة التغيير اللي بتقفل القديم وتحسب جديد.
  const siblingsKey=!old&&allowed&&canBookSubscription(me)&&draft.child_id&&draft.package_id?JSON.stringify([draft.child_id,draft.package_id,draft.start_date]):null;
  const siblings=useResource(siblingsKey,s=>bookingSnapshot(me,draft.child_id,s));
  // ٩ ديسمبر ٢٠٢٦ (قرار المالك): الشرط بقى **نفس الطفل + فترة متداخلة** بس — مش نفس الباقة.
  // الشرط القديم (نفس الباقة) كان بيسيب نفس المدرس أو نفس المواعيد بباقة تانية من غير أي تحذير،
  // والأسرة بتتحاسب مرتين. الباقة والمدرس والمواعيد بقوا تفاصيل بتتسمّى في التحذير مش شرط لظهوره.
  const duplicates=siblings.resource.status==='ready'?siblings.resource.data.rows.filter(s=>s.status==='active'&&s.child_id===draft.child_id&&s.id!==old?.id&&(s.end_date===null||s.end_date>draft.start_date)&&(!draft.end_date||s.start_date<draft.end_date)):[];
  // ٩ ديسمبر ٢٠٢٦: تعارض المواعيد المقترحة مع مواعيد المدرس والطفل — نفس فحص الحفظ، قبل الحفظ.
  const clashKey=!old&&allowed&&canBookSubscription(me)&&draft.child_id&&draft.teacher_id&&draft.package_id&&draft.tz&&draft.start_date&&slotsNeeded>0&&draft.schedules.length===slotsNeeded&&draft.schedules.every(s=>s.weekday>=0&&!!s.start_local)?JSON.stringify([draft.child_id,draft.teacher_id,draft.package_id,draft.tz,draft.start_date,draft.end_date,draft.schedules]):null;
  const clashes=useResource(clashKey,s=>bookingClash(me,{teacher_id:draft.teacher_id,child_id:draft.child_id,package_id:draft.package_id,tz:draft.tz,start_date:draft.start_date,end_date:draft.end_date,schedules:draft.schedules},s));
  // D1: السعر للعلم بس، بيتحسب على السيرفر بنفس دالة الإنشاء (باقة + عملة + تاريخ البداية).
  const price=useResource(allowed&&!old&&pkg&&draft.currency&&draft.start_date?'booking-price:'+pkg.id+'|'+draft.currency+'|'+draft.start_date:null,s=>bookingPrice(me,pkg!.id,draft.currency,draft.start_date,s));
  const mutation=useBookingMutation(me);
  const overrideAtLimit=capacity.resource.status==='ready'&&capacity.resource.data.at_limit;
  function update<K extends keyof BookingDraft>(key:K,value:BookingDraft[K]){setDraft(d=>({...d,[key]:value}));}
  // توقيت الأسرة هو الافتراضي لما التوقيت يكون فاضي (الزرار القديم لسه موجود للتغيير)
  useEffect(()=>{if(!old&&family?.timezone&&draft.tz==='')setDraft(d=>d.tz===''?{...d,tz:family.timezone!}:d);},[old,family?.timezone,draft.tz]);
  const plan=family&&teacher&&pkg?bookingPlan(draft,family,teacher,pkg,canOverrideCapacity(me),old,new Date(),canBackdateEntry(me)):null;
  // 9 ديسمبر 2026: الخانات بقت على عقد الحقول — الوصف في `booking-fields.ts`، والشاشة بتربط بس.
  // مفيش `invalid` ولا فوكس مكتوب هنا: الملخص وفوكس أول خانة غلط مسؤولية `useValidatedForm`.
  const specs=bookingFields({fixedFamily:!!old,slotsNeeded,needsBackdate:canBackdateEntry(me)&&!!draft.start_date&&draft.start_date<todayInCairo(),capacityOverride:canOverrideCapacity(me),overrideAtLimit});
  const problems=bookingScheduleProblem(draft,slotsNeeded);
  const form=useValidatedForm(specs,draft,values=>{void doSave(values);},problems);
  // الحفظ بيمشي بس بعد ما العقد يقبل الخانات؛ الفحص التاني (الخطة/السعة) مش خانة ناقصة، سببه في سطر التعطيل.
  async function doSave(values:BookingDraft=draft):Promise<boolean>{if(!allowed||!plan||!family||!teacher||!pkg||capacity.resource.status!=='ready')return false;const result=await mutation.run(values,family,teacher,pkg,old);if(result){onSaved(result.subscription,result.capacity);return true;}return false;}
  if(saveRef)saveRef.current=doSave;
  async function review(){const result=await mutation.review();if(result)onSaved(result);}
  if(!allowed)return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  // `locked` هنا معناه «الفورم متقفل للإرسال» = submitDisabled، مش «فيه طلب شغال» (ده `busy`).
  const lock=formLock(mutation.phase);
  const locked=mutation.submitDisabled;
  // QA: زرار التأكيد كان بيتقفل بصمت. أي قفل لازم يقول السبب وخطوة الإصلاح — والخطوة لازم تكون
  // موجودة على الشاشة فعلًا (D4): الزر بيتـرسم بنفس `lock.review` اللي النص بيوعد بيه.
  // B8-01: نص السطر حسب أول شرط ناقص، بالترتيب اللي في المواصفة.
  // 9 ديسمبر 2026 (قرار المالك): الخانة الناقصة ليها مصدر واحد — العقد والملخص.
  // الزرار بقى شغال والضغطة بتطلّع كل الخانات الناقصة مرة واحدة (بدل ما كان مقفول وبيقول سبب واحد في المرة).
  // السطر ده بقى للموانع اللي مش خانات: قفل الطور، فحص السعة، والبيانات المحمّلة اللي مش متطابقة.
  const fieldsOk=validateFields(specs,draft,problems).valid;
  // ٩ ديسمبر ٢٠٢٦: رفض السيرفر المربوط بخانة السبب بيظهر تحتها، مش كخطأ عام فوق الفورم.
  const overrideServerMessage=mutation.error&&mutation.error.text&&!draft.override_reason?mutation.error.text:undefined;
  const overrideBinding=overrideServerMessage?{...form.field('override_reason'),message:overrideServerMessage}:form.field('override_reason');
  // خانة الملاحظة بتربط بنفس العقد، وبتظهر بس لما المدرس واصل الحد (ساعتها الاتنين إجباريين).
  const noteBinding=overrideAtLimit?form.field('override_note'):undefined;
  const blockReason=lock.message?lock.message
    :teacher&&capacity.resource.status==='error'?'فحص سعة المدرس فشل، اضغط «إعادة المحاولة» اللي فوق.'
    :teacher&&capacity.resource.status!=='ready'?'استنى لحظة، بنجهز المواعيد المتاحة.'
    // شاشة التغيير: سطر التعطيل بيقول «مفيش تغيير» حتى لو العقد لسه فيه خانة مطلوبة،
    // لأن مفيش خانة جديدة الموظف بيملاها في التغيير — الرسالة الأدق هي «مفيش تغيير».
    :!plan&&(fieldsOk||!!old)?bookingBlockReason(draft,{family,teacher,pkg,today:todayInCairo(),canBackdate:canBackdateEntry(me)},old)
    :null;
  return <Panel variant="card"><h3>{old?'تغيير الاشتراك':'اشتراك جديد'}</h3>{old&&<p className="hint">هيتعمل اشتراك جديد ويتقفل القديم. بداية الجديد من النهارده أو بداية القديم لو لسه مبدأش. الحصص الماضية مش هتتغير.</p>}
    <form noValidate className="subscription-booking-form" onSubmit={form.onSubmit}><FormErrorSummary {...form.summary}/><FamilyChildPicker me={me} familyId={draft.family_id} childId={draft.child_id} family={family} disabled={locked} fixed={!!old} onFamily={id=>setDraft(d=>({...d,family_id:id,child_id:'',tz:''}))} onChild={id=>update('child_id',id)} bindings={{family:form.field('family_id'),child:form.field('child_id')}} onOpenFamily={onOpenFamily}/>
    {families.resource.status==='error'&&<ErrorState code={families.resource.code} read network={families.resource.network} retry={families.reload}/>}
    {draft.family_id&&families.resource.status==='loading'&&<LoadingState/>}
    {teachers.resource.status==='error'?<ErrorState code={teachers.resource.code} read network={teachers.resource.network} retry={teachers.reload}/>:teachers.resource.status!=='ready'?<LoadingState/>:<SearchSelect label="المدرس" emptyLabel="اختار المدرس" id={form.field('teacher_id').id} required={form.field('teacher_id').required} message={form.field('teacher_id').message} value={draft.teacher_id} disabled={locked} onChange={v=>setDraft(d=>({...d,teacher_id:v,override_reason:''}))} options={teacherChoices(teachers.resource.data)}/>}
    {packages.resource.status==='error'?<ErrorState code={packages.resource.code} read network={packages.resource.network} retry={packages.reload}/>:packages.resource.status!=='ready'?<LoadingState/>:<PackagePicker packages={packages.resource.data} currentPackageId={currentPackageId} value={draft.package_id} labels={labels.packages} disabled={locked} onChange={id=>update('package_id',id)} binding={form.field('package_id')}/>}
    {duplicates.map(s=><StatusNotice key={s.id} tone="warning" text={duplicateText(s,draft,labels)}/>)}
    {clashes.resource.status==='ready'&&clashes.resource.data.map(c=><StatusNotice key={`${c.slot}-${c.side}`} tone="warning" text={clashText(c,teacher?.name??null)}/>)}
    {!old&&<><DateField label="تاريخ البداية (القاهرة)" id={form.field('start_date').id} required={form.field('start_date').required} error={form.field('start_date').error} min={canBackdateEntry(me)?undefined:todayInCairo()} value={draft.start_date} disabled={locked} onChange={v=>update('start_date',v)}/><DateField label="تاريخ النهاية (اختياري)" id={form.field('end_date').id} error={form.field('end_date').error} min={draft.start_date||undefined} value={draft.end_date} disabled={locked} onChange={v=>update('end_date',v)}/><p className="hint">النهاية غير شاملة: مفيش حصة هتتولد يوم النهاية أو بعده. سيبه فاضي لو الاشتراك مفتوح.</p>{canBackdateEntry(me)&&draft.start_date&&draft.start_date<todayInCairo()&&<TextArea label="سبب الإدخال بأثر رجعي (إلزامي)" id={form.field('backdate_reason').id} required={form.field('backdate_reason').required} error={form.field('backdate_reason').error} value={draft.backdate_reason} disabled={locked} reason={locked ? 'الاشتراك متقفل — افتحه للتعديل.' : null} maxLength={300} onChange={v=>update('backdate_reason',v)} help="الاشتراك هيبدأ في الماضي. السبب بيتسجل في السجل، والحصص القديمة مش هتتولد لوحدها — بتتولد من زرار «توليد حصص بأثر رجعي» في شاشة الاشتراك."/>}<LabelSelect label="عملة الاشتراك (محتاجة تأكيد المالك)" emptyLabel="اختار العملة بنفسك" id={form.field('currency').id} required={form.field('currency').required} message={form.field('currency').message} value={draft.currency} disabled={locked} onChange={v=>update('currency',v)} options={CURRENCIES.map(c=>({key:c,label:c}))}/>{seePrices(me)&&price.resource.status==='ready'&&(price.resource.data?<p className="hint">السعر من قائمة الأسعار: <span className="money" dir="ltr">{moneyText(price.resource.data.amount,price.resource.data.currency)}</span> · ساري من {formatDate(price.resource.data.effective_from)}</p>:<EmptyState message="مفيش سعر ساري للباقة دي بالعملة دي من تاريخ البداية. الفاتورة هتوقف لحد ما السعر يتحدد في قائمة الأسعار."/>)}</>}
    {family?.timezone&&!old&&<ActionButton type="button" shape="legacy" disabled={locked} label={`استخدام توقيت الأسرة (${family.timezone})`} onClick={()=>update('tz',family.timezone!)} />}
    <ScheduleEditor slots={draft.schedules} count={pkg?.lessons_per_week??0} hasPackage={!!pkg} tz={draft.tz} disabled={locked} slotErrors={draft.schedules.map((_,i)=>errorForId(form.result,`booking-slot-weekday-${i}`)?.message??errorForId(form.result,`booking-slot-start-${i}`)?.message)} groupMessage={errorForId(form.result,'booking-slot-0')?.message} tzBinding={form.field('tz')} onChange={s=>update('schedules',s)} onZone={tz=>update('tz',tz)}/>
    {capacity.resource.status==='ready'?<CapacityWarning capacity={capacity.resource.data}/>:capacity.resource.status==='error'?<ErrorState code={capacity.resource.code} read network={capacity.resource.network} retry={capacity.reload}/>:teacher?<LoadingState/>:null}
    <CapacityOverride me={me} binding={overrideBinding} noteBinding={noteBinding} value={draft.override_reason} note={draft.override_note} disabled={locked} onChange={v=>update('override_reason',v)} onNote={v=>update('override_note',v)}/>
    {!overrideServerMessage&&<MutationError state={mutation.error}/>}
    {mutation.busy&&<LoadingState/>}{blockReason&&<p className="hint" id="booking-block-reason" role="status">{blockReason}</p>}<div className="screen-actions"><ActionButton type="submit" shape="legacy" className="primary-action" disabled={mutation.busy||!!blockReason} title={blockReason??undefined} aria-describedby={blockReason?'booking-block-reason':undefined} label={old?'تأكيد تغيير الاشتراك':'تأكيد إنشاء الاشتراك'} onClick={e=>{if(blockReason)e.preventDefault();}} /><ActionButton type="button" shape="legacy" disabled={mutation.busy} label="رجوع" onClick={onCancel} /></div></form>

    {lock.review&&<ActionButton shape="legacy" reasonVisible={false} label="مراجعة اشتراكات الطفل من النظام" action={LOCAL_ACTION} onClick={()=>void review()} />}</Panel>;
}
