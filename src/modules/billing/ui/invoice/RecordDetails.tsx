import { useEffect, useState, type ReactNode } from 'react';
import { ErrorState, LoadingState } from '../../../../web/ui/components';
import { READ_FAIL_STEPS } from '../../../../shared/error-text';
import { api, errorText } from '../../../../web/api';
import { formatBusinessDate, formatInstant } from '../../../../web/format';
import { UnavailableInline } from '../parts';
import { Money } from '../../../../shared/ui/MoneyView';

// سجل الدفعة وسجل الإشعار الدائن على صفحة الفاتورة (عيب تنقّل 8 ديسمبر 2026):
// الصفوف كانت بتتضغط ومفيش حاجة بتفتح. الخادم كان فيه مسارين قراءة اتعملوا 7 ديسمبر ومحدش وصّلهم بالشاشة:
// GET /billing/payments/:id/allocations و GET /billing/credit-notes/:id. هنا بنقراهم ونعرضهم كسجل مقروء.
type Currency = 'USD' | 'EGP';
type Allocation = { id: string; invoice_id: string; amount: number; invoice_reference: string | null; invoice_status: string; invoice_balance: number };
type PaymentFacts = { id: string; family_id: string; amount: number; currency: Currency; paid_at: string; kind: string; reversed: boolean; refunded: number };
type AllocationsPayload = { payment: PaymentFacts; allocations: Allocation[] };
type CreditNoteFacts = { id: string; invoice_id: string; amount: number; currency: Currency; reason_code: string; created_at: string; created_by: string; status: string; version: number; debt_reduction: number; credit_amount: number; journal_id: string | null };

const paymentStatus = (reversed: boolean) => reversed ? 'معكوسة' : 'مسجلة';
const noteStatus = (status: string) => status === 'confirmed' ? 'مؤكد' : status === 'cancelled' || status === 'void' ? 'ملغاة' : 'مسودة';

function useRecord<T>(url: string) {
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; data?: T; message?: string }>({ status: 'loading' });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const ctl = new AbortController();
    setState({ status: 'loading' });
    api<T>('GET', url, undefined, ctl.signal).then(
      d => { if (!ctl.signal.aborted) setState({ status: 'ready', data: d }); },
      (e: Error) => { if (!ctl.signal.aborted) setState({ status: 'error', message: errorText(e) }); },
    );
    return () => ctl.abort();
  }, [url, tick]);
  return { ...state, retry: () => setTick(t => t + 1) };
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt>{label}</dt><dd>{children}</dd></div>;
}

/** سجل الدفعة: حقائق الدفعة + الفواتير اللي اتخصمت منها (تخصيص حقيقي من الخادم، مش تخمين). */
export function PaymentRecord({ id, reference }: { id: string; reference: string | null }) {
  const record = useRecord<AllocationsPayload>('/billing/payments/' + encodeURIComponent(id) + '/allocations');
  const head = <h3>سجل الدفعة {reference ? <bdi dir="ltr">{reference}</bdi> : <UnavailableInline />}</h3>;
  if (record.status === 'loading') return <section className="billing-detail" aria-label="سجل الدفعة">{head}<LoadingState variant="text" label="جارٍ تحميل الدفعة…" /></section>;
  if (record.status === 'error' || !record.data) return <section className="billing-detail" aria-label="سجل الدفعة">{head}<ErrorState cause={record.message ?? 'الدفعة مش متاحة.'} fixSteps={READ_FAIL_STEPS} retry={record.retry} /></section>;
  const { payment, allocations } = record.data;
  return <section className="billing-detail" aria-label="سجل الدفعة">
    {head}
    <dl className="invoice-balance-facts">
      <Fact label="المبلغ"><Money amount={payment.amount} currency={payment.currency} /></Fact>
      <Fact label="تاريخ الدفع">{formatBusinessDate(payment.paid_at, 'مش متاح')}</Fact>
      <Fact label="النوع">{payment.kind === 'refund' ? 'مرتجع' : 'دفعة'}</Fact>
      <Fact label="الحالة">{paymentStatus(payment.reversed)}</Fact>
      {payment.refunded > 0 && <Fact label="اتردّ منها"><Money amount={payment.refunded} currency={payment.currency} /></Fact>}
    </dl>
    <h4>الفواتير اللي اتخصمت منها</h4>
    {allocations.length === 0
      ? <p className="hint">الدفعة مش متخصّصة على أي فاتورة.</p>
      : <section className="invoice-credit-lots"><ul>{allocations.map(a => <li key={a.id}>
        <span>فاتورة {a.invoice_reference ? <bdi dir="ltr">{a.invoice_reference}</bdi> : <UnavailableInline />}</span>
        {' — '}<Money amount={a.amount} currency={payment.currency} />
        {' · '}حالة الفاتورة: {a.invoice_status}
        {' · '}المتبقي: <Money amount={a.invoice_balance} currency={payment.currency} />
      </li>)}</ul></section>}
  </section>;
}

/** سجل الإشعار الدائن: حقائق الإشعار وأثره على المستحق ورصيد الأسرة. */
export function CreditNoteRecord({ id, reference }: { id: string; reference: string | null }) {
  const record = useRecord<CreditNoteFacts>('/billing/credit-notes/' + encodeURIComponent(id));
  const head = <h3>الإشعار الدائن {reference ? <bdi dir="ltr">{reference}</bdi> : <UnavailableInline />}</h3>;
  if (record.status === 'loading') return <section className="billing-detail" aria-label="سجل الإشعار الدائن">{head}<LoadingState variant="text" label="جارٍ تحميل الإشعار…" /></section>;
  if (record.status === 'error' || !record.data) return <section className="billing-detail" aria-label="سجل الإشعار الدائن">{head}<ErrorState cause={record.message ?? 'الإشعار مش متاح.'} fixSteps={READ_FAIL_STEPS} retry={record.retry} /></section>;
  const n = record.data;
  return <section className="billing-detail" aria-label="سجل الإشعار الدائن">
    {head}
    <dl className="invoice-balance-facts">
      <Fact label="المبلغ"><Money amount={n.amount} currency={n.currency} /></Fact>
      <Fact label="الحالة">{noteStatus(n.status)}</Fact>
      <Fact label="سبب الإشعار"><bdi dir="ltr">{n.reason_code}</bdi></Fact>
      <Fact label="اتخصم من المستحق"><Money amount={n.debt_reduction} currency={n.currency} /></Fact>
      <Fact label="اتضاف لرصيد الأسرة"><Money amount={n.credit_amount} currency={n.currency} /></Fact>
      <Fact label="وقت الإنشاء">{formatInstant(n.created_at, undefined, 'مش متاح')}</Fact>
    </dl>
  </section>;
}
