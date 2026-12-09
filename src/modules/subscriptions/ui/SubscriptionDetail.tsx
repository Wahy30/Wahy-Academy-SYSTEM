// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { Panel, headerTone, NamedId, NameText, StatusBadge, LoadingState, StatusPill, LinkButton, SkeletonRows } from '../../../web/ui';
import type { Me } from '../../../web/api';
import { FormViewLayout, FormSheet, RecordStatusBar } from '../../../web/form';
import { formatDate } from '../../../web/format';
import { labelFor } from '../../../web/labels';
import { CAPACITY_OVERRIDE_LABELS, SUBSCRIPTION_TONES } from '../keys';
import { shortId, useDirectory } from '../../../web/directory';
import { inFamilyNamesScope, readFamilyNames, seeMoney, seeNotes } from './client';
import { PauseReservation } from './PauseReservation';
import { MoneyDisplay } from './MoneyDisplay';
import { SubscriptionSchedule } from './SubscriptionSchedule';
import type { FamilyNames, Subscription, SubscriptionLabels } from './types';
// ٧ ديسمبر ٢٠٢٦ (مراجع الواجهة): «الحصص متجهزة لحد» قيمة عامة للنظام (lessons_generated_until) كانت بتتعرض
// كإنها خاصة بالاشتراك، فنفس التاريخ بيظهر على اشتراكات مختلفة. اتشالت من الشاشة؛ الحقل فضل في الـAPI.
export function SubscriptionDetail({me,subscription:s,labels,family,familyPending=false,onOpen,previous}:{me:Me;subscription:Subscription;labels:SubscriptionLabels;family:FamilyNames|null;familyPending?:boolean;onOpen?:(id:string)=>void;previous?:PreviousRef}){
  const dir=useDirectory(me,[]),teacherName=dir.teacher(s.teacher_id),wait=<LoadingState variant="text" as="span" className="muted" />,unavailable=(id:string)=><span title={id}>مش متاح</span>;
  const visible=family&&family.id===s.family_id&&readFamilyNames(me)&&inFamilyNamesScope(me,family)?family:null;
  // ٧ ديسمبر ٢٠٢٦ (ميوس): «جارٍ التحميل» كانت بتفضل للأبد لما الحساب مش مسموح له يقرا أسماء الأسر أصلًا
  // (الطلب مابيتبعتش فالحالة تفضل loading). الانتظار بقى للحالة اللي ليها طلب فعلًا، وغير كده «مش متاح».
  const namesPending=readFamilyNames(me)&&familyPending;
  // موجة ٤: الحالة في شريط الحالة بس (قاعدة أحمد 7 ديسمبر) — مفيش بادج تاني بيعيدها جوه التفاصيل.
  const states = labels.subscription_statuses.map(l => ({ key: l.key, label: l.label }));
  return <FormViewLayout statusbar={<RecordStatusBar steps={states} active={s.status} tone={headerTone(s.status)} label="حالة الاشتراك" />}><FormSheet><Panel><h3>تفاصيل الاشتراك</h3><dl className="sub-details">
    {/* ٩ ديسمبر ٢٠٢٦: الرقم والباقة كانوا ملزوقين في خلية واحدة بلا فاصل («SUB/2026/00178باقة…»). الرقم لوحده هنا، والباقة ليها صفها. */}<dt>الاشتراك</dt><dd>{s.reference?<bdi dir="ltr" className="subscription-reference" title={s.id}>{s.reference}</bdi>:<span className="muted" title={s.id}>بدون رقم</span>}</dd><dt>الأسرة</dt><dd><NameText>{visible ? (visible.parent_name??'بدون اسم') : namesPending?wait:unavailable(s.family_id)}</NameText></dd><dt>الطفل</dt><dd><NameText>{visible?.children.find(c=>c.id===s.child_id)?.name??(visible===null&&namesPending?wait:unavailable(s.child_id))}</NameText></dd><dt>المدرس</dt><dd>{teacherName?<bdi>{teacherName}</bdi>:dir.teachersReady?unavailable(s.teacher_id):wait}</dd>
    <dt>الباقة</dt><dd>{s.package?<bdi dir="auto">{labelFor(labels.packages,s.package.key)}</bdi>:'مش متاح'}</dd><dt>المصدر</dt><dd>{s.source==='manual'?'يدوي':'استيراد'}</dd>
    <dt>البداية</dt><dd>{formatDate(s.start_date)}</dd><dt>النهاية</dt><dd>{s.end_date?`${formatDate(s.end_date)} (غير شاملة)`:'مفتوح'}</dd><dt>المنطقة الزمنية</dt><dd dir="ltr">{s.schedule_tz}</dd>{s.replaces_subscription_id&&<><dt>الاشتراك السابق</dt><dd><PreviousSubscription id={s.replaces_subscription_id} onOpen={onOpen} previous={previous}/></dd></>}
    {s.capacity_override&&<><dt>استثناء حد الساعات</dt><dd>{CAPACITY_OVERRIDE_LABELS[s.capacity_override.reason_key as keyof typeof CAPACITY_OVERRIDE_LABELS]??s.capacity_override.reason_key}{s.capacity_override.note?` — ${s.capacity_override.note}`:''}{s.capacity_override.by?` — بواسطة ${s.capacity_override.by}`:''}{` في ${formatDate(s.capacity_override.at)}`}</dd></>}
    {seeMoney(me)&&<><dt>المبلغ المتفق عليه</dt><dd><MoneyDisplay me={me} amount={s.agreed_amount} currency={s.currency}/></dd></>}
    <PauseReservation subscription={s}/>
    {s.stop_reason_key&&<><dt>سبب التوقف</dt><dd>{labelFor(labels.stop_reasons,s.stop_reason_key)}</dd></>}
    {seeNotes(me)&&s.pause_note&&s.pause_note!=='[REDACTED]'&&<><dt>ملاحظة الإيقاف المؤقت</dt><dd className="sub-note">{s.pause_note}</dd></>}
    {seeNotes(me)&&s.stop_note&&s.stop_note!=='[REDACTED]'&&<><dt>ملاحظة التوقف</dt><dd className="sub-note">{s.stop_note}</dd></>}
  </dl></Panel><SubscriptionSchedule schedules={s.schedules}/></FormSheet></FormViewLayout>;
}

