// «صحة السيستم» (T10-07): owner/admin only. Observational: opening the page never writes or retries anything.
import './reports.css';
import type { Me } from '../../../web/api';
import { PageHeader } from '../../../web/ui/components';
import { StatusPill, type StatusTone } from '../../../web/ui/status/StatusPill';
import { formatInstant } from '../../../web/format';
import { ListView } from '../../../web/list/ListView';
import { useResource } from '../../../web/useResource';
import { canReadSystemHealth, loadSystemHealth, type CronSignal, type HealthStatus } from './client';
import { NumberValue, ReportResult } from './ReportComponents';
import { ScreenContainer } from '../../../web/ui/ViewContainer';
import { RefreshButton } from '../../../web/ui/actions/RefreshButton';
import { FormNotices } from '../../../web/form';
// مقياس 7 ديسمبر (دفعة التوحيد ٢): نفس الوسم الموحّد ودرجاته الخمس — سليم أخضر · متأخر أصفر ·
// فشل أحمر · مش معروف محايد (بلا درجة = رمادي الوسم). مفيش كلاس محلي بيلوّن الشارة بعد كده.
const HEALTH_TONES: Record<HealthStatus, StatusTone | undefined> = { ok: 'success', stale: 'warning', failed: 'danger', unknown: undefined };

const STATUS_LABEL:Record<HealthStatus,string>={ok:'سليم',stale:'متأخر',failed:'فيه فشل',unknown:'مش معروف'};
const Status=({s,label}:{s:HealthStatus;label?:string})=><StatusPill tone={HEALTH_TONES[s]}>{label??STATUS_LABEL[s]}</StatusPill>;
const hours=(ms:number|null)=>ms===null?null:Math.round(ms/36e5*10)/10;
export function SystemHealth({me}:{me:Me}){
  if(!canReadSystemHealth(me))return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  return <Screen me={me}/>;
}
function Screen({me}:{me:Me}){
  const data=useResource('system-health',s=>loadSystemHealth(me,s));
  return <ScreenContainer className="reports-screen" width="reading" dir="rtl"><PageHeader action={<RefreshButton onClick={data.reload} />}><p className="reports-intro">المهام الدورية والأحداث والمهام المجدولة والأرقام اليومية. أي فشل بيطلع كمان مهمة تنبيه للإدارة.</p></PageHeader>
    <ReportResult resource={data.resource} reload={data.reload}>{r=><>
      <p className="reports-period">آخر قراءة: {formatInstant(r.asOf)}</p>
      <ListView label="المهام الدورية" rows={[{label:'كل 5 دقايق',c:r.cron.every5m},{label:'اليومي',c:r.cron.daily}]} rowKey={x=>x.label} tableLayout="plain" columns={[
        {key:'schedule',label:'الجدول',headerScope:'col',rowHeader:true,render:(x:{label:string;c:CronSignal})=>x.label},
        {key:'status',label:'الحالة',headerScope:'col',render:x=><Status s={x.c.status}/>},
        {key:'last',label:'آخر نجاح',headerScope:'col',render:x=>x.c.lastSuccessAt?formatInstant(x.c.lastSuccessAt):'مش متاح'},
        {key:'age',label:'من قد إيه',headerScope:'col',render:x=><NumberValue value={hours(x.c.ageMs)} unit="ساعة"/>},
        {key:'limit',label:'الحد',headerScope:'col',render:x=><NumberValue value={hours(x.c.thresholdMs)} unit="ساعة"/>}
      ]}/>
      <div className="reports-metric-grid">
        <article className="reports-metric"><h4>الأحداث</h4><Status s={r.events.status}/><p data-events>فشلت نهائيًا: <NumberValue value={r.events.failed}/>{r.events.failed !== null && r.events.failed > 0 ? ' (خلصت، ومش هتتعاد لوحدها)' : ''} · مستنية إعادة: <NumberValue value={r.events.retryable}/></p>{r.events.failed !== null && r.events.failed > 0 && <FormNotices items={[{ key: 'reports-status', tone: 'reports', role: 'status', data: { 'data-events-dead': '' }, content: <>الأحداث اللي فشلت نهائيًا استنفدت محاولاتها، والنظام مش هيعيدها لوحده — والعداد اللي جانبها («مستنية إعادة») بيعد اللي لسه في الطريق، مش دي. اتفتح تنبيه إداري بالأحداث دي: راجعه من «تنبيهات النظام المفتوحة» تحت. الشاشة دي للعرض بس، فلو الحدث لسه محتاج يتنفّذ اطلب من المسؤول التقني يعيده بالإيد.</> }]} />}</article>
        <article className="reports-metric"><h4>المهام المجدولة</h4><Status s={r.jobs.status}/><p>في الطابور: <NumberValue value={r.jobs.queued}/> · قيد التشغيل: <NumberValue value={r.jobs.running}/> · فشلت: <NumberValue value={r.jobs.failed}/></p></article>
        <article className="reports-metric"><h4>الأرقام اليومية</h4><Status s={r.dailyStats.status}/><p>مؤشرات مش محدثة: <NumberValue value={r.dailyStats.stale}/> من <NumberValue value={r.dailyStats.total}/></p></article>
        <article className="reports-metric"><h4>تنبيهات النظام المفتوحة</h4><Status s={r.alerts.status} label={r.alerts.status==='ok'?'سليم':'محتاج متابعة'}/><p data-alerts>{r.alerts.status==='ok'?'سليم':'يحتاج انتباه'} · مستحق النهارده: <NumberValue value={r.alerts.dueToday}/> · متأخر: <NumberValue value={r.alerts.overdue}/> · مخطط: <NumberValue value={r.alerts.planned}/></p></article>
      </div></>}</ReportResult>
  </ScreenContainer>;
}
