import type { Me } from '../../../web/api';
import { formatDate, formatInstant } from '../../../web/format';
import { labelFor } from '../../../web/labels';
import { StatusBadge } from '../../../web/components';
import { inFamilyNamesScope, readFamilyNames, seeMoney, seeNotes } from './client';
import { MoneyDisplay } from './MoneyDisplay';
import { SubscriptionSchedule } from './SubscriptionSchedule';
import type { FamilyNames, Subscription, SubscriptionLabels } from './types';
export function SubscriptionDetail({me,subscription:s,labels,family}:{me:Me;subscription:Subscription;labels:SubscriptionLabels;family:FamilyNames|null}){
  const visible=family&&family.id===s.family_id&&readFamilyNames(me)&&inFamilyNamesScope(me,family)?family:null;
  return <><section className="card"><h3>تفاصيل الاشتراك</h3><dl className="sub-details">
    <dt>الاشتراك</dt><dd dir="ltr">{s.id}</dd><dt>الأسرة</dt><dd>{visible?.parent_name??s.family_id}</dd><dt>الطفل</dt><dd>{visible?.children.find(c=>c.id===s.child_id)?.name??s.child_id}</dd><dt>المدرس</dt><dd dir="ltr">{s.teacher_id}</dd>
    <dt>الباقة</dt><dd>{s.package?labelFor(labels.packages,s.package.key):'غير متاح'}</dd><dt>الحالة</dt><dd><StatusBadge>{labelFor(labels.subscription_statuses,s.status)}</StatusBadge></dd><dt>المصدر</dt><dd>{s.source==='manual'?'يدوي':'استيراد'}</dd>
    <dt>البداية</dt><dd>{formatDate(s.start_date)}</dd><dt>النهاية (غير شاملة)</dt><dd>{formatDate(s.end_date)}</dd><dt>المنطقة الزمنية</dt><dd dir="ltr">{s.schedule_tz}</dd><dt>الاشتراك السابق</dt><dd dir="ltr">{s.replaces_subscription_id??'—'}</dd><dt>توليد الحصص حتى</dt><dd>{formatDate(s.lessons_generated_until)}</dd>
    {seeMoney(me)&&<><dt>المبلغ المتفق عليه</dt><dd><MoneyDisplay me={me} amount={s.agreed_amount} currency={s.currency}/></dd></>}
    {s.status==='paused'&&<><dt>حالة حجز المكان</dt><dd>{s.pause_reservation_state==='held'?'المكان محجوز':s.pause_reservation_state==='released'?'المكان اتحرر':'غير متاح'}</dd><dt>تاريخ الإيقاف المؤقت</dt><dd>{formatInstant(s.paused_at)}</dd><dt>تاريخ الرجوع</dt><dd>{formatDate(s.pause_return_date)}</dd><dt>نهاية حجز المكان</dt><dd>{formatDate(s.pause_hold_until)}</dd><dt>تاريخ التنبيه</dt><dd>{formatDate(s.pause_warning_on)}</dd><dt>تاريخ تحرير المكان</dt><dd>{formatDate(s.pause_released_on)}</dd></>}
    {s.stop_reason_key&&<><dt>سبب التوقف</dt><dd>{labelFor(labels.stop_reasons,s.stop_reason_key)}</dd></>}
    {seeNotes(me)&&s.pause_note&&s.pause_note!=='[REDACTED]'&&<><dt>ملاحظة الإيقاف المؤقت</dt><dd className="sub-note">{s.pause_note}</dd></>}
    {seeNotes(me)&&s.stop_note&&s.stop_note!=='[REDACTED]'&&<><dt>ملاحظة التوقف</dt><dd className="sub-note">{s.stop_note}</dd></>}
  </dl></section><SubscriptionSchedule schedules={s.schedules}/></>;
}