// ٩ ديسمبر ٢٠٢٦ (QA على البيلد الحي): الخانة كانت بتعرض النص الحرفي «اشتراك سابق» بدل رقم الاشتراك،
// فالموظف مش عارف هو بديل إيه. الرقم بيتجاب في DetailLoader (اللي عنده useResource أصلًا) وبيوصل هنا كـprop —
// عشان التفاصيل تفضل بلا استيراد web جديد.
export type PreviousRef = {state:'loading'}|{state:'ready';reference:string|null}|{state:'missing'}|{state:'error'};
function PreviousSubscription({id,onOpen,previous}:{id:string;onOpen?:(id:string)=>void;previous?:PreviousRef}){
  const p=previous??{state:'loading' as const};
  // ٩ ديسمبر ٢٠٢٦ (قرار الصياغة): اللي لسه بيتحمّل مبيعرضش نص خالص — سكيلتون بس، لأن أي كلمة بتدّعي إن فيه بيانات.
  if(p.state==='loading')return <span role="status" aria-busy="true" aria-label="جارٍ التحميل"><SkeletonRows rows={1}/></span>;
  if(p.state==='missing')return <span className="muted">الاشتراك السابق مش موجود</span>;
  if(p.state==='error')return <span className="muted">مش قادر أعرض الاشتراك السابق</span>;
  if(!p.reference)return <span className="muted">الاشتراك السابق بدون رقم</span>;
  return onOpen?<LinkButton type="button" onClick={()=>onOpen(id)}><bdi dir="ltr" className="subscription-reference">{p.reference}</bdi></LinkButton>:<bdi dir="ltr" className="subscription-reference">{p.reference}</bdi>;
}
