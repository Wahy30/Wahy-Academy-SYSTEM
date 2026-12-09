// كشف حساب الأسرة (طلب أحمد 5 ديسمبر 8:30 ص، المجموعة 1): الفواتير والدفعات والإشعارات والمرتجعات
// والرصيد المتبقي في مكان واحد. الجنيه والدولار منفصلين ومبيجموش مع بعض.
import { Panel, EmptyState, ErrorState, LoadingState, StatusBadge, ltrIsolate, StatusPill, DateField, RefreshButton, ActionButton, LinkButton, DetailItem, DetailList } from '../../../web/ui';
import { useEffect, useState } from 'react';
import type { Me } from '../../../web/api';
import { formatDate, formatInstant, formatBusinessDate } from '../../../web/format';
import { csvFilename, downloadCsv, toCsv, type CsvColumn } from '../../../web/list/csv';
import { ListView } from '../../../web/list/ListView';
import { useResource } from '../../../web/useResource';
import { familyStatement, readBilling, validId, type StatementInvoice, type StatementSubscription } from './client';
import { PACKAGE_LABELS } from '../../../shared/package-labels';
import { moneyText } from './money';
import { Table, Unavailable, UnavailableInline, currencyName } from './parts';
import { Money } from '../../../shared/ui/MoneyView';
import { settlementTone } from '../ribbon-state';
import { invoiceStateOf } from '../invoice-state';
import { settlementText } from '../settlement-labels';
/** حالة التسوية على كشف الحساب من نفس أرقام السطر (إجمالي/نقد/مخصص) بنفس دالة السيرفر. */
const statementSettlement = (i: { total: number; cash: number; allocated: number; status: string }) => settlementText(invoiceStateOf(i).settlement);

// تسميات أسباب المرتجع من الملف المشترك (مراجعة 7 ديسمبر 2026: كانت بصيغة رابعة مختلفة).
import { refundReasonLabel } from './reversal-reasons';
// نفس لفظ اختيار نوع العكس في شاشة التصحيحات، عشان المستخدم يشوف نفس المصطلح في المكانين.
const reversalMode: Record<string, string> = { cash_correction: 'تصحيح: الدفعة متحسبش خالص', to_credit: 'الفلوس تفضل رصيد للأسرة' };
const ref = (value: string | null) => (value ? <bdi className="billing-id" dir="ltr">{value}</bdi> : <span className="billing-unavailable-inline">مش متاح</span>);
// الفاتورة «مستقبلية» لما فترتها بعد شهر الترحيل: التزام عن سنة جاية مش مديونية حالية (قرار 5 ديسمبر).
const isFuture = (i: StatementInvoice) => Boolean(i.posted_on) && i.period_start.slice(0, 7) > i.posted_on!.slice(0, 7);
const futureCount = (n: number) => (n === 1 ? 'فاتورة واحدة' : n === 2 ? 'فاتورتين' : n <= 10 ? n + ' فواتير' : n + ' فاتورة');
// نفس عمود الفترة اللي في الجدول لازم يطلع في التصدير، وإلا اللبس يرجع في الملف (قرار 5 ديسمبر).
const invoiceCsvColumns: CsvColumn<StatementInvoice>[] = [
  { key: 'reference', label: 'رقم الفاتورة', value: (i) => i.reference ?? 'مش متاح' },
  { key: 'posted_on', label: 'تاريخ الترحيل', value: (i) => (i.posted_on ? formatDate(i.posted_on) : 'مش متاح') },
  { key: 'period_start', label: 'الفترة من', value: (i) => formatDate(i.period_start) },
  { key: 'period_end', label: 'الفترة إلى', value: (i) => formatDate(i.period_end) },
  { key: 'due_date', label: 'الاستحقاق', value: (i) => formatDate(i.due_date) },
  { key: 'total', label: 'الإجمالي', value: (i) => moneyText(i.total, i.currency) },
  { key: 'allocated', label: 'المسدد', value: (i) => moneyText(i.allocated, i.currency) },
  { key: 'remaining', label: 'المتبقي', value: (i) => moneyText(i.remaining, i.currency) },
  { key: 'status', label: 'الحالة', value: (i) => statementSettlement(i) },
  { key: 'future', label: 'مستقبلي', value: (i) => (isFuture(i) ? 'نعم' : 'لا') },
];

