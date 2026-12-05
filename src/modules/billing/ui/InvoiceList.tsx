import { useMemo, useState } from 'react';
import type { Me } from '../../../web/api';
import { EmptyState, ErrorState, LoadingState } from '../../../web/components';
import { formatDate } from '../../../web/format';
import { useResource } from '../../../web/useResource';
import { ListView, useDefaultView, type ListColumn, type SortState } from '../../../web/list/ListView';
import { useToolbar } from '../../../web/shell/ControlPanel';
import { billingGaps, canRecord, canReturn, invoiceDrafts, invoices, type DraftRow, type Invoice, type InvoiceStatus } from './client';
import { listPageSize } from '../../../web/list/page-size';
import { exportRowsFor, nameStateLabel } from './export-rows';
import { csvFilename, downloadCsv, toCsv } from '../../../web/list/csv';
import type { Facet } from '../../../web/shell/ControlPanel';
import { moneyText } from './money';
import { Badge, Money, ReturnedVoidNote, SettlementBadge, UnavailableInline, noInvoiceReference } from './parts';

// شاشة الفواتير بالليست الموحد (مواصفة 4 ديسمبر 2026): شريط التحكم بيملك البحث والفلاتر والندّافة،
// والليست كثيفة زي أودو (صف 31-34px، checkbox أول عمود، أعمدة قابلة للترتيب، 80 صف للصفحة، وكانبان على الموبايل).
type Row = { kind: 'invoice'; inv: Invoice } | { kind: 'draft'; draft: DraftRow };
const rowId = (r: Row) => r.kind === 'invoice' ? r.inv.id : r.draft.id;
const isRef = (v: string) => /^(INV-[A-Za-z0-9]{8}|INV\/\d{4}\/\d{5})$/.test(v);
const QUICK: { key: InvoiceStatus | 'draft' | 'review' | ''; label: string }[] = [
  { key: '', label: 'الكل' },
  { key: 'open', label: 'غير مسددة' },
  { key: 'partial', label: 'مسددة جزئيًا' },
  { key: 'paid', label: 'مسددة' },
  { key: 'draft', label: 'مسودات' },
  { key: 'void', label: 'ملغاة' },
  // فلتر «مراجعة مطلوبة» (QA المحاسب 5 ديسمبر): الفواتير الصادرة اللي لسه ما اتقالتلهاش «تمت المراجعة» — الفلترة على السيرفر.
  { key: 'review', label: 'مراجعة مطلوبة' },
];

