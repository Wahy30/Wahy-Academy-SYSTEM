import { documentText, settlementText } from '../settlement-labels';
import { useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Me } from '../../../web/api';
import { EmptyState, ErrorState, LoadingState, NumRange } from '../../../web/components';
import { formatDate } from '../../../web/format';
import { useResource, FINANCE_STALE_MS } from '../../../web/useResource';
import { ListView, useDefaultView, type ListColumn, type SortState } from '../../../web/list/ListView';
import { useToolbar, type Facet } from '../../../web/shell/ControlPanel';
import { controlPanelLabels as text } from '../../../web/labels';
import { normalizeDigits } from '../../../shared/search';
import { billingGaps, canRecord, canReturn, invoiceDrafts, invoices, validCurrency, validInvoiceReference, type DocumentFilter, type DraftRow, type Invoice, type InvoiceStatus, type Page, type SettlementKey } from './client';
import { listPageSize } from '../../../web/list/page-size';
import { exportRowsFor, nameStateLabel } from './export-rows';
import { csvFilename, downloadCsv, downloadServerFile, toCsv } from '../../../web/list/csv';
import { moneyText } from './money';
import { Money, RECORD_PAYMENT_NOTE, ReturnedVoidNote, UnavailableInline, noInvoiceReference, settlementLabels } from './parts';
import { StatusPill } from '../../../web/status/StatusPill';
import { settlementPillTone } from '../ribbon-state';
// مصدر واحد لنص التسوية ودرجتها: الحقل المشتق (`settlement`) لو موجود، وإلا تسمية الحالة القديمة
// (ردود قديمة من غير `settlement`) — عشان الشارة والعمود والتجميع ما يختلفوش على نفس السطر.
// حالة المستند المشتقة: نفس الحساب في عمود المستند وعمود التسوية (دالة واحدة، مش نسختين).
const docOf = (inv: { status: string; document?: string | null }) => (inv.document ?? (inv.status === 'void' ? 'void' : 'issued'));
// قرار أحمد 7 ديسمبر 2026 (من مقياس الـDOM على الستيدج): «ملغاة» حمرا في المكانين — كانت ٤ شارات حمرا
// في عمود المستند و٤ رمادي في عمود التسوية لنفس السطر. الملغاة بتاخد لون المستند (`cancel`)،
// ودرجة التسوية من الخريطة المشتركة (`settlementPillTone`) — والتسوية المختلطة أصفر مش رمادي.
const settleOf = (inv: { status: string; document?: string | null; settlement?: string | null }) =>
  docOf(inv) === 'void' ? { text: documentText('void'), tone: 'cancel' as const }
  : inv.settlement ? { text: settlementText(inv.settlement), tone: settlementPillTone(inv.settlement) }
  : { text: settlementLabels[inv.status] ?? 'مش متاحة', tone: undefined };


// شاشة الفواتير بالليست الموحد (مواصفة 4 ديسمبر 2026): شريط التحكم بيملك البحث والفلاتر والندّافة،
// والليست كثيفة زي أودو (صف 31-34px، checkbox أول عمود، أعمدة قابلة للترتيب، 80 صف للصفحة، وكانبان على الموبايل).
type Row = { kind: 'invoice'; inv: Invoice } | { kind: 'draft'; draft: DraftRow };
const rowId = (r: Row) => r.kind === 'invoice' ? r.inv.id : r.draft.id;
const QUICK = Object.entries(text.invoiceFilters) as [keyof typeof text.invoiceFilters, string][];
// شرائح حالة التسوية (طلب المنسق 4:08 م): الخمسة بتوع اللجنة، بنص واحد من `settlementText` مع العدّاد من السيرفر.
const SETTLE_CHIPS = ['unsettled', 'partially_settled', 'settled_in_full', 'settled_by_credit', 'mixed_settlement'] as const;
function subscribePageSize(notify: () => void) {
  window.addEventListener('resize', notify);
  return () => window.removeEventListener('resize', notify);
}