export function FamilyStatement({ me, familyId, onOpenInvoice, onOpenFull, onLoaded }: { me: Me; familyId: string; onOpenInvoice?: (invoiceId: string) => void; onOpenFull?: () => void; onLoaded?: (name: string | null) => void }) {  const allowed = readBilling(me) && validId(familyId);
  // فلتر تواريخ الكشف: على تاريخ الترحيل مش السداد، والصف اللي لسه مش مرحّل بيختفي وقت الفلتر (قرار أحمد).
  const [from, setFrom] = useState(''), [to, setTo] = useState('');
  const active = !!(from || to);
  const { resource, reload } = useResource(allowed ? familyId + '|' + from + '|' + to : null, (s) => familyStatement(me, familyId, s, { from: from || null, to: to || null }));
  // اسم الأسرة بيطلع للشاشة المستقلة عشان المسار يبقى «فواتير الأسر › اسم الأسرة › كشف الحساب».
  const familyName = resource.status === 'ready' ? (resource.data.family.name ?? null) : null;
  useEffect(() => { onLoaded?.(familyName); }, [familyName, onLoaded]);
  // مفيش صلاحية محاسبة: بلوك صغير بنص واضح بدل فراغ يخلي المستخدم يحسب الشاشة بايظة.
  if (!readBilling(me) && validId(familyId)) return <Panel variant="billing" className="family-statement" aria-labelledby="family-statement-title" title="كشف حساب الأسرة" titleId="family-statement-title" hint="كشف الحساب متاح للمحاسبة." headingClassName="billing-panel-heading">
    
  </Panel>;
  // معرّف مش ULID: رسالة واضحة بدل شاشة بيضا (ملاحظة QA 5 ديسمبر).
  if (!validId(familyId)) return <Panel variant="billing" className="family-statement" aria-labelledby="family-statement-title" title="كشف حساب الأسرة" titleId="family-statement-title" hint="كل حركة مالية مسجلة للأسرة." headingClassName="billing-panel-heading">
    
    <p role="alert">رقم الأسرة في الرابط مش صالح. ارجع لقايمة الأسر واختار أسرة من القايمة.</p>
  </Panel>;
  if (!allowed) return null;
  return <Panel variant="billing" className="family-statement" aria-labelledby="family-statement-title" title="كشف حساب الأسرة" titleId="family-statement-title" hint="كل حركة مالية مسجلة للأسرة. الجنيه والدولار منفصلين ومبيجموش مع بعض." headingClassName="billing-panel-heading" action={<div className="family-statement-actions"><label className="hint">من تاريخ الترحيل<DateField bare label="من تاريخ الترحيل" value={from} max={to || undefined} onChange={setFrom} /></label><label className="hint">إلى<DateField bare label="إلى تاريخ الترحيل" value={to} min={from || undefined} onChange={setTo} /></label>{active && <LinkButton type="button" onClick={() => { setFrom(''); setTo(''); }}>مسح الفلتر</LinkButton>}{onOpenFull && <ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label={<>فتح كشف الحساب</>} onClick={onOpenFull} />}<RefreshButton onClick={reload} target="الكشف" variant="secondary" /></div>}>
    
    {resource.status === 'idle' && <EmptyState message="الكشف مش متاح لحسابك." />}
    {resource.status === 'loading' && <LoadingState />}
    {resource.status === 'error' && <ErrorState message={resource.message} retry={reload} />}
    {resource.status === 'ready' && (() => {
      const d = resource.data;
      return <>
        {active && <p className="hint" role="status">الكشف مفلتر بتاريخ الترحيل{d.range?.from ? ' من ' + formatDate(d.range.from) : ''}{d.range?.to ? ' إلى ' + formatDate(d.range.to) : ''}. الحركات اللي لسه ما اترحّلتش مش ظاهرة في المدى ده.</p>}
        {d.totals.length === 0
          ? <EmptyState message={active ? 'مفيش حركات مرحّلة في المدى ده.' : 'مفيش حركات مالية مسجلة للأسرة لحد الآن.'} />
          : <div className="family-statement-totals">{d.totals.map((t) => <section className="family-statement-total" key={t.currency} aria-label={currencyName(t.currency)}>
            <h4>{currencyName(t.currency)} <bdi dir="ltr">{t.currency}</bdi></h4>
            <DetailList>
              <DetailItem label="إجمالي المفوتر"><Money amount={t.invoiced} currency={t.currency} /></DetailItem>
              <DetailItem label="المحصّل (كاش على الفواتير)"><Money amount={t.paid} currency={t.currency} /></DetailItem>
              <DetailItem label="مخصوم (إشعار دائن + رصيد مطبّق)"><Money amount={t.credited} currency={t.currency} /></DetailItem>
              <DetailItem label="المتبقي على الأسرة"><Money amount={t.remaining} currency={t.currency} /></DetailItem>
              {t.over_allocated > 0 && <DetailItem label="مخصص أكتر من إجمالي الفاتورة (استثناء)"><Money amount={t.over_allocated} currency={t.currency} /></DetailItem>}
              <DetailItem label="مرتجع للأسرة"><Money amount={t.refunds} currency={t.currency} /></DetailItem>
              <DetailItem label="عكس دفعات (حركة مستقلة)"><Money amount={t.reversals} currency={t.currency} /></DetailItem>
            </DetailList>
            <p className="hint">المفوتر ناقص المحصّل وناقص المخصوم (إشعار دائن + رصيد مطبّق) يساوي المتبقي. المرتجع مابيتخصمش من المتبقي لأنه فلوس رجعت للأسرة مش دين على فاتورة. عكس الدفعة بيظهر كحركة مستقلة ومابيتخصمش تاني، لأن تخصيصاته أصلًا مش محسوبة في المحصّل.</p>
          </section>)}</div>}
        {(d.balances ?? []).length > 0 && <div className="family-statement-totals">
          {(d.balances ?? []).map((b) => <section className="family-statement-total" key={'bal' + b.currency} aria-label="رصيد الأسرة المتاح">
            <h4>رصيد الأسرة المتاح <bdi dir="ltr">{b.currency}</bdi></h4>
            <DetailList>
              <DetailItem label="المتاح">{b.available === null ? <UnavailableInline /> : <Money amount={b.available} currency={b.currency} />}</DetailItem>
              <DetailItem label="المحجوز (موافقات استرجاع لسه ما اتنفذتش)">{b.reserved === null ? <UnavailableInline /> : <Money amount={b.reserved} currency={b.currency} />}</DetailItem>
              <DetailItem label="الرصيد الدائن">{b.balance === null ? <UnavailableInline /> : <Money amount={b.balance} currency={b.currency} />}</DetailItem>
            </DetailList>
            <p className="hint">نفس أرقام كارت رصيد الأسرة على شاشة الفاتورة. سقف التطبيق بيتحدد على الفاتورة نفسها.</p>
          </section>)}
        </div>}
        {(d.exceptions ?? []).length > 0 && <div className="family-statement-exceptions" role="status">
          <h4>سطور استثناء</h4>
          <ul>{(d.exceptions ?? []).map((e) => <li key={e.invoice_id}>فاتورة {e.reference ?? 'مش متاح'}: مخصص لها أكتر من إجماليها بمقدار <Money amount={e.amount} currency={e.currency} />. راجع التخصيصات قبل أي إجراء.</li>)}</ul>
        </div>}
        {(d.subscriptions ?? []).length > 0 && <div className="family-statement-subscriptions">
          <h4>الاشتراكات</h4>
          {/* ٠٢٠٧ (٩ ديسمبر ٢٠٢٦، قرار المالك): كل اشتراك سطر مستقل — الباقة · الفترة · الرقم — مش حشره في عمود موجود. */}
          <ul>{(d.subscriptions ?? []).map((s: StatementSubscription) => <li key={s.id}>
            <bdi>{s.package_key ? PACKAGE_LABELS[s.package_key as keyof typeof PACKAGE_LABELS] ?? 'باقة مش متاحة' : 'باقة مش متاحة'}</bdi>
            {' · '}من {ltrIsolate(formatDate(s.start_date))} {s.end_date ? <>إلى {ltrIsolate(formatDate(s.end_date))}</> : '(مفتوح)'}
            {' · '}اشتراك {s.reference ? <bdi className="billing-id" dir="ltr">{s.reference}</bdi> : <span className="billing-unavailable-inline">بدون رقم</span>}
            {' · '}{s.status === 'active' ? 'نشط' : s.status === 'paused' ? 'موقوف مؤقتًا' : 'متوقف'}
          </li>)}</ul>
        </div>}
        <div className="billing-panel-heading">
          <h4>الفواتير</h4>
          {d.invoices.length > 0 && <ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label={<>تصدير CSV</>} onClick={() => downloadCsv(csvFilename('family-statement'), toCsv(invoiceCsvColumns, d.invoices))} />}
        </div>
        {d.invoices.length === 0 ? <EmptyState message={`مفيش فواتير للأسرة.`} /> : <>
          <ListView label="فواتير الأسرة" rows={d.invoices} rowKey={i => i.id} tableLayout="responsive" tableAdapter={Table} columns={[
            { key: 'reference', label: 'رقم الفاتورة', render: (i) => <>{i.reference && onOpenInvoice ? <LinkButton type="button" onClick={() => onOpenInvoice(i.id)}>{ref(i.reference)}</LinkButton> : ref(i.reference)}</> },
            { key: 'posted_on', label: 'تاريخ الترحيل', render: (i) => <>{i.posted_on ? formatDate(i.posted_on) : <UnavailableInline />}</> },
            { key: 'period', label: 'الفترة', render: (i) => <>{ltrIsolate(formatDate(i.period_start))} إلى {ltrIsolate(formatDate(i.period_end))}{isFuture(i) && <> <StatusBadge tone="info">مستقبلي</StatusBadge></>}</> },
            { key: 'due_date', label: 'الاستحقاق', render: (i) => <>{formatDate(i.due_date)}</> },
            { key: 'total', label: 'الإجمالي', render: (i) => <><Money amount={i.total} currency={i.currency} /></> },
            // عيب قاسه جيميناي 7 ديسمبر 2026: الخانة كانت بتعرض `allocated` (كاش + إشعار + رصيد) وتسميه «المسدد»،
            // فكشف الأسرة كان بيقول 120.00 وصفحة الفاتورة 0.00. المسدد = الكاش بس، والمخصوم عمودين (إشعار دائن / رصيد مطبّق).
            { key: 'cash', label: 'المسدد', render: (i) => <><Money amount={i.cash} currency={i.currency} /></> },
            // قرار 7 ديسمبر 2026 (عيب 00239): إشعار دائن ≠ رصيد مطبّق — كل واحد بعموده، ومفيش تسمية بتخلطهم.
            { key: 'credit_note', label: 'مخصوم بإشعار دائن', render: (i) => typeof i.credit_note_amount === 'number' ? <><Money amount={i.credit_note_amount} currency={i.currency} /></> : <UnavailableInline /> },
            { key: 'credit_applied', label: 'رصيد مطبّق', render: (i) => typeof i.credit_applied_amount === 'number' ? <><Money amount={i.credit_applied_amount} currency={i.currency} /></> : <UnavailableInline /> },
            { key: 'remaining', label: 'المتبقي', render: (i) => <><Money amount={i.remaining} currency={i.currency} /></> },
            { key: 'status', label: 'الحالة', render: (i) => <StatusPill tone={settlementTone(invoiceStateOf(i).settlement)}>{statementSettlement(i)}</StatusPill> },
          ]} />
          {futureTotals(d.invoices).map((f) => <p className="hint" key={f.currency}>منها {futureCount(f.count)} لفترات مستقبلية بإجمالي <Money amount={f.total} currency={f.currency} />. الفترات دي التزام عن سنة جاية، عشان كده بتظهر في الختامي من غير ما تغيّر حساب الفترة الحالية.</p>)}
        </>}
        <h4>الدفعات</h4>
        {d.payments.length === 0 ? <EmptyState message={`مفيش دفعات مسجلة.`} /> : <ListView label="دفعات الأسرة" rows={d.payments} rowKey={p => p.id} tableLayout="responsive" tableAdapter={Table} columns={[
            { key: 'reference', label: 'رقم الدفعة', render: (p) => <>{ref(p.reference)}</> },
            { key: 'paid_at', label: 'تاريخ الدفع (القاهرة)', render: (p) => <>{formatBusinessDate(p.paid_at)}</> },
            { key: 'amount', label: 'المبلغ', render: (p) => <><Money amount={p.amount} currency={p.currency} /></> },
            { key: 'status', label: 'الحالة', render: (p) => <>{p.reversed ? <StatusBadge tone="info">معكوسة</StatusBadge> : 'دفعة قايمة'}</> },
          ]} />}
        <h4>عكس الدفعات</h4>
        {d.reversals.length === 0 ? <EmptyState message={`مفيش عكس دفعات مسجل.`} /> : <ListView label="عكس دفعات الأسرة" rows={d.reversals} rowKey={v => v.id} tableLayout="responsive" tableAdapter={Table} columns={[
            { key: 'payment_reference', label: 'الدفعة', render: (v) => <>{ref(v.payment_reference)}</> },
            { key: 'created_at', label: 'التاريخ (القاهرة)', render: (v) => <>{formatInstant(v.created_at)}</> },
            { key: 'amount', label: 'المبلغ', render: (v) => <><Money amount={v.amount} currency={v.currency} /></> },
            { key: 'mode', label: 'نوع العكس', render: (v) => <>{reversalMode[v.mode] ?? 'نوع مش متاح'}</> },
            { key: 'reason', label: 'السبب', render: (v) => <>{v.reversal_reason ? v.reversal_reason : <UnavailableInline />}</> },
          ]} />}
        <h4>الإشعارات الدائنة</h4>
        {d.credit_notes.length === 0 ? <EmptyState message={`مفيش إشعارات دائنة على الأسرة.`} /> : <ListView label="إشعارات الأسرة الدائنة" rows={d.credit_notes} rowKey={n => n.id} tableLayout="responsive" tableAdapter={Table} columns={[
            { key: 'reference', label: 'رقم الإشعار', render: (n) => <>{ref(n.reference)}</> },
            { key: 'invoice_reference', label: 'الفاتورة', render: (n) => <>{ref(n.invoice_reference)}</> },
            { key: 'created_at', label: 'التاريخ (القاهرة)', render: (n) => <>{formatInstant(n.created_at)}</> },
            { key: 'amount', label: 'المبلغ', render: (n) => <><Money amount={n.amount} currency={n.currency} /></> },
            // المسودة لسه مالهاش رقم ولا تخفيض دين ولا رصيد — الرقم بيتولد وقت التأكيد.
            { key: 'debt_reduction', label: 'تخفيض الدين', render: (n) => <>{n.status === 'confirmed' ? <Money amount={n.debt_reduction} currency={n.currency} /> : <UnavailableInline />}</> },
            { key: 'credit_amount', label: 'رصيد دائن', render: (n) => <>{n.status === 'confirmed' ? <Money amount={n.credit_amount} currency={n.currency} /> : <UnavailableInline />}</> },
            { key: 'status', label: 'الحالة', render: (n) => <><StatusBadge tone={n.status === 'confirmed' ? 'success' : n.status === 'void' ? 'danger' : 'neutral'}>{n.status === 'confirmed' ? 'مؤكدة' : n.status === 'void' ? 'ملغاة' : 'مسودة'}</StatusBadge></> },
          ]} />}
        <h4>المرتجعات</h4>
        {d.refunds.length === 0 ? <EmptyState message={`مفيش مرتجعات مسجلة.`} /> : <ListView label="مرتجعات الأسرة" rows={d.refunds} rowKey={r => r.id} tableLayout="responsive" tableAdapter={Table} columns={[
            { key: 'payment_reference', label: 'الدفعة', render: (r) => <>{ref(r.payment_reference)}</> },
            { key: 'created_at', label: 'التاريخ (القاهرة)', render: (r) => <>{formatInstant(r.created_at)}</> },
            { key: 'amount', label: 'المبلغ', render: (r) => <><Money amount={r.amount} currency={r.currency} /></> },
            { key: 'reason', label: 'السبب', render: (r) => <>{refundReasonLabel(r.reason_code) ?? 'سبب مش متاح'}</> },
          ]} />}
        {d.truncated && <Unavailable>الكشف بيعرض أول 200 حركة من كل نوع. فيه حركات أقدم مش ظاهرة هنا؛ استخدم سجل فواتير الأسر للباقي.</Unavailable>}
      </>;
    })()}
  </Panel>;
}

/** إجمالي الفواتير المستقبلية لكل عملة — من نفس صفوف الشاشة، عشان السطر يطابق الجدول بالحرف. */
function futureTotals(invoices: StatementInvoice[]): { currency: StatementInvoice['currency']; count: number; total: number }[] {
  const out = new Map<string, { currency: StatementInvoice['currency']; count: number; total: number }>();
  for (const i of invoices) {
    if (i.status === 'void' || !isFuture(i)) continue;
    const row = out.get(i.currency) ?? { currency: i.currency, count: 0, total: 0 };
    row.count += 1;
    row.total += i.total;
    out.set(i.currency, row);
  }
  return [...out.values()];
}
