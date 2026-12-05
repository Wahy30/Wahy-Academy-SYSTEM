// شاشة «أعمار الديون» (بند م20): جدول لكل أسرة بالشرائح 0–30 / 31–60 / 61–90 / +90 يوم، من تاريخ الاستحقاق
// (ولو الفاتورة من غير استحقاق، من تاريخ الفاتورة). قراءة بس — مفيش أي زرار كتابة في الشاشة.
import './billing.css';
import { useState } from 'react';
import type { Me } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { Money, Result, Table } from './parts';
import { AGING_BUCKETS, canReadAging, loadAging, type AgingBucket, type AgingCur, type AgingRow } from './aging-client';

const BUCKET_LABELS: Record<AgingBucket, string> = { '0_30': '0–30 يوم', '31_60': '31–60 يوم', '61_90': '61–90 يوم', over_90: 'أكتر من 90 يوم' };
// تاريخ النهاردة بتوقيت القاهرة — نفس الافتراضي على السيرفر، عشان الشاشة ما تطلبش تاريخ مختلف كل مرة.
const cairoToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

export function AgingReport({ me }: { me: Me }) {
  if (!canReadAging(me)) return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  const [currency, setCurrency] = useState<AgingCur>('USD'), [asOf, setAsOf] = useState(cairoToday());
  const [start, setStart] = useState(''), [end, setEnd] = useState('');
  const valid = isDate(asOf) && (!start || isDate(start)) && (!end || isDate(end)) && (!start || !end || start <= end);
  const { resource, reload } = useResource(
    valid ? ['aging', me.user.id, currency, asOf, start, end].join(':') : null,
    (s) => loadAging(me, { currency, as_of: asOf, period_start: start, period_end: end }, s),
  );
  return <section className="billing-screen">
    <div className="screen-heading"><div><h2>أعمار الديون</h2>
      <p className="billing-intro">باقي كل فاتورة غير مسددة مقسوم على شرائح حسب عدد الأيام من تاريخ الاستحقاق. الدولار والجنيه منفصلين ومبيجمعوش مع بعض. الفاتورة اللي لسه مايحانهاش الاستحقاق بتتحسب في شريحة 0–30.</p>
    </div></div>
    <section className="billing-panel" aria-label="أعمار الديون">
      <div className="billing-fields">
        <label>العملة<select value={currency} onChange={(e) => setCurrency(e.target.value as AgingCur)}><option value="USD">دولار (USD)</option><option value="EGP">جنيه (EGP)</option></select></label>
        <label>التقرير لحد يوم<input type="date" dir="ltr" value={asOf} onChange={(e) => setAsOf(e.target.value)} /></label>
        <label>من (اختياري)<input type="date" dir="ltr" value={start} onChange={(e) => setStart(e.target.value)} /></label>
        <label>إلى (اختياري)<input type="date" dir="ltr" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
      </div>
      <p className="hint">«من/إلى» بيفلتروا على تاريخ ترحيل الفاتورة في الدفتر. من غيرهم التقرير بيشمل كل الفواتير الصادرة لحد اليوم اللي فوق.</p>
      {!valid && <p role="alert" className="billing-notice">اختار تواريخ صحيحة (البداية قبل النهاية).</p>}
      {valid && <Result resource={resource} reload={reload}>{(r) => <>
        <p className="hint">{r.invoice_count.toLocaleString('en-US')} فاتورة غير مسددة · {r.rows.length.toLocaleString('en-US')} أسرة · التقرير لحد <bdi dir="ltr">{r.as_of}</bdi>.</p>
        {r.rows.length === 0 ? <p className="billing-notice" role="status">مفيش فواتير غير مسددة في الفترة دي.</p> : <Table label="أعمار الديون">
          <thead><tr><th scope="col">الأسرة</th>{AGING_BUCKETS.map((b) => <th key={b} scope="col">{BUCKET_LABELS[b]}</th>)}<th scope="col">الإجمالي</th><th scope="col">الفواتير</th></tr></thead>
          <tbody>{r.rows.map((x) => <RowView key={x.family_id} row={x} currency={currency} />)}</tbody>
          <tfoot><tr><th scope="row">الإجمالي العام</th>{AGING_BUCKETS.map((b) => <td key={b}><Money amount={r.totals[b]} currency={currency} /></td>)}<td><Money amount={r.totals.total} currency={currency} /></td><td>{r.invoice_count.toLocaleString('en-US')}</td></tr></tfoot>
        </Table>}
        {r.truncated && <p role="alert" className="billing-notice">عدد الأسر أكبر من 500، فمعروض أول 500 بس والإجمالي العام شامل الباقي. ضيّق الفترة عشان تشوف الكل.</p>}
      </>}</Result>}
    </section>
  </section>;
}

function RowView({ row, currency }: { row: AgingRow; currency: AgingCur }) {
  return <tr>
    <th scope="row">{row.family_name ?? 'مش متاح'}</th>
    {AGING_BUCKETS.map((b) => <td key={b}>{row.amounts[b] ? <Money amount={row.amounts[b]} currency={currency} /> : <span className="hint">—</span>}</td>)}
    <td><Money amount={row.total} currency={currency} /></td>
    <td>{row.invoices.toLocaleString('en-US')}</td>
  </tr>;
}
