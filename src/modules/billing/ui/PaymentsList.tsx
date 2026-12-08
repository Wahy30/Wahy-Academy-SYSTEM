import './billing.css';
import { useState } from 'react';
import type { Me } from '../../../web/api';
import { accessKey } from '../../../web/access';
import { DateField, EmptyState, ErrorState, LoadingState, StatusBadge } from '../../../web/components';
import { ListView, useDefaultView, type ListColumn } from '../../../web/list/ListView';
import { useToolbar } from '../../../web/shell/ControlPanel';
import { filterFacets, FilterSelect, type ActiveFilter } from '../../../web/control-panel/FilterControls';
import { useResource, FINANCE_STALE_MS } from '../../../web/useResource';
import { useDebouncedValue } from '../../../web/search';
import { formatBusinessDate } from '../../../web/format';
import { ActionButton, LOCAL_ACTION } from '../../../web/actions';
import { CURRENCIES, type Currency } from '../../../contracts/types';
import { billingGaps, canRecord, payments, type Payment } from './client';
import { AllocationList, RecordPaymentNote, Unavailable, UnavailableInline } from './parts';
import { Money } from '../../../shared/ui/MoneyView';

/**
 * تاب «سجل المدفوعات» على الليست الموحّد (قرار 7 ديسمبر 2026).
 *
 * قبل كده كان `ResponsiveRows` بوضع `plain` وشريط تحكم فاضي، فالصفحة كانت بتطلع جدول خام من غير
 * بحث ولا فلتر ولا ترقيم في الشريط. هنا الشريط هو اللي بيملك البحث والفلاتر والترقيم، والقايمة
 * على `ListView` الكامل، والأزرار على `ActionButton`.
 *
 * البحث والفلترة على السيرفر (`q`, `currency`, `from`, `to`) — نفس عقد `GET /billing/payments`،
 * فالعدّاد والندّافة بيتقاسوا على نفس شرط الصفوف. مفيش فلتر محلي على الصفحة المحمّلة.
 */
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
export function PaymentsList({ me, revision, name, onChanged }: {
  me: Me;
  /** بيتغيّر بعد أي تسجيل/عكس دفعة — بيعيد تحميل القايمة. */
  revision: number;
  /** اسم الأسرة من السجل (نفس دالة الشاشة الأم). */
  name: (id: string, fromRow?: string | null, state?: string | null) => string;
  onChanged?: () => void;
}) {
  const [search, setSearch] = useState('');
  const [currency, setCurrency] = useState<'' | Currency>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [cursors, setCursors] = useState<{ id: string; offset: number }[]>([]);
  const [detail, setDetail] = useState<string | null>(null);
  const defaultView = useDefaultView();
  const [chosenView, setView] = useState<'list' | 'kanban' | null>(null);
  const view = chosenView ?? defaultView;

  const settled = useDebouncedValue(search.trim());
  const waiting = settled !== search.trim();
  // تواريخ غير صحيحة أو مقلوبة = استعلام متوقف ورسالة، مش طلب بيرجع 400 من السيرفر.
  const badRange = (!!from && !isDay(from)) || (!!to && !isDay(to)) || (!!from && !!to && from > to);

  const resource = useResource(
    badRange ? null : JSON.stringify(['billing-payments', me.user.id, accessKey(me), revision, cursors.at(-1)?.id ?? null, settled, currency, from, to]),
    s => payments(me, s, cursors.at(-1)?.id, { q: settled || undefined, currency: currency || undefined, from: from || undefined, to: to || undefined }),
    FINANCE_STALE_MS,
  );
  const page = resource.resource.status === 'ready' ? resource.resource.data : null;
  const rows = page?.rows ?? [];
  // المدى زي قايمة الفواتير: offset الصفحة الحالية + عدد صفوفها + إجمالي السيرفر (بيتبعت مع count=1).
  // الـcursor مالوش offset مخزّن، فبنتذكره مع كل خطوة — من غيره النص بيرجع «صفحة N».
  const offset = cursors.at(-1)?.offset ?? 0;
  const rangeFrom = rows.length ? offset + 1 : 0;
  const rangeTo = rows.length ? offset + rows.length : 0;

  const reset = () => { setCursors([]); setDetail(null); };
  const changeSearch = (value: string) => { setSearch(value.slice(0, 60)); reset(); };
  const changeFilter = (apply: () => void) => { apply(); reset(); };
  const clearFilters = () => { setSearch(''); setCurrency(''); setFrom(''); setTo(''); reset(); };
  const hasFilters = !!(search || currency || from || to);

  const active: ActiveFilter[] = [
    { id: 'currency', label: 'العملة', value: currency, onRemove: () => changeFilter(() => setCurrency('')) },
    { id: 'from', label: 'من تاريخ', value: from, onRemove: () => changeFilter(() => setFrom('')) },
    { id: 'to', label: 'إلى تاريخ', value: to, onRemove: () => changeFilter(() => setTo('')) },
  ];

  const columns: ListColumn<Payment>[] = [
    { key: 'paid_at', label: 'تاريخ الدفع (القاهرة)', render: r => formatBusinessDate(r.paid_at, 'لسه ما اتدفعتش') },
    { key: 'reference', label: 'رقم الدفعة', dir: 'ltr', render: r => r.reference ? <bdi className="billing-id" dir="ltr">{r.reference}</bdi> : <UnavailableInline /> },
    { key: 'family', label: 'الأسرة', render: r => <span className="billing-family">{name(r.family_id, r.family_name, r.family_name_state)}</span> },
    { key: 'kind', label: 'النوع', render: r => r.kind === 'refund' ? 'مرتجع' : 'دفعة' },
    { key: 'amount', label: 'المبلغ', align: 'end', render: r => <Money amount={r.amount} currency={r.currency} /> },
    { key: 'status', label: 'الحالة', render: r => r.reversed?.reversed ? <StatusBadge tone="info">معكوسة</StatusBadge> : <StatusBadge tone="success">مسجلة</StatusBadge> },
    {
      key: 'allocations', label: 'التخصيص', width: 'var(--lv-actions-w)', headerClassName: 'cell-actions', cellClassName: 'cell-actions',
      render: r => <ActionButton action={LOCAL_ACTION} tone="utility" label={detail === r.id ? 'إخفاء التخصيص' : 'عرض التخصيص'} onClick={() => setDetail(detail === r.id ? null : r.id)} />,
    },
  ];

  useToolbar({
    actions: <ActionButton action={LOCAL_ACTION} label="تحديث" onClick={() => { resource.reload(); onChanged?.(); }} />,
    search: { label: 'بحث في المدفوعات', value: search, onChange: changeSearch, placeholder: 'رقم الدفعة أو اسم الأسرة' },
    filters: <>
      <FilterSelect label="العملة" value={currency} allLabel="الكل" options={CURRENCIES.map(c => ({ value: c, label: c }))} onChange={v => changeFilter(() => setCurrency(v as '' | Currency))} />
      <DateField label="من تاريخ" value={from} max={to || undefined} onChange={v => changeFilter(() => setFrom(v))} />
      <DateField label="إلى تاريخ" value={to} min={from || undefined} onChange={v => changeFilter(() => setTo(v))} />
      {hasFilters && <ActionButton action={LOCAL_ACTION} tone="utility" label="مسح الفلاتر" onClick={clearFilters} />}
    </>,
    facets: filterFacets(active),
    cursorPager: page ? { count: cursors.length, next: page.next_cursor, from: rangeFrom, to: rangeTo, total: page.total, onBack: () => { setDetail(null); setCursors(c => c.slice(0, -1)); }, onNext: c => { setDetail(null); setCursors(old => [...old, { id: c, offset: rangeTo }]); } } : undefined,
    view: { mode: view, available: ['list', 'kanban'], onChange: m => { if (m !== 'form') setView(m); } },
  }, JSON.stringify([search, currency, from, to, cursors.length, page?.next_cursor ?? null, page?.rows.length ?? 0, page?.total ?? null, view, badRange, detail]));

  const expanded = (r: Payment) => {
    const allocations = billingGaps.historicalAllocations(r);
    return <section className="billing-detail" aria-label="تخصيص الدفعة">
      <h3>تخصيص الدفعة {r.reference ? <bdi className="billing-id" dir="ltr">{r.reference}</bdi> : null}</h3>
      <Money amount={r.amount} currency={r.currency} />
      {allocations === null
        ? <Unavailable>تفاصيل تخصيص الدفعات السابقة مش متاحة حاليًا.</Unavailable>
        : <AllocationList items={allocations} currency={r.currency} />}
    </section>;
  };

  return <div className="payments-documents">
    {!canRecord(me) && <RecordPaymentNote />}
    {badRange
      ? <ErrorState message="فلتر التاريخ مش صحيح: «من تاريخ» لازم يبقى قبله أو نفس «إلى تاريخ»، والتاريخ بالشكل YYYY-MM-DD." />
      : waiting || resource.resource.status === 'idle' || resource.resource.status === 'loading'
        ? <LoadingState />
        : resource.resource.status === 'error'
          ? <ErrorState message={resource.resource.message + ' أعد تحميل السجل، ولو المشكلة مستمرة كلّم الإدارة.'} retry={resource.reload} />
          : page
            ? <ListView label="المدفوعات" rows={rows} rowKey={r => r.id} columns={columns} view={view}
                rowDetail={r => detail === r.id ? expanded(r) : null}
                kanban={r => ({
                  title: formatBusinessDate(r.paid_at, 'لسه ما اتدفعتش'),
                  amount: r.reference ?? '',
                  badge: r.reversed?.reversed ? <StatusBadge tone="info">معكوسة</StatusBadge> : <StatusBadge tone="success">مسجلة</StatusBadge>,
                  sub: name(r.family_id, r.family_name, r.family_name_state),
                })}
                empty={<EmptyState message={hasFilters ? 'مفيش دفعات مطابقة للفلاتر. غيّر الفلاتر أو امسحها.' : 'مفيش دفعات مسجلة.'} />} />
            : null}
    <p className="billing-table-note">وسيلة الدفع مش مسجلة في النظام؛ الدفعة بتتسجل في الدفاتر من حساب القبض.</p>
  </div>;
}