export function useInvoiceListState(){
  const [status, setStatus] = useState<InvoiceStatus | 'draft' | 'review' | ''>('');
  // شريحة حالة التسوية — بتتفلتر على السيرفر بنفس تصنيف العرض، مش بالعمود المخزّن.
  const [settlement, setSettlement] = useState<SettlementKey | null>(null);
  // فلتر حالة المستند — بيتحدد من تاب المنيو (`?document=issued`) وبيفلتر على السيرفر.
  const [documentFilter, setDocumentFilter] = useState<DocumentFilter | null>(null);
  const [cursors, setCursors] = useState<{ id: string; offset: number }[]>([]);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortState | null>({ key: 'invoice_date', dir: 'desc' }) // زي أودو: الأحدث بتاريخ الفاتورة الأول — نفس ترتيب السيرفر;
  const [groupBy, setGroupBy] = useState('');
  const [exportError, setExportError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [draftPage, setDraftPage] = useState(0);
  const [viewOverride, setViewOverride] = useState<'list' | 'kanban' | null>(null);
  return {status,setStatus,settlement,setSettlement,documentFilter,setDocumentFilter,cursors,setCursors,search,setSearch,sort,setSort,groupBy,setGroupBy,exportError,setExportError,selected,setSelected,draftPage,setDraftPage,viewOverride,setViewOverride};
}

export function InvoiceList({ state, me, revision, name, onOpenInvoice, onEditDraft, onRecordPayment, onNewPayment, onReturnToDraft, onRequestPayment, canRequestPayment }: {
  state: ReturnType<typeof useInvoiceListState>; me: Me; revision: number;
  name: (id: string, fromRow?: string | null, state?: string | null) => string;
  onOpenInvoice: (id: string) => void;
  onEditDraft: (familyId: string, draftId?: string) => void;
  onRecordPayment: (invoice: Invoice) => void;
  onNewPayment: () => void;
  onReturnToDraft: (id: string) => void;
  onRequestPayment?: () => void;
  canRequestPayment?: boolean;
}) {
  const {status,setStatus,settlement,setSettlement,documentFilter,setDocumentFilter,cursors,setCursors,search,setSearch,sort,setSort,groupBy,setGroupBy,exportError,setExportError,selected,setSelected,draftPage,setDraftPage,viewOverride,setViewOverride}=state;
  const defaultView=useDefaultView();
  const view = viewOverride ?? defaultView;
  const pageSize = useSyncExternalStore(subscribePageSize, listPageSize, listPageSize);
  const results = useRef<HTMLDivElement>(null);
  const typed = normalizeDigits(search.trim()).replace(/^inv(?=[/-])/i, 'INV');
  const reference = validInvoiceReference(typed) ? typed : undefined;
  const updateSearch = (value: string) => {
    setSearch(value);
    setCursors([]);
    setSelected([]);
    setDraftPage(0);
  };
  const updateStatus = (value: typeof status) => {
    setStatus(value);
    // فلتر الحالة المخزّنة وشريحة التسوية متعارضين (فاتورة ملغاة مالهاش حالة تسوية) — اختيار واحد بيلغي التاني.
    setSettlement(null);
    setCursors([]);
    setSelected([]);
    setDraftPage(0);
  };
  const updateSettlement = (value: SettlementKey | null) => {
    setSettlement(value);
    setStatus('');
    setCursors([]);
    setSelected([]);
    setDraftPage(0);
  };
  // البحث بيمشي على السيرفر (q) — نفس مسار الفلاتر، فالعدّاد والندّافة بيتقاسوا عليه.
  const serverSearch = typed && !reference ? typed : undefined;
  const invoicePage = useResource(status === 'draft' ? null : JSON.stringify([pageSize, cursors, revision, status, settlement, documentFilter, reference ?? null, serverSearch ?? null]), s => invoices(me, s, cursors.at(-1)?.id, undefined, status && status !== 'draft' && status !== 'review' ? status : undefined, reference, status === 'review' ? 'required' : undefined, serverSearch, settlement ?? undefined, documentFilter ?? undefined),FINANCE_STALE_MS);
  const draftsRes = useResource(canRecord(me) ? JSON.stringify(['drafts', revision]) : null, s => invoiceDrafts(me, s),FINANCE_STALE_MS);

  const page = invoicePage.resource.status === 'ready' ? invoicePage.resource.data : null;
  // فلتر «مسودات» بيعرض المسودات بس — الصفوف الصادرة بتتشال، والعكس.
  const invoicesRows = (page?.rows ?? []).filter(r => status === 'draft' ? false : status === 'review' ? true : (!status || r.status === status));
  // المسودات بتظهر في أول صفحة بس، ومع فلتر «مسودات» أو «الكل»
  const draftRows = cursors.length === 0 && (!status || status === 'draft') && draftsRes.resource.status === 'ready' ? draftsRes.resource.data : [];
  // المسودات مش في طلب السيرفر، فبحثها محلي؛ الفواتير بتيجي مفلترة من السيرفر.
  // Drafts have their own page and never count toward the issued invoice total.
  const draftList: Row[] = draftRows.filter(draft => !typed || (reference
    ? draft.reference === reference : (draft.reference ?? '').includes(typed)))
    .map(draft => ({ kind: 'draft', draft }));
  const rows: Row[] = invoicesRows.map(inv => ({ kind: 'invoice', inv }));

  const value = (r: Row) => r.kind === 'invoice' ? {
    family: name(r.inv.family_id, r.inv.family_name, r.inv.family_name_state),
    reference: r.inv.reference ?? noInvoiceReference,
    total: r.inv.total, currency: r.inv.currency, due: r.inv.due_date, date: r.inv.invoice_date ?? '', status: r.inv.status,
    remaining: billingGaps.remaining(r.inv),
  } : {
    family: name(r.draft.family_id, r.draft.family_name),
    reference: r.draft.reference ?? 'مسودة',
    total: r.draft.total, currency: r.draft.currency, due: r.draft.due_date, date: '', status: 'draft',
    remaining: null,
  };
  const sorted = useMemo(() => {
    // الترتيب الافتراضي هو ترتيب السيرفر نفسه (تاريخ الفاتورة ثم المعرّف، تنازلي) — مفيش إعادة ترتيب للصفحة.
    if (!sort || (sort.key === 'invoice_date' && sort.dir === 'desc')) return rows;
    if (sort.key === 'invoice_date') return [...rows].reverse();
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

  // عيب QA 5 ديسمبر: الزرار كان بيظهر على فواتير مسددة وجزئيًا مسددة، والسيرفر بيرفضها (فلوس مرتبطة).
  // الإجراء بيظهر بس للفاتورة المفتوحة اللي مفيش عليها دفعات — أي حاجة تانية السيرفر بيمنعها بسببه.
  const returnAction = (row: Row) => row.kind === 'invoice' && canReturn(me) && row.inv.status === 'open'
    ? <button type="button" className="link billing-return-to-draft"
      onClick={event => { event.stopPropagation(); onReturnToDraft(row.inv.id); }}
      onKeyDown={event => event.stopPropagation()}>{text.returnToDraft}</button>
    : null;
  // ترتيب الأعمدة (طلب أحمد 7 ديسمبر، زي أودو): التاريخ أول، بعده المستند والأسرة، بعده الاستحقاق والمبالغ والحالة.
  const columns: ListColumn<Row>[] = [
    { key: 'invoice_date', label: 'تاريخ الفاتورة', sortable: true, width: '8rem', render: r => r.kind === 'draft' ? <span className="hint">مسودة</span> : formatDate(r.inv.invoice_date ?? undefined, 'مش محدد') },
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
        {returnAction(r)}
      </div>;
    } },
    { key: 'due_date', label: 'الاستحقاق', sortable: true, render: r => formatDate(value(r).due, 'مش محدد') },
    { key: 'total', label: 'قيمة الفاتورة', align: 'end', sortable: true, render: r => { const v = value(r); return <Money amount={v.total} currency={v.currency}/>; } },
    // طلب أحمد 7 ديسمبر 2026: «حالة المستند» و«حالة التسوية» بعد «قيمة الفاتورة» مباشرة —
    // والاتنين بنفس الوسم الموحّد (`StatusPill`): النص من القاموس، والشكل واللون من الكومبوننت.
    { key: 'document', label: 'حالة المستند', sortable: false, width: '7rem', render: r => {
      const doc = r.kind === 'draft' ? 'draft' : docOf(r.inv as { status: string; document?: string | null });
      // ألوان أودو 14 لشارة الحالة: مسودة info · صادرة success · ملغاة danger.
      return <StatusPill tone={doc === 'draft' ? 'draft' : doc === 'void' ? 'cancel' : 'posted'}>{documentText(doc)}</StatusPill>;
    } },
    { key: 'status', label: 'حالة التسوية', sortable: true, width: '9.5rem', render: r => {
      if (r.kind === 'draft') return <span className="billing-note">—</span>;
      const settle = settleOf(r.inv as { status: string; document?: string | null; settlement?: string | null });
      return <StatusPill tone={settle.tone}>{settle.text}</StatusPill>;
    } },
    { key: 'remaining', label: 'المتبقي', align: 'end', sortable: true, render: r => {
      if (r.kind === 'draft') return <span className="billing-note">لسه ما اتحسبش</span>;
      const rem = billingGaps.remaining(r.inv);
      return rem === null ? <UnavailableInline/> : <Money amount={rem} currency={r.inv.currency}/>;
    } },
    // قرار اللجنة 7 ديسمبر 2026: «المسدد» الكاش بس، والمخصوم عمودين — إشعار دائن و رصيد مطبّق — مفيش رقم واحد مدموج.
    { key: 'paid', label: 'المسدد', align: 'end', sortable: true, render: r => {
      if (r.kind === 'draft') return <span className="billing-note">لسه ما اتحسبش</span>;
      const paid = (r.inv as { paid_amount?: number | null }).paid_amount;
      return typeof paid === 'number' ? <Money amount={paid} currency={r.inv.currency}/> : <UnavailableInline/>;
    } },
    // قرار 7 ديسمبر 2026 (عيب 00239): «إشعار دائن» و«رصيد مطبّق» عمودين — الاتنين بيخصموا من المتبقي بس مش نفس الحاجة.
    { key: 'credit_note', label: 'مخصوم بإشعار دائن', align: 'end', sortable: true, render: r => {
      if (r.kind === 'draft') return <span className="billing-note">لسه ما اتحسبش</span>;
      const v = (r.inv as { credit_note_amount?: number | null }).credit_note_amount;
      return typeof v === 'number' ? <Money amount={v} currency={r.inv.currency}/> : <UnavailableInline/>;
    } },
    { key: 'credit_applied', label: 'رصيد مطبّق', align: 'end', sortable: true, render: r => {
      if (r.kind === 'draft') return <span className="billing-note">لسه ما اتحسبش</span>;
      const v = (r.inv as { credit_applied_amount?: number | null }).credit_applied_amount;
      return typeof v === 'number' ? <Money amount={v} currency={r.inv.currency}/> : <UnavailableInline/>;
    } },
  ];

  // الشرائح: الفلاتر النشطة ظاهرة في الشريط، و× بيشيل الفلتر ده بس.
  const statusLabel = text.invoiceFilters[status];
  const facets: Facet[] = [
    ...(status && statusLabel ? [{ id: 'status', label: text.settlementStatus, value: statusLabel, onRemove: () => updateStatus('') }] : []),
    ...(typed ? [{ id: 'search', label: text.search, value: typed, onRemove: () => updateSearch('') }] : []),
  ];
  const csvColumns = [
    { key: 'invoice_date', label: 'تاريخ الفاتورة', value: (r: Row) => r.kind === 'draft' ? 'مسودة' : formatDate(r.inv.invoice_date ?? undefined, 'مش محدد') },
    { key: 'family', label: 'الأسرة', value: (r: Row) => value(r).family },
    { key: 'reference', label: 'رقم الفاتورة', value: (r: Row) => value(r).reference },
    { key: 'total', label: 'قيمة الفاتورة', value: (r: Row) => moneyText(value(r).total, value(r).currency) },
    // قرار اللجنة 7 ديسمبر 2026 (نفس قرار تصدير السيرفر): «المسدد» كاش لوحده، والمخصوم عمودين — إشعار دائن ورصيد مطبّق.
    { key: 'paid', label: 'المسدد', value: (r: Row) => r.kind === 'draft' ? 'مسودة' : (typeof (r.inv as { paid_amount?: number | null }).paid_amount === 'number' ? moneyText((r.inv as { paid_amount: number }).paid_amount, r.inv.currency) : 'مش متاح') },
    { key: 'credit_note', label: 'مخصوم بإشعار دائن', value: (r: Row) => { if (r.kind === 'draft') return 'مسودة'; const v = (r.inv as { credit_note_amount?: number | null }).credit_note_amount; return typeof v === 'number' ? moneyText(v, r.inv.currency) : 'مش متاح'; } },
    { key: 'credit_applied', label: 'رصيد مطبّق', value: (r: Row) => { if (r.kind === 'draft') return 'مسودة'; const v = (r.inv as { credit_applied_amount?: number | null }).credit_applied_amount; return typeof v === 'number' ? moneyText(v, r.inv.currency) : 'مش متاح'; } },
    { key: 'due', label: 'الاستحقاق', value: (r: Row) => formatDate(value(r).due, 'مش محدد') },
    { key: 'status', label: 'حالة السداد', value: (r: Row) => r.kind === 'draft' ? 'مسودة' : (text.invoiceFilters[r.inv.status]) },
    // حالة الاسم في الملف بس — مش عمود في الجدول (قرار المنسق 5 ديسمبر).
    { key: 'name_state', label: 'حالة الاسم', value: (r: Row) => r.kind === 'draft' ? 'مسودة' : nameStateLabel(r.inv.family_name_state) },
    { key: 'remaining', label: 'المتبقي', value: (r: Row) => { if (r.kind === 'draft') return 'لسه ما اتحسبش'; const rem = billingGaps.remaining(r.inv); return rem === null ? 'مش متاح' : moneyText(rem, r.inv.currency); } },
  ];

  const canExportFull = me.permissions.includes('export.full');
  const total = page?.total;
  // حجم واحد للصفحة على الشاشة (موبايل 25 / ديسكتوب 80) — الفواتير والمسودات بنفس الرقم.
  // المسودات بتترقّم بنفس الحجم بدل ما تتفتح كلها مرة واحدة (كانت بتطلع 1-80 جنب 1-25 في نفس الشاشة).
  const draftPages = Math.max(1, Math.ceil(draftList.length / pageSize));
  const draftIndex = Math.min(draftPage, draftPages - 1);
  const draftWindow = draftList.slice(draftIndex * pageSize, draftIndex * pageSize + pageSize);
  const exportRows: Row[] = exportRowsFor(status, sorted, draftWindow);
  const offset = cursors.at(-1)?.offset ?? 0;
  const from = invoicesRows.length ? offset + 1 : 0;
  const to = invoicesRows.length ? offset + invoicesRows.length : 0;
  useToolbar({
    onFocusResults: () => results.current?.focus(),
    actions: <>
      {canRecord(me) ? <button type="button" className="primary-action" onClick={onNewPayment}>{text.recordPayment}</button> : <span className="billing-notice" role="note">{RECORD_PAYMENT_NOTE()}</span>}
      {exportError && <span className="billing-notice" role="alert">{exportError}</span>}
      {canRequestPayment && onRequestPayment && <button type="button" className="billing-secondary" onClick={onRequestPayment}>{text.requestPayment}</button>}
      <button type="button" className="billing-secondary" onClick={invoicePage.reload}>{text.refreshList}</button>
    </>,
    search: { label: text.invoiceSearch, value: search, onChange: updateSearch, placeholder: text.invoicePlaceholder },
    facets,
    export: {
      // لحد ما endpoint التصدير الكامل يتبني (بيلد ج)، النص بيقول إنه بيصدّر الظاهر بس — محدش يفتكره بيصدّر الكل.
      label: canExportFull ? 'تصدير CSV' : text.exportVisible,
      // التصدير بياخد نفس الصفوف اللي على الشاشة بعد الفلاتر: جدول الفواتير، أو صفحة المسودات لو الفلتر «مسودات».
      // مش الاتنين مع بعض — ده اللي طلّع 160 صف بدل 80 (عيب QA 5 ديسمبر).
      reason: exportRows.length ? null : text.exportEmpty,
      // تصدير كامل من السيرفر (عيب QA 5 ديسمبر): كل المطابق للفلتر مش الصفحة الظاهرة. لو الحساب مش معاه
      // صلاحية التصدير الكامل، بيرجع لتصدير الظاهر بنص صريح — مش بيسيب صفوف من غير ما يقول.
      onExport: () => {
        if (!canExportFull) { downloadCsv(csvFilename('invoices'), toCsv(csvColumns, exportRows)); return; }
        const qs = new URLSearchParams();
        if (status) qs.set('status', status);
        if (reference) qs.set('reference', reference); else if (serverSearch) qs.set('q', serverSearch);
        // نفس شريحة حالة التسوية اللي القايمة مفلترة بيها — التصدير مايطلعش صفوف مش على الشاشة.
        if (settlement) qs.set('settlement', settlement);
        setExportError(null);
        void downloadServerFile('/api/billing/invoices/export' + (qs.size ? '?' + qs.toString() : ''), csvFilename('invoices')).then(setExportError);
      },
    },
    // شرائح حالة التسوية (طلب المنسق 4:08 م): العدّاد من السيرفر على نفس فلتر القايمة، والضغط بيفلتر القايمة،
    // والحالة اللي عدّادها صفر مش بتتعرض أصلًا. «ملغاة» عدّادها من حالة المستند لأنها مالهاش تسوية.
    filters: <>
      <button type="button" className="secondary wahy-odoo-filter-chip" aria-pressed={!status && !settlement} onClick={() => updateSettlement(null)}>{text.invoiceFilters['']}</button>
      {SETTLE_CHIPS.filter(key => (page?.settlement_counts?.[key] ?? 0) > 0).map(key =>
        <button type="button" key={key} className="secondary wahy-odoo-filter-chip" aria-pressed={settlement === key} onClick={() => updateSettlement(settlement === key ? null : key)}>{settlementText(key)} ({page!.settlement_counts![key]})</button>)}
      {(page?.settlement_counts?.void ?? 0) > 0 && <button type="button" className="secondary wahy-odoo-filter-chip" aria-pressed={settlement === 'void'} onClick={() => updateSettlement(settlement === 'void' ? null : 'void')}>{documentText('void')} ({page!.settlement_counts!.void})</button>}
      {QUICK.filter(([key]) => (key === 'draft' && canRecord(me)) || key === 'review').map(([key, label]) =>
        <button type="button" key={key} className="secondary wahy-odoo-filter-chip" aria-pressed={status === key} onClick={() => updateStatus(key)}>{label}</button>)}
    </>,
    grouping: {
      value: groupBy,
      options: [{ value: '', label: text.noGrouping }, { value: 'status', label: text.settlementStatus }, { value: 'currency', label: text.currency }],
      onChange: setGroupBy,
    },
    view: { mode: view, available: ['list', 'kanban'], onChange: m => setViewOverride(m === 'kanban' ? 'kanban' : 'list') },
    // QA 5 ديسمبر: المسودات بقت في نفس جدول الفواتير (شيب «مسودات» بس)، فبقى ليها ندّافة زيها زي الفواتير.
    pager: status === 'draft' ? (draftList.length ? {
      from: draftIndex * pageSize + 1, to: Math.min(draftIndex * pageSize + pageSize, draftList.length), total: draftList.length,
      canPrev: draftIndex > 0, canNext: draftIndex < draftPages - 1,
      onPrev: () => setDraftPage(draftIndex - 1),
      onNext: () => setDraftPage(draftIndex + 1),
    } : undefined) : page ? {
      from, to, total,
      canPrev: cursors.length > 0, canNext: !!page?.next_cursor,
      onPrev: () => { setCursors(c => c.slice(0, -1)); setSelected([]); },
      onNext: () => { const n = page?.next_cursor; if (n) { setCursors(c => [...c, { id: n, offset: to }]); setSelected([]); } },
    } : undefined,
  }, JSON.stringify([cursors, pageSize, revision, status, search, groupBy, sort, view, page?.rows, total, page?.next_cursor,
    selected, draftIndex, draftList]));

  // قرار اللجنة 7 ديسمبر 2026: تجميع «الحالة» بنفس تصنيف العرض، مش بعمود مخزّن.
  // الردود القديمة اللي مش بتبعت `settlement` بترجع لتسمية الحالة القديمة، مش «مش متاحة» لكل صف.
  const groupLabel = groupBy === 'status' ? (r: Row) => r.kind === 'draft' ? 'مسودات'
    : settleOf(r.inv as { status: string; settlement?: string | null }).text
    : groupBy === 'currency' ? (r: Row) => value(r).currency
    : undefined;

  return <div ref={results} tabIndex={-1}>
    {invoicePage.resource.status === 'loading' && !page && <LoadingState/>}
    {invoicePage.resource.status === 'error' && <ErrorState message={invoicePage.resource.message} retry={invoicePage.reload}/>}
    {status === 'draft' && draftsRes.resource.status === 'loading' && <LoadingState />}
    {status === 'draft' && draftsRes.resource.status === 'error' &&
      <ErrorState message={draftsRes.resource.message} retry={draftsRes.reload} />}
    {selected.length > 0 && <p className="hint" role="status">{selected.length} محددة. <button type="button" className="link" onClick={() => setSelected([])}>إلغاء التحديد</button></p>}
    {status === 'draft' && draftList.length > 0 && <p className="hint">المسودات مش محسوبة في إجمالي الفواتير.</p>}
    {/* قرار أحمد ٧ ديسمبر ٢٠٢٦: القايمة بتشمل فواتير أسر ممسوحة، وأعمار الديون بتستثنيها — السطر ده بيمنع الفرق يبان كأنه خطأ. */}
    <p className="hint">القايمة بتشمل فواتير الأسر الممسوحة (بياناتها اتشالت واسمها بيظهر «محذوف»)، وأعمار الديون بتستثنيها — فإجمالي هنا ممكن يزيد عن إجمالي هناك.</p>
    {(page || status === 'draft') && <ListView
      label={status === 'draft' ? 'مسودات' : 'الفواتير'}
      rows={status === 'draft' ? draftWindow : sorted}
      rowKey={rowId}
      numbered
      rowOffset={status === 'draft' ? draftIndex * pageSize : offset}
      columns={columns}
      onRowClick={r => r.kind === 'draft' ? onEditDraft(r.draft.family_id, r.draft.id) : onOpenInvoice(r.inv.id)}
      onOpen={r => r.kind === 'draft' ? onEditDraft(r.draft.family_id, r.draft.id) : onOpenInvoice(r.inv.id)}
      selectable={status !== 'draft'}
      selected={selected}
      onSelect={setSelected}
      sort={sort}
      onSort={setSort}
      view={view}
      groupBy={groupLabel}
      // عيب قاسه جيميناي 7 ديسمبر 2026 على الكانبان: المبلغ كان نص عادي في حاوية RTL فاتعرض «USD 120.00»
      // بدل «120.00 USD» زي باقي الشاشات، والمتبقي مكانش ظاهر خالص فالفواتير الجزئية كانت شبه المسددة.
      kanban={r => { const v = value(r); const rem = r.kind === 'draft' ? null : billingGaps.remaining(r.inv);
        const isolated = (n: number) => '\u2066' + moneyText(n, v.currency) + '\u2069';
        return {
        title: v.family,
        date: formatDate(v.due, 'مش محدد'),
        amount: isolated(v.total),
        badge: r.kind === 'draft' ? <StatusPill tone="draft">{documentText('draft')}</StatusPill> : (() => { const st = settleOf(r.inv as { status: string; document?: string | null; settlement?: string | null }); return <StatusPill tone={st.tone}>{st.text}</StatusPill>; })(),
        actions: returnAction(r),
        sub: (r.kind === 'draft' ? (v.reference !== 'مسودة' ? v.reference : undefined) : 'فاتورة ' + v.reference)
          + (typeof rem === 'number' && rem > 0 ? ' · المتبقي ' + isolated(rem) : ''),
      }; }}
      empty={<EmptyState message={status === 'draft' ? 'مفيش مسودات مطابقة.' : status || typed ? 'مفيش فواتير مطابقة للفلتر الحالي.' : 'مفيش فواتير مسجلة.'}/>}
    />}
    {invoicesRows.some(i => billingGaps.remaining(i) === null) && <p className="billing-table-note">الرصيد مش متاح من النظام دلوقتي. «مش متاح» مش معناها إن الرصيد صفر.</p>}
    {futureLine(page?.future_total).map(f => <p className="billing-table-note" key={f.currency}>منها {futureCount(f.count)} لفترات مستقبلية بإجمالي <Money amount={f.total} currency={f.currency} />. الفترات دي التزام عن سنة جاية، عشان كده بتظهر في الختامي من غير ما تغيّر حساب الفترة الحالية.</p>)}
  </div>;
}

// «منها N فواتير لفترات مستقبلية» — العدّ والإجمالي من السيرفر على نفس الفلاتر، مش من الصفحة المحمّلة.
const futureCount = (n: number) => (n === 1 ? 'فاتورة واحدة' : n === 2 ? 'فاتورتين' : n <= 10 ? n + ' فواتير' : n + ' فاتورة');
function futureLine(rows: Page<Invoice>['future_total']) {
  if (!Array.isArray(rows)) return [];
  return rows.filter(f => f && validCurrency(f.currency) && Number.isSafeInteger(f.count) && f.count > 0 && Number.isSafeInteger(f.total) && f.total >= 0);
}