export function InvoiceList({ me, revision, name, onOpenInvoice, onEditDraft, onRecordPayment, onNewPayment, onReturnToDraft, onRequestPayment, canRequestPayment }: {
  me: Me; revision: number;
  name: (id: string, fromRow?: string | null, state?: string | null) => string;
  onOpenInvoice: (id: string) => void;
  onEditDraft: (familyId: string, draftId?: string) => void;
  onRecordPayment: (invoice: Invoice) => void;
  onNewPayment: () => void;
  onReturnToDraft: (id: string) => void;
  onRequestPayment?: () => void;
  canRequestPayment?: boolean;
}) {
  const [status, setStatus] = useState<InvoiceStatus | 'draft' | 'review' | ''>('');
  const [cursors, setCursors] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortState | null>({ key: 'due_date', dir: 'desc' });
  const [groupBy, setGroupBy] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [draftPage, setDraftPage] = useState(0);
  const defaultView = useDefaultView();
  const [viewOverride, setViewOverride] = useState<'list' | 'kanban' | null>(null);
  const view = viewOverride ?? defaultView;
  const typed = search.trim();
  const reference = isRef(typed) ? typed : undefined;
  // البحث بيمشي على السيرفر (q) — نفس مسار الفلاتر، فالعدّاد والندّافة بيتقاسوا عليه.
  const serverSearch = typed && !reference ? typed : undefined;
  const invoicePage = useResource(JSON.stringify([cursors, revision, status, reference ?? null, serverSearch ?? null]), s => invoices(me, s, cursors.at(-1), undefined, status && status !== 'draft' && status !== 'review' ? status : undefined, reference, status === 'review' ? 'required' : undefined, serverSearch));
  const draftsRes = useResource(canRecord(me) ? JSON.stringify(['drafts', revision]) : null, s => invoiceDrafts(me, s));

  const page = invoicePage.resource.status === 'ready' ? invoicePage.resource.data : null;
  // فلتر «مسودات» بيعرض المسودات بس — الصفوف الصادرة بتتشال، والعكس.
  const invoicesRows = (page?.rows ?? []).filter(r => status === 'draft' ? false : status === 'review' ? true : (!status || r.status === status));
  // المسودات بتظهر في أول صفحة بس، ومع فلتر «مسودات» أو «الكل»
  const draftRows = cursors.length === 0 && (!status || status === 'draft') && draftsRes.resource.status === 'ready' ? draftsRes.resource.data : [];
  // المسودات مش في طلب السيرفر، فبحثها محلي؛ الفواتير بتيجي مفلترة من السيرفر.
  const partial = typed && !reference ? (r: Row) => (r.kind === 'invoice' ? true : (r.draft.reference ?? '').includes(typed)) : null;
  // قرار المنسق 5 ديسمبر: المسودات بلوك لوحدها فوق جدول الفواتير بعدّادها، والجدول فيه الفواتير بس
  // عشان عدّاد الصفحة (1-80/159) يطابق عدد الصفوف الظاهرة.
  const draftList: Row[] = draftRows.map(draft => ({ kind: 'draft' as const, draft })).filter(r => !partial || partial(r));
  const rows: Row[] = invoicesRows.map(inv => ({ kind: 'invoice' as const, inv })).filter(r => !partial || partial(r));

  const value = (r: Row) => r.kind === 'invoice' ? {
    family: name(r.inv.family_id, r.inv.family_name, r.inv.family_name_state),
    reference: r.inv.reference ?? noInvoiceReference,
    total: r.inv.total, currency: r.inv.currency, due: r.inv.due_date, status: r.inv.status,
    remaining: billingGaps.remaining(r.inv),
  } : {
    family: name(r.draft.family_id, r.draft.family_name),
    reference: r.draft.reference ?? 'مسودة',
    total: r.draft.total, currency: r.draft.currency, due: r.draft.due_date, status: 'draft',
    remaining: null,
  };
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const sign = sort.dir === 'asc' ? 1 : -1;
    const key = (r: Row) => {
      const v = value(r);
      if (sort.key === 'family') return v.family;
      if (sort.key === 'total') return v.total;
      if (sort.key === 'status') return v.status;
      if (sort.key === 'remaining') return v.remaining ?? -1;
      return v.due;
    };
    return [...rows].sort((a, b) => {
      const x = key(a), y = key(b);
      if (typeof x === 'number' && typeof y === 'number') return (x - y) * sign;
      return String(x).localeCompare(String(y), 'ar') * sign;
    });
  }, [rows, sort]);

  const columns: ListColumn<Row>[] = [
    { key: 'family', label: 'الأسرة / الفاتورة', sortable: true, render: r => {
      const v = value(r);
      return <div className="billing-cell">
        {r.kind === 'draft'
          ? <button type="button" className="link billing-family billing-heading-link" onClick={() => onEditDraft(r.draft.family_id, r.draft.id)}>{v.family}</button>
          : <button type="button" className="link billing-family billing-heading-link" onClick={() => onOpenInvoice(r.inv.id)}>{v.family}</button>}
        {/* المسودة اللي لسه من غير رقم: الحالة عندها عمودها بالبادج، فمفيش كلمة «مسودة» تتكرر هنا (ملاحظة أحمد 4 ديسمبر) */}
        {r.kind === 'draft'
          ? (v.reference !== 'مسودة' ? <button type="button" className="link billing-invoice-link" onClick={() => onEditDraft(r.draft.family_id, r.draft.id)}><bdi dir="ltr">{v.reference}</bdi></button> : null)
          : <button type="button" className="link billing-invoice-link" onClick={() => onOpenInvoice(r.inv.id)}>فاتورة <bdi dir="ltr">{v.reference}</bdi></button>}
        {r.kind === 'draft' ? (r.draft.returned && <span className="billing-note"> · رجعت لمسودة</span>) : <ReturnedVoidNote row={r.inv}/>}
      </div>;
    } },
    { key: 'total', label: 'قيمة الفاتورة', align: 'end', sortable: true, render: r => { const v = value(r); return <Money amount={v.total} currency={v.currency}/>; } },
    { key: 'due_date', label: 'الاستحقاق', sortable: true, render: r => formatDate(value(r).due, 'مش محدد') },
    { key: 'status', label: 'حالة السداد', sortable: true, render: r => r.kind === 'draft' ? <Badge status="draft"/> : <SettlementBadge status={r.inv.status}/> },
    { key: 'remaining', label: 'المتبقي', align: 'end', sortable: true, render: r => {
      if (r.kind === 'draft') return <span className="billing-note">لسه ما اتحسبش</span>;
      const rem = billingGaps.remaining(r.inv);
      return rem === null ? <UnavailableInline/> : <Money amount={rem} currency={r.inv.currency}/>;
    } },
  ];

  // الشرائح: الفلاتر النشطة ظاهرة في الشريط، و× بيشيل الفلتر ده بس.
  const statusLabel = QUICK.find(q => q.key === status)?.label;
  const facets: Facet[] = [
    ...(status && statusLabel ? [{ id: 'status', label: 'حالة السداد', value: statusLabel, onRemove: () => { setStatus(''); setCursors([]); setSelected([]); } }] : []),
    ...(typed ? [{ id: 'search', label: 'بحث', value: typed, onRemove: () => setSearch('') }] : []),
  ];
  const csvColumns = [
    { key: 'family', label: 'الأسرة', value: (r: Row) => value(r).family },
    { key: 'reference', label: 'رقم الفاتورة', value: (r: Row) => value(r).reference },
    { key: 'total', label: 'قيمة الفاتورة', value: (r: Row) => moneyText(value(r).total, value(r).currency) },
    { key: 'due', label: 'الاستحقاق', value: (r: Row) => formatDate(value(r).due, 'مش محدد') },
    { key: 'status', label: 'حالة السداد', value: (r: Row) => r.kind === 'draft' ? 'مسودة' : (QUICK.find(q => q.key === r.inv.status)?.label ?? r.inv.status) },
    // حالة الاسم في الملف بس — مش عمود في الجدول (قرار المنسق 5 ديسمبر).
    { key: 'name_state', label: 'حالة الاسم', value: (r: Row) => r.kind === 'draft' ? 'مسودة' : nameStateLabel(r.inv.family_name_state) },
    { key: 'remaining', label: 'المتبقي', value: (r: Row) => { if (r.kind === 'draft') return 'لسه ما اتحسبش'; const rem = billingGaps.remaining(r.inv); return rem === null ? 'مش متاح' : moneyText(rem, r.inv.currency); } },
  ];

  const total = page?.total;
  // حجم واحد للصفحة على الشاشة (موبايل 25 / ديسكتوب 80) — الفواتير والمسودات بنفس الرقم.
  const pageSize = listPageSize();
  // المسودات بتترقّم بنفس الحجم بدل ما تتفتح كلها مرة واحدة (كانت بتطلع 1-80 جنب 1-25 في نفس الشاشة).
  const draftPages = Math.max(1, Math.ceil(draftList.length / pageSize));
  const draftIndex = Math.min(draftPage, draftPages - 1);
  const draftWindow = draftList.slice(draftIndex * pageSize, draftIndex * pageSize + pageSize);
  const exportRows: Row[] = exportRowsFor(status, sorted, draftWindow);
  const from = cursors.length * pageSize + 1;
  const to = invoicesRows.length ? cursors.length * pageSize + invoicesRows.length : from;
  useToolbar({
    actions: (canRecord(me) || (canRequestPayment && onRequestPayment)) ? <>
      {canRecord(me) && <button type="button" className="primary-action" onClick={onNewPayment}>تسجيل دفعة</button>}
      {canRequestPayment && onRequestPayment && <button type="button" className="billing-secondary" onClick={onRequestPayment}>طلب تسجيل دفعة دفعة</button>}
    </> : undefined,
    search: { label: 'بحث برقم الفاتورة', value: search, onChange: setSearch, placeholder: 'INV-…' },
    facets,
    export: {
      // لحد ما endpoint التصدير الكامل يتبني (بيلد ج)، النص بيقول إنه بيصدّر الظاهر بس — محدش يفتكره بيصدّر الكل.
      label: 'تصدير الصفحة الظاهرة CSV',
      // التصدير بياخد نفس الصفوف اللي على الشاشة بعد الفلاتر: جدول الفواتير، أو صفحة المسودات لو الفلتر «مسودات».
      // مش الاتنين مع بعض — ده اللي طلّع 160 صف بدل 80 (عيب QA 5 ديسمبر).
      reason: exportRows.length ? null : 'مفيش صفوف ظاهرة للتصدير بالفلاتر الحالية.',
      onExport: () => downloadCsv(csvFilename('invoices'), toCsv(csvColumns, exportRows)),
    },
    filters: <>
      {QUICK.filter(q => q.key !== 'draft' || canRecord(me)).map(q => <button type="button" key={q.key} className="cp-chip" aria-pressed={status === q.key} onClick={() => { setStatus(q.key); setCursors([]); setSelected([]); }}>{q.label}</button>)}
      <button type="button" className="link" onClick={invoicePage.reload}>تحديث</button>
    </>,
    grouping: {
      value: groupBy,
      options: [{ value: '', label: 'بدون تجميع' }, { value: 'status', label: 'حالة السداد' }, { value: 'currency', label: 'العملة' }],
      onChange: setGroupBy,
    },
    view: { mode: view === 'kanban' ? 'cards' : 'rows', onChange: m => setViewOverride(m === 'cards' ? 'kanban' : 'list') },
    pager: {
      from, to, total,
      note: draftList.length ? draftList.length.toLocaleString('ar-EG-u-nu-latn') + ' مسودة في بلوك المسودات فوق' : undefined,
      canPrev: cursors.length > 0, canNext: !!page?.next_cursor,
      prevReason: cursors.length ? null : 'دي أول صفحة.',
      nextReason: page?.next_cursor ? null : 'مفيش صفحة تالية.',
      onPrev: () => { setCursors(c => c.slice(0, -1)); setSelected([]); },
      onNext: () => { const n = page?.next_cursor; if (n) { setCursors(c => [...c, n]); setSelected([]); } },
    },
  }, JSON.stringify([cursors.length, revision, status, reference ?? null, groupBy, sort, view, rows.length, total ?? null, page?.next_cursor ?? null, selected.length, draftIndex, draftWindow.length]));

  const groupLabel = groupBy === 'status' ? (r: Row) => value(r).status === 'open' ? 'غير مسددة' : value(r).status === 'partial' ? 'مسددة جزئيًا' : value(r).status === 'paid' ? 'مسددة' : value(r).status === 'void' ? 'ملغاة' : 'مسودات'
    : groupBy === 'currency' ? (r: Row) => value(r).currency
    : undefined;

  return <>
    {invoicePage.resource.status === 'loading' && !page && <LoadingState/>}
    {invoicePage.resource.status === 'error' && <ErrorState message={invoicePage.resource.message} retry={invoicePage.reload}/>}
    {draftList.length > 0 && <section className="billing-drafts-block" aria-label="مسودات">
      <h3>مسودات <span className="billing-drafts-count">{draftList.length.toLocaleString('ar-EG-u-nu-latn')} مسودة</span>
        {draftPages > 1 && <span className="billing-drafts-pager">
          <button type="button" className="link" aria-label="مسودات: الصفحة السابقة" disabled={draftIndex === 0} onClick={() => setDraftPage(draftIndex - 1)}>‹</button>
          <span className="cp-range" dir="ltr">{(draftIndex * pageSize + 1).toLocaleString('ar-EG-u-nu-latn')}-{(draftIndex * pageSize + draftWindow.length).toLocaleString('ar-EG-u-nu-latn')} من {draftList.length.toLocaleString('ar-EG-u-nu-latn')}</span>
          <button type="button" className="link" aria-label="مسودات: الصفحة التالية" disabled={draftIndex >= draftPages - 1} onClick={() => setDraftPage(draftIndex + 1)}>›</button>
        </span>}
      </h3>
      <ListView
        label="مسودات"
        rows={draftWindow}
        rowKey={rowId}
        columns={columns}
        onRowClick={r => r.kind === 'draft' ? onEditDraft(r.draft.family_id, r.draft.id) : onOpenInvoice(r.inv.id)}
        onOpen={r => r.kind === 'draft' ? onEditDraft(r.draft.family_id, r.draft.id) : onOpenInvoice(r.inv.id)}
        view={view}
        empty={<EmptyState message="لا توجد مسودات."/>}
      />
      <p className="hint">المسودات مش محسوبة في إجمالي الفواتير تحت.</p>
    </section>}
    {selected.length > 0 && <p className="hint" role="status">{selected.length} محددة. <button type="button" className="link" onClick={() => setSelected([])}>إلغاء التحديد</button></p>}
    {page && <ListView
      label="الفواتير"
      rows={sorted}
      rowKey={rowId}
      columns={columns}
      onRowClick={r => r.kind === 'draft' ? onEditDraft(r.draft.family_id, r.draft.id) : onOpenInvoice(r.inv.id)}
      onOpen={r => r.kind === 'draft' ? onEditDraft(r.draft.family_id, r.draft.id) : onOpenInvoice(r.inv.id)}
      selectable
      selected={selected}
      onSelect={setSelected}
      sort={sort}
      onSort={setSort}
      view={view}
      groupBy={groupLabel}
      kanban={r => { const v = value(r); return {
        title: v.family,
        date: formatDate(v.due, 'مش محدد'),
        amount: moneyText(v.total, v.currency),
        badge: r.kind === 'draft' ? <Badge status="draft"/> : <SettlementBadge status={r.inv.status}/>,
        sub: r.kind === 'draft' ? (v.reference !== 'مسودة' ? v.reference : undefined) : 'فاتورة ' + v.reference,
      }; }}
      empty={<EmptyState message={status || typed ? 'لا توجد فواتير مطابقة للفلتر الحالي.' : 'لا توجد فواتير مسجلة.'}/>}
    />}
    {invoicesRows.some(i => billingGaps.remaining(i) === null) && <p className="billing-table-note">الرصيد مش متاح من النظام دلوقتي. «مش متاح» مش معناها إن الرصيد صفر.</p>}
  </>;
}
