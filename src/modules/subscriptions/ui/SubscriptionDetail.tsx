// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import type { Me } from '../../../web/api';
import { formatDate } from '../../../web/format';
import { labelFor } from '../../../web/labels';
import { NamedId, NameText, StatusBadge } from '../../../web/components';
import { shortId, useDirectory } from '../../../web/directory';
import { inFamilyNamesScope, readFamilyNames, seeMoney, seeNotes } from './client';
import { PauseReservation } from './PauseReservation';
import { MoneyDisplay } from './MoneyDisplay';
import { SubscriptionSchedule } from './SubscriptionSchedule';
import type { FamilyNames, Subscription, SubscriptionLabels } from './types';
export function SubscriptionDetail({me,subscription:s,labels,family}:{me:Me;subscription:Subscription;labels:SubscriptionLabels;family:FamilyNames|null}){
  const teacherName=useDirectory(me,[]).teacher(s.teacher_id);
  const visible=family&&family.id===s.family_id&&readFamilyNames(me)&&inFamilyNamesScope(me,family)?family:null;
  return <><section className="card"><h3>تفاصيل الاشتراك</h3><dl className="sub-details">
    <dt>الاشتراك</dt><dd><NamedId name={s.package?labelFor(labels.packages,s.package.key):null} id={s.id}/></dd><dt>الأسرة</dt><dd><NameText>{visible ? (visible.parent_name??'بدون اسم') : <span className="named-id" title={s.family_id}>{s.family_id}</span>}</NameText></dd><dt>الطفل</dt><dd><NameText>{visible?.children.find(c=>c.id===s.child_id)?.name??<span className="named-id" title={s.child_id}>{s.child_id}</span>}</NameText></dd><dt>المدرس</dt><dd>{teacherName?<bdi>{teacherName}</bdi>:<span dir="ltr" title={s.teacher_id}>{shortId(s.teacher_id)}</span>}</dd>
    <dt>الباقة</dt><dd>{s.package?labelFor(labels.packages,s.package.key):'غير متاح'}</dd><dt>الحالة</dt><dd><StatusBadge>{labelFor(labels.subscription_statuses,s.status)}</StatusBadge></dd><dt>المصدر</dt><dd>{s.source==='manual'?'يدوي':'استيراد'}</dd>
    <dt>البداية</dt><dd>{formatDate(s.start_date)}</dd><dt>النهاية (غير شاملة)</dt><dd>{formatDate(s.end_date)}</dd><dt>المنطقة الزمنية</dt><dd dir="ltr">{s.schedule_tz}</dd><dt>الاشتراك السابق</dt><dd>{s.replaces_subscription_id?<NamedId id={s.replaces_subscription_id}/>:'—'}</dd><dt>توليد الحصص حتى</dt><dd>{formatDate(s.lessons_generated_until)}</dd>
    {seeMoney(me)&&<><dt>المبلغ المتفق عليه</dt><dd><MoneyDisplay me={me} amount={s.agreed_amount} currency={s.currency}/></dd></>}
    <PauseReservation subscription={s}/>
    {s.stop_reason_key&&<><dt>سبب التوقف</dt><dd>{labelFor(labels.stop_reasons,s.stop_reason_key)}</dd></>}
    {seeNotes(me)&&s.pause_note&&s.pause_note!=='[REDACTED]'&&<><dt>ملاحظة الإيقاف المؤقت</dt><dd className="sub-note">{s.pause_note}</dd></>}
    {seeNotes(me)&&s.stop_note&&s.stop_note!=='[REDACTED]'&&<><dt>ملاحظة التوقف</dt><dd className="sub-note">{s.stop_note}</dd></>}
  </dl></section><SubscriptionSchedule schedules={s.schedules}/></>;
}
