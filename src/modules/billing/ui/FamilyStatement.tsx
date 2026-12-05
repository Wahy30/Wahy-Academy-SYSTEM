// كشف حساب الأسرة (طلب أحمد 5 ديسمبر 8:30 ص، المجموعة 1): الفواتير والدفعات والإشعارات والمرتجعات
// والرصيد المتبقي في مكان واحد. الجنيه والدولار منفصلين ومبيجموش مع بعض.
import type { Me } from '../../../web/api';
import { EmptyState, ErrorState, LoadingState, StatusBadge } from '../../../web/components';
import { formatDate, formatInstant } from '../../../web/format';
import { useResource } from '../../../web/useResource';
import { familyStatement, readBilling, validId } from './client';
import { Badge, Money, Table, Unavailable, UnavailableInline } from './parts';

const currencyLabel: Record<string, string> = { USD: 'الدولار الأمريكي', EGP: 'الجنيه المصري' };
const refundReason: Record<string, string> = { duplicate_payment: 'دفعة مكررة', service_cancelled: 'خدمة ملغية', other: 'سبب آخر' };
const ref = (value: string | null) => (value ? <bdi className="billing-id" dir="ltr">{value}</bdi> : <span className="billing-unavailable-inline">غير متاح</span>);

export function FamilyStatement({ me, familyId, onOpenInvoice }: { me: Me; familyId: string; onOpenInvoice?: (invoiceId: string) => void }) {
  const allowed = readBilling(me) && validId(familyId);
  const { resource, reload } = useResource(allowed ? familyId : null, (s) => familyStatement(me, familyId, s));
  if (!allowed) return null;
  return <section className="billing-panel family-statement" aria-labelledby="family-statement-title">
    <header className="billing-panel-heading"><div><h3 id="family-statement-title">كشف حساب الأسرة</h3><p className="hint">كل حركة مالية مسجلة للأسرة. الجنيه والدولار منفصلين ومبيجموش مع بعض.</p></div><button type="button" className="billing-secondary" onClick={reload}>تحديث الكشف</button></header>
    {resource.status === 'idle' && <EmptyState message="الكشف غير متاح لحسابك." />}
    {resource.status === 'loading' && <LoadingState />}
    {resource.status === 'error' && <ErrorState message={resource.message} retry={reload} />}
    {resource.status === 'ready' && (() => {
      const d = resource.data;
      return <>
        {d.totals.length === 0
          ? <EmptyState message="مفيش حركات مالية مسجلة للأسرة لحد الآن." />
          : <div className="family-statement-totals">{d.totals.map((t) => <section className="family-statement-total" key={t.currency} aria-label={currencyLabel[t.currency] ?? t.currency}>
            <h4>{currencyLabel[t.currency] ?? t.currency} <bdi dir="ltr">{t.currency}</bdi></h4>
            <dl className="sales-details">
              <div><dt>إجمالي المفوتر</dt><dd><Money amount={t.invoiced} currency={t.currency} /></dd></div>
              <div><dt>المحصّل (كاش على الفواتير)</dt><dd><Money amount={t.paid} currency={t.currency} /></dd></div>
              <div><dt>المخصوم بإشعارات دائنة</dt><dd><Money amount={t.credited} currency={t.currency} /></dd></div>
              <div><dt>المتبقي على الأسرة</dt><dd><Money amount={t.remaining} currency={t.currency} /></dd></div>
              <div><dt>مرتجع للأسرة</dt><dd><Money amount={t.refunds} currency={t.currency} /></dd></div>
            </dl>
            <p className="hint">المفوتر ناقص المحصّل وناقص المخصوم بإشعارات دائنة يساوي المتبقي. المرتجع مابيتخصمش من المتبقي لأنه فلوس رجعت للأسرة مش دين على فاتورة.</p>
          </section>)}</div>}
        <h4>الفواتير</h4>
        {d.invoices.length === 0 ? <p className="hint">مفيش فواتير للأسرة.</p> : <Table label="فواتير الأسرة" mobileCards><thead><tr><th>رقم الفاتورة</th><th>الفترة</th><th>الاستحقاق</th><th>الإجمالي</th><th>المسدد</th><th>المتبقي</th><th>الحالة</th></tr></thead>
          <tbody>{d.invoices.map((i) => <tr key={i.id}>
            <td data-label="رقم الفاتورة">{i.reference && onOpenInvoice ? <button type="button" className="link" onClick={() => onOpenInvoice(i.id)}>{ref(i.reference)}</button> : ref(i.reference)}</td>
            <td data-label="الفترة">{formatDate(i.period_start)} إلى {formatDate(i.period_end)}</td>
            <td data-label="الاستحقاق">{formatDate(i.due_date)}</td>
            <td data-label="الإجمالي"><Money amount={i.total} currency={i.currency} /></td>
            <td data-label="المسدد"><Money amount={i.allocated} currency={i.currency} /></td>
            <td data-label="المتبقي"><Money amount={i.remaining} currency={i.currency} /></td>
            <td data-label="الحالة"><Badge status={i.status} /></td>
          </tr>)}</tbody></Table>}
        <h4>الدفعات</h4>
        {d.payments.length === 0 ? <p className="hint">مفيش دفعات مسجلة.</p> : <Table label="دفعات الأسرة" mobileCards><thead><tr><th>رقم الدفعة</th><th>تاريخ الدفع (القاهرة)</th><th>المبلغ</th><th>الحالة</th></tr></thead>
          <tbody>{d.payments.map((p) => <tr key={p.id}>
            <td data-label="رقم الدفعة">{ref(p.reference)}</td>
            <td data-label="تاريخ الدفع (القاهرة)">{formatInstant(p.paid_at)}</td>
            <td data-label="المبلغ"><Money amount={p.amount} currency={p.currency} /></td>
            <td data-label="الحالة">{p.reversed ? <StatusBadge>معكوسة</StatusBadge> : 'دفعة قايمة'}</td>
          </tr>)}</tbody></Table>}
        <h4>الإشعارات الدائنة</h4>
        {d.credit_notes.length === 0 ? <p className="hint">مفيش إشعارات دائنة على الأسرة.</p> : <Table label="إشعارات الأسرة الدائنة" mobileCards><thead><tr><th>رقم الإشعار</th><th>الفاتورة</th><th>التاريخ (القاهرة)</th><th>المبلغ</th><th>تخفيض الدين</th><th>رصيد دائن</th><th>الحالة</th></tr></thead>
          <tbody>{d.credit_notes.map((n) => <tr key={n.id}>
            <td data-label="رقم الإشعار">{ref(n.reference)}</td>
            <td data-label="الفاتورة">{ref(n.invoice_reference)}</td>
            <td data-label="التاريخ (القاهرة)">{formatInstant(n.created_at)}</td>
            <td data-label="المبلغ"><Money amount={n.amount} currency={n.currency} /></td>
            {/* المسودة لسه مالهاش رقم ولا تخفيض دين ولا رصيد — الرقم بيتولد وقت التأكيد. */}
            <td data-label="تخفيض الدين">{n.status === 'confirmed' ? <Money amount={n.debt_reduction} currency={n.currency} /> : <UnavailableInline />}</td>
            <td data-label="رصيد دائن">{n.status === 'confirmed' ? <Money amount={n.credit_amount} currency={n.currency} /> : <UnavailableInline />}</td>
            <td data-label="الحالة"><StatusBadge>{n.status === 'confirmed' ? 'مؤكدة' : n.status === 'void' ? 'ملغية' : 'مسودة'}</StatusBadge></td>
          </tr>)}</tbody></Table>}
        <h4>المرتجعات</h4>
        {d.refunds.length === 0 ? <p className="hint">مفيش مرتجعات مسجلة.</p> : <Table label="مرتجعات الأسرة" mobileCards><thead><tr><th>الدفعة</th><th>التاريخ (القاهرة)</th><th>المبلغ</th><th>السبب</th></tr></thead>
          <tbody>{d.refunds.map((r) => <tr key={r.id}>
            <td data-label="الدفعة">{ref(r.payment_reference)}</td>
            <td data-label="التاريخ (القاهرة)">{formatInstant(r.created_at)}</td>
            <td data-label="المبلغ"><Money amount={r.amount} currency={r.currency} /></td>
            <td data-label="السبب">{refundReason[r.reason_code] ?? 'سبب غير متاح'}</td>
          </tr>)}</tbody></Table>}
        {d.truncated && <Unavailable>الكشف بيعرض أول 200 حركة من كل نوع. فيه حركات أقدم مش ظاهرة هنا؛ استخدم سجل الفواتير والمدفوعات للباقي.</Unavailable>}
      </>;
    })()}
  </section>;
}
