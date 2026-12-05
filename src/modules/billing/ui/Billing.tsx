import './billing.css';
import { useRef, useState } from 'react';
import type { Me } from '../../../web/api';
import { accessKey } from '../../../web/access';
import { EmptyState, LoadingState, PageHeader } from '../../../web/components';
import { ControlPanel, groupControlPanelRows, useControlPanel } from '../../../web/ControlPanel';
import { normalizeDigits } from '../../../shared/search';
import { formatDate, formatInstant } from '../../../web/format';
import { useResource } from '../../../web/useResource';
import { listFamilies, readFamilies, inFamilyScope } from '../../families/ui/client';
import { validId, validInvoiceReference, billingGaps, canRecord, canRequest, canReturn, invoices, invoiceDrafts, payments, readBilling, admin, type DraftRow, type Invoice, type InvoiceStatus, type Mode } from './client';
import { AllocationList, Badge, Money, Pager, Result, ResponsiveRows, SettlementBadge, Unavailable, UnavailableInline, noInvoiceReference, statusLabels, type ResponsiveRow } from './parts';
import { InvoicePageScreen } from './invoice/InvoicePageScreen';
import { InvoiceLifecycle } from './invoice/InvoiceLifecycle';
import { PaymentForm } from './PaymentForm';
import { PaymentRequests } from './PaymentRequests';
type Tab='invoices'|'payments'|'requests';
const issuedStatuses = ['open', 'partial', 'paid', 'void'] as const satisfies readonly InvoiceStatus[];
const invoiceColumns = ['قيمة الفاتورة', 'الاستحقاق', 'حالة السداد', 'المتبقي'];
export function Billing({me,initialInvoiceId,onOpenDraftEditor}:{me:Me;initialInvoiceId?:string;onOpenDraftEditor?:(familyId:string,draftId?:string)=>void}){
  if(!readBilling(me))return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  return <Screen key={me.user.id+accessKey(me)} me={me} initialInvoiceId={initialInvoiceId} onOpenDraftEditor={onOpenDraftEditor}/>;
}
function Screen({me,initialInvoiceId,onOpenDraftEditor}:{me:Me;initialInvoiceId?:string;onOpenDraftEditor?:(familyId:string,draftId?:string)=>void}){
  const [tab,setTab]=useState<Tab>('invoices'),[cursors,setCursors]=useState<string[]>([]),[detail,setDetail]=useState<string|null>(null),[form,setForm]=useState<{mode:Mode;invoice?:Invoice}|null>(null),[revision,setRevision]=useState(0),[lifecycleId,setLifecycleId]=useState<string|null>(null),[openId,setOpenIdState]=useState<string|null>(initialInvoiceId&&validId(initialInvoiceId)?initialInvoiceId:null);
  // الرابط #/billing/<id> بيفتح صورة الفاتورة مباشرة (الريفرش والرجوع بيشتغلوا)
  const setOpenId=(id:string|null)=>{setOpenIdState(id);const h=id?'#/billing/'+encodeURIComponent(id):'#/billing';if(window.location.hash!==h)window.history.replaceState(window.history.state,'',h);};
  const familyPage=useResource(readFamilies(me)?'billing-families':null,s=>listFamilies(me,{stage:'',phone:''},s));
  // اسم الأسرة: المخزن في سجل الفاتورة أولًا (الدليل أول صفحة بس)، وبعدين حالة الـ API: مخفي بطلب صاحبه (erased) ≠ أسرة بدون اسم (unnamed) ≠ غير متاح (الدليل لسه ما اتحمّلش أو الأسرة مش فيه).
  const name=(id:string,fromRow?:string|null,state?:string|null)=>{const t=fromRow?.trim();if(t)return t==='[REDACTED]'?'مخفي بطلب صاحبه':t;if(state==='erased')return'مخفي بطلب صاحبه';if(state==='unnamed')return'أسرة بدون اسم';if(familyPage.resource.status!=='ready')return'غير متاح';const f=familyPage.resource.data.families.find(f=>f.id===id&&inFamilyScope(me,f));return f?f.parent_name?.trim()||'أسرة بدون اسم':'غير متاح';};
  const results = useRef<HTMLElement>(null);
  const panel = useControlPanel({
    search: { label: 'بحث برقم الفاتورة', placeholder: 'INV/2026/00001' },
    filters: [{
      key: 'status', label: 'حالة الفاتورة', emptyLabel: 'كل الحالات',
      options: [...issuedStatuses, ...(canRecord(me) ? ['draft'] : [])].map(value => ({ value, label: statusLabels[value] })),
    }],
    groups: [{ value: 'status', label: 'الحالة' }],
    views: [
      { value: 'auto', label: 'تلقائي' },
      { value: 'table', label: 'جدول' },
      { value: 'cards', label: 'بطاقات' },
    ],
    favoritesKey: `wahy.control-panel.billing-invoices.${me.user.id}`,
  });
  const status = panel.selection.filters.status;
  const issuedStatus = issuedStatuses.find(value => value === status);
  const reference = normalizeDigits(panel.search).replace(/^inv(?=[/-])/i, 'INV');
  const validReference = validInvoiceReference(reference);
  const invalidSearch = Boolean(reference) && !validReference;
  const invoicePage = useResource(tab === 'invoices' && !form && !panel.searchPending && !invalidSearch
    ? JSON.stringify([panel.cursor, revision, status, reference]) : null, signal =>
    status === 'draft' ? Promise.resolve({ rows: [], next_cursor: null }) :
      invoices(me, signal, panel.cursor, undefined, issuedStatus, validReference ? reference : undefined));
  const draftsRes=useResource(tab==='invoices'&&!form&&canRecord(me)?JSON.stringify(['drafts',revision]):null,s=>invoiceDrafts(me,s));
  const paymentPage=useResource(tab==='payments'&&!form?JSON.stringify([cursors,revision]):null,s=>payments(me,s,cursors.at(-1)));
  function navigate(next:Tab){setTab(next);setCursors([]);panel.resetPage();setDetail(null);}
  // طلب أحمد 2:20 ص: اسم/رقم الفاتورة نفسه لينك بينفتح — مسودة ← شاشة الإصدار للتعديل، صادرة ← صورة الفاتورة
  const openDraftEditor=(fam:string,draft?:string)=>{setOpenId(null);onOpenDraftEditor?.(fam,draft);};
  function change(){setRevision(v=>v+1);}
  return <section className="billing-screen" dir="rtl">{!form&&tab==='invoices' ? <ControlPanel panel={panel} label="أدوات سجل الفواتير" title="الفواتير والمدفوعات"
          onFocusResults={() => {
            const target = results.current?.querySelector<HTMLElement>('[tabindex="0"]') ?? results.current;
            target?.focus();
          }}
          actions={<>
            {canRecord(me) && <button type="button" className="primary-action"
              onClick={() => setForm({mode:'record'})}>تسجيل دفعة</button>}
            {canRequest(me) && <button type="button" className="secondary"
              onClick={() => setForm({mode:'request'})}>طلب تسجيل</button>}
            <button type="button" className="secondary" onClick={() => {
            invoicePage.reload();
            draftsRes.reload();
          }}>تحديث</button></>}
          pagination={{
            nextCursor: invoicePage.resource.status === 'ready' ? invoicePage.resource.data.next_cursor : null,
            loading: panel.searchPending || invoicePage.resource.status === 'loading',
          }} /> : <PageHeader title="الفواتير والمدفوعات" action={!form&&canRecord(me)?<div className="screen-actions"><button type="button" className="primary-action" onClick={()=>setForm({mode:'record'})}>+ تسجيل دفعة</button>{canRequest(me)&&<button type="button" className="billing-secondary" onClick={()=>setForm({mode:'request'})}>طلب تسجيل</button>}</div>:undefined}><p className="billing-intro">إدارة مستحقات الأسر والدفعات المسجلة ومراجعة الطلبات.</p></PageHeader>}
    {form?<PaymentForm me={me} mode={form.mode} initialInvoice={form.invoice} onSaved={change} onClose={()=>{setForm(null);change();}}/>:<><nav className="billing-tabs" aria-label="أقسام الفواتير والمدفوعات">{([['invoices','الفواتير'],['payments','المدفوعات'],...(admin(me)?[['requests','طلبات الدفع']]:[])] as [Tab,string][]).map(([key,label])=><button type="button" key={key} aria-pressed={tab===key} onClick={()=>navigate(key)}>{label}</button>)}</nav>
      <section ref={results} className="billing-panel" tabIndex={-1}><header className="billing-panel-heading billing-list-heading"><div><h3>{tab==='invoices'?'سجل الفواتير':tab==='payments'?'سجل المدفوعات':'مراجعة طلبات الدفع'}</h3><p className="hint">{tab==='invoices'?'تابع حالة كل فاتورة واستحقاقها.':tab==='payments'?'دفعات مسجلة بالفعل؛ كل عملة معروضة بشكل مستقل.':'الطلب المعلق لا يعتبر إيرادًا أو دفعة مؤكدة.'}</p></div>{tab==='payments'&&<button type="button" className="billing-secondary" onClick={paymentPage.reload}>تحديث</button>}</header>
      {tab === 'invoices' && <>
        {panel.searchPending ? <LoadingState /> : invalidSearch ? (
          <EmptyState message="اكتب رقم الفاتورة كامل، زي INV/2026/00001." />
        ) : <Result resource={invoicePage.resource} reload={invoicePage.reload}>{page => {
          const drafts = panel.page === 1 && (!status || status === 'draft') && draftsRes.resource.status === 'ready'
            ? draftsRes.resource.data.filter(draft => !reference || draft.reference === reference) : [];
          const draftRow = (draft: DraftRow): ResponsiveRow => ({
            noId: true,
            id: draft.id,
            familyId: draft.family_id,
            heading: <>
              {onOpenDraftEditor ? <button type="button" className="link billing-family billing-heading-link"
                onClick={() => openDraftEditor(draft.family_id, draft.id)}>{name(draft.family_id, draft.family_name)}</button>
                : <span className="billing-family">{name(draft.family_id, draft.family_name)}</span>}
              <button type="button" className="link billing-invoice-link"
                onClick={() => onOpenDraftEditor ? openDraftEditor(draft.family_id, draft.id) : setOpenId(draft.id)}>
                مسودة{draft.reference && <> <bdi dir="ltr">{draft.reference}</bdi></>}
              </button>
              {draft.returned && <span className="billing-note"> · رجعت لمسودة</span>}
            </>,
            values: [
              <Money amount={draft.total} currency={draft.currency} />,
              formatDate(draft.due_date, 'غير محدد'),
              <Badge status="draft" />,
              <span className="billing-note">لسه ما اتحسبش</span>,
            ],
            action: <>
              {onOpenDraftEditor ? <button type="button" className="billing-secondary"
                onClick={() => openDraftEditor(draft.family_id, draft.id)}>تعديل المسودة</button>
                : <button type="button" className="billing-secondary" onClick={() => setOpenId(draft.id)}>فتح المسودة</button>}
              {draft.origin_invoice_id && <button type="button" className="billing-secondary"
                onClick={() => setOpenId(draft.origin_invoice_id)}>الأصلية الملغاة</button>}
            </>,
          });
          const invoiceRow = (invoice: Invoice): ResponsiveRow => {
            const remaining = billingGaps.remaining(invoice);
            return {
              id: invoice.id,
              familyId: invoice.family_id,
              heading: <>
                <button type="button" className="link billing-family billing-heading-link" onClick={() => setOpenId(invoice.id)}>
                  {name(invoice.family_id, invoice.family_name, invoice.family_name_state)}
                </button>
                <button type="button" className="link billing-invoice-link" onClick={() => setOpenId(invoice.id)}>
                  فاتورة <bdi dir="ltr">{invoice.reference ?? noInvoiceReference}</bdi>
                </button>
                <ReturnedVoidNote row={invoice} />
              </>,
              values: [
                <Money amount={invoice.total} currency={invoice.currency} />,
                formatDate(invoice.due_date, 'غير محدد'),
                <SettlementBadge status={invoice.status} />,
                remaining === null ? <UnavailableInline /> : <Money amount={remaining} currency={invoice.currency} />,
              ],
              action: <>
                <button type="button" className="billing-secondary" onClick={() => setOpenId(invoice.id)}>فتح الفاتورة / صورة</button>
                {invoice.origin_invoice_id && invoice.origin_invoice_id !== invoice.id &&
                  <button type="button" className="billing-secondary"
                    onClick={() => setOpenId(invoice.origin_invoice_id ?? null)}>الأصلية الملغاة</button>}
                {canRecord(me) && ['open', 'partial'].includes(invoice.status) &&
                  <button type="button" className="billing-secondary"
                    onClick={() => setForm({ mode: 'record', invoice })}>تسجيل دفعة</button>}
                {canReturn(me) && invoice.status !== 'void' &&
                  <button type="button" className="billing-secondary" onClick={() => setLifecycleId(invoice.id)}>إرجاع لمسودة</button>}
              </>,
            };
          };
          const rows = [
            ...drafts.map(draft => ({ status: 'draft', row: draftRow(draft) })),
            ...page.rows.map(invoice => ({ status: invoice.status, row: invoiceRow(invoice) })),
          ];
          const view = panel.selection.view === 'table' || panel.selection.view === 'cards' ? panel.selection.view : undefined;
          const renderRows = (items: typeof rows, label = 'الفواتير') =>
            <ResponsiveRows label={label} headingLabel="الأسرة / الفاتورة" columns={invoiceColumns}
              actionLabel="إجراء" view={view} rows={items.map(item => item.row)} />;
          const totals = [
            ['فواتير الصفحة', page.rows.length],
            ['غير مسددة', page.rows.filter(row => row.status === 'open').length],
            ['مسددة جزئيًا', page.rows.filter(row => row.status === 'partial').length],
          ] as const;
          return <>
            <div className="billing-summary">{totals.map(([label, total]) => <div key={label}>
              <span>{label}</span><strong>{total.toLocaleString('ar-EG-u-nu-latn')}</strong>
            </div>)}</div>
            <p className="hint">الأعداد والتجميع للصفحة الحالية فقط.</p>
            {status === 'draft' && draftsRes.resource.status !== 'ready' ? (
              <Result resource={draftsRes.resource} reload={draftsRes.reload}>{() => null}</Result>
            ) : !rows.length ? <EmptyState message="لا توجد فواتير مطابقة." />
              : panel.selection.groupBy === 'status' ? groupControlPanelRows(rows, item => item.status).map(([key, items]) =>
                <section className="billing-invoice-group" key={key}><h4>{statusLabels[key]}</h4>
                  {renderRows(items, `الفواتير — ${statusLabels[key]}`)}
                </section>)
              : renderRows(rows)}
            {page.rows.some(invoice => billingGaps.remaining(invoice) === null) &&
              <p className="billing-table-note">الرصيد غير متوفر من النظام حاليًا؛ «غير متاح» لا يعني أن الرصيد صفر.</p>}
          </>;
        }}</Result>}
        {openId && <InvoicePageScreen me={me} id={openId} onClose={() => setOpenId(null)}
          onEditDraft={onOpenDraftEditor ? openDraftEditor : undefined}
          onRecordPayment={invoice => setForm({ mode: 'record', invoice: invoice as unknown as Invoice })} />}
        {lifecycleId && <InvoiceLifecycle me={me} id={lifecycleId} onClose={() => setLifecycleId(null)}
          onChanged={() => { setLifecycleId(null); change(); }}
          onEditDraft={onOpenDraftEditor ? openDraftEditor : undefined} />}
      </>}
      {tab==='payments'&&<><Result resource={paymentPage.resource} reload={paymentPage.reload}>{p=><>{!p.rows.length?<EmptyState message="لا توجد دفعات مسجلة."/>:<><ResponsiveRows label="المدفوعات" headingLabel="الأسرة" columns={['رقم الدفعة','المبلغ','تاريخ الدفع (القاهرة)','النوع']} actionLabel="التخصيص" rows={p.rows.map(r=>({id:r.id,familyId:r.family_id,heading:<span className="billing-family">{name(r.family_id,r.family_name,r.family_name_state)}</span>,values:[r.reference?<bdi className="billing-id" dir="ltr">{r.reference}</bdi>:<UnavailableInline/>,<Money amount={r.amount} currency={r.currency}/>,formatInstant(r.paid_at,undefined,'لسه ما اتدفعتش'),r.kind==='refund'?'مرتجع':'دفعة'],action:<button type="button" className="billing-secondary" aria-expanded={detail===r.id} onClick={()=>setDetail(detail===r.id?null:r.id)}>عرض التخصيص</button>}))}/><p className="billing-table-note">وسيلة الدفع مش مسجلة في النظام؛ الدفعة بتتسجل في الدفاتر من حساب القبض.</p></>}{p.rows.filter(r=>r.id===detail).map(r=>{const a=billingGaps.historicalAllocations(r);return <section className="billing-detail" key={r.id}><h3>تخصيص الدفعة {r.reference?<bdi className="billing-id" dir="ltr">{r.reference}</bdi>:null}</h3><Money amount={r.amount} currency={r.currency}/>{a===null?<Unavailable>تفاصيل تخصيص الدفعات السابقة لم تُضف للـ API بعد.</Unavailable>:<AllocationList items={a} currency={r.currency}/>}</section>;})}<Pager count={cursors.length} next={p.next_cursor} onBack={()=>{setDetail(null);setCursors(c=>c.slice(0,-1));}} onNext={c=>{setDetail(null);setCursors(old=>[...old,c]);}}/></>}</Result></>}
      {tab==='requests'&&admin(me)&&<PaymentRequests me={me} familyName={name} onChanged={change}/>}
      </section></>}
  </section>;
}

/** QA: الأصلية الملغاة اللي اترجعت لمسودة لازم تبان في فلتر «ملغاة» بعلامة وبديلتها، مش تختفي. */
export function ReturnedVoidNote({ row }: { row: Pick<Invoice, 'status' | 'was_returned' | 'replacement_reference'> }) {
  if (row.status !== 'void' || !row.was_returned) return null;
  return <span className="billing-note"> · اترجعت لمسودة{row.replacement_reference ? <> — بديلتها رقم <bdi dir="ltr">{row.replacement_reference}</bdi></> : null}</span>;
}
