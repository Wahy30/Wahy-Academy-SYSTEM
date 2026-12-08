// شاشة «أعمار الديون» (بند م20): جدول لكل أسرة بالشرائح 0–30 / 31–60 / 61–90 / +90 يوم، من تاريخ الاستحقاق
// (ولو الفاتورة من غير استحقاق، من تاريخ الفاتورة). قراءة بس — مفيش أي زرار كتابة في الشاشة.
import { Panel } from '../../../web/ui/Panel';
import './billing.css';
import { useState } from 'react';
import type { Me } from '../../../web/api';
import { ListView } from '../../../web/list/ListView';
import { useResource } from '../../../web/useResource';
import { Result, Table } from './parts';
import { Money } from '../../../shared/ui/MoneyView';
import { AGING_BUCKETS, canReadAging, loadAging, type AgingBucket, type AgingCur, type AgingRow } from './aging-client';
import { DateField, ErrorState, PageHeader, UnavailablePage } from '../../../web/ui/components';
import { formatDate } from '../../../web/format';
import { useToolbar } from '../../../web/shell/ControlPanel';
import { ScreenContainer } from '../../../web/ui/ViewContainer';
import { LabelSelect } from '../../../web/ui/components';
import { FormNotices } from '../../../web/form';

const BUCKET_LABELS: Record<AgingBucket, string> = { not_due: 'غير مستحقة', '0_30': '0–30 يوم', '31_60': '31–60 يوم', '61_90': '61–90 يوم', over_90: 'أكتر من 90 يوم' };
// تاريخ النهاردة بتوقيت القاهرة — نفس الافتراضي على السيرفر، عشان الشاشة ما تطلبش تاريخ مختلف كل مرة.
const cairoToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

export function AgingReport({ me }: { me: Me }) {
  if (!canReadAging(me)) return <UnavailablePage title="أعمار الديون" need="محتاجة صلاحية قراءة أعمار الديون — للمالك والمحاسب." />;
  const [currency, setCurrency] = useState<AgingCur>('USD'), [asOf, setAsOf] = useState(cairoToday());
  const [start, setStart] = useState(''), [end, setEnd] = useState('');
  const valid = isDate(asOf) && (!start || isDate(start)) && (!end || isDate(end)) && (!start || !end || start <= end);
  const { resource, reload } = useResource(
    valid ? ['aging', me.user.id, currency, asOf, start, end].join(':') : null,
    (s) => loadAging(me, { currency, as_of: asOf, period_start: start, period_end: end }, s),
  );
  // حاوية واحدة (قرار أحمد 8 ديسمبر 2026): العملة والتواريخ في شريط التحكم بدل سطر فوق الجدول.
  useToolbar({
    filters: <>
      <LabelSelect label="العملة" allowEmpty={false} value={currency} onChange={v => setCurrency(v as AgingCur)} options={[{key:'USD',label:'دولار (USD)'},{key:'EGP',label:'جنيه (EGP)'}]}/>
      <DateField label="التقرير لحد يوم" value={asOf} onChange={setAsOf} />
      <DateField label="من (اختياري)" value={start} onChange={setStart} />
      <DateField label="إلى (اختياري)" value={end} onChange={setEnd} />
    </>,
  }, JSON.stringify([currency, asOf, start, end, valid]));
  return <ScreenContainer className="billing-screen" width="reading">
    <PageHeader>
      <p className="billing-intro">باقي كل فاتورة غير مسددة مقسوم على شرائح حسب عدد الأيام من تاريخ الاستحقاق. الدولار والجنيه منفصلين ومبيجمعوش مع بعض. الفاتورة اللي ميعادها لسه مجاش بتظهر في شريحة «غير مستحقة» لوحدها، مش مع المتأخر.</p>
    </PageHeader>
    <Panel variant="billing" aria-label="أعمار الديون">
      <p className="hint">«من/إلى» بيفلتروا على تاريخ ترحيل الفاتورة في الدفتر. من غيرهم التقرير بيشمل الفواتير الصادرة لحد التاريخ اللي فوق، والأرصدة محسوبة على التخصيصات الحالية.</p>
      {/* قرار أحمد ٧ ديسمبر ٢٠٢٦: كل رقم في الشاشة يقول بيعدّ إيه — التقرير بيستثني الأسر الممسوحة، وقايمة الفواتير لأ. */}
      <p className="hint">الأرقام دي <strong>بدون الأسر الممسوحة</strong> (الأسر اللي اتمسحت بياناتها مش داخلة في الإجمالي ولا في عدد الأسر)، بينما قايمة الفواتير بتعرض فواتيرها — عشان كده ممكن تلاقي فرق بين الاتنين.</p>
      {!valid && <FormNotices items={[{ key: 'dates', tone: 'neutral', role: 'alert', content: 'اختار تواريخ صحيحة (البداية قبل النهاية).' }]} />}
      {valid && <Result resource={resource} reload={reload}>{(r) => r.truncated ? <ErrorState cause="التقرير مش متاح لأن البيانات مش كاملة." fixSteps={['ضيّق فترة الترحيل واضغط «اعرض التقرير» تاني.', 'لو لسه بيحصل، ابعت للمالك الفترة اللي جرّبتها.']} /> : <>
        <p className="hint">{r.invoice_count.toLocaleString('en-US')} فاتورة غير مسددة · {r.rows.length.toLocaleString('en-US')} أسرة · التقرير لحد <bdi>{formatDate(r.as_of)}</bdi>.</p>
        {r.rows.length === 0 ? <FormNotices items={[{ key: 'empty', tone: 'neutral', role: 'status', content: 'مفيش فواتير غير مسددة في الفترة دي.' }]} /> : <ListView label="أعمار الديون" rows={r.rows} rowKey={x=>x.family_id} tableLayout="plain" tableAdapter={Table} columns={[
          {key:'family',label:'الأسرة',headerScope:'col',rowHeader:true,render:(x:AgingRow)=>x.family_name??'مش متاح'},
          ...AGING_BUCKETS.map(b=>({key:b,label:BUCKET_LABELS[b],headerScope:'col' as const,render:(x:AgingRow)=><Money amount={x.amounts[b]} currency={currency}/>})),
          {key:'total',label:'الإجمالي',headerScope:'col',render:x=><Money amount={x.total} currency={currency}/>},
          {key:'count',label:'الفواتير',headerScope:'col',render:x=>x.invoices.toLocaleString('en-US')}
        ]} footer={<tr><th scope="row">الإجمالي العام</th>{AGING_BUCKETS.map((b) => <td key={b}><Money amount={r.totals[b]} currency={currency} /></td>)}<td><Money amount={r.totals.total} currency={currency} /></td><td>{r.invoice_count.toLocaleString('en-US')}</td></tr>}/>}
      </>}</Result>}
    </Panel>
  </ScreenContainer>;
}
