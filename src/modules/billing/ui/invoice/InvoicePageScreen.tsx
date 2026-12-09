import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { api, errorText, type Me } from '../../../../web/api';
import { cairoDay, formatDate, formatInstant, formatBusinessDate } from '../../../../web/format';
import { EmptyState, ErrorState, DataTable, ltrIsolate, LoadingState, StateRibbon, LinkButton, ActionBar, ActionButton, LOCAL_ACTION, type ActionTone, type ActionView, Notebook, LabelSelect } from '../../../../web/ui';
import { ReasonedButton } from '../../../../web/ui/disabled-reason';
import type { UiErrorCode } from '../../../../shared/error-text';
import { ListView } from '../../../../web/list/ListView';
import { RECORD_PAYMENT_NOTE, UnavailableInline, noInvoiceReference } from '../parts';
import { Money } from '../../../../shared/ui/MoneyView';
import { invoiceBarSteps, settlementHeadline, settlementText } from '../../settlement-labels';
import { invoiceRibbonState, settlementTone } from '../../ribbon-state';
import { returnToDraft, validId, draftIssueFailure, canRecord } from '../client';
import { CONFIRM_CONFLICTS } from './client';
import { InvoicePrintPages } from './InvoicePrintPages';
import type { InvoiceImageLayout } from './invoice-image';
import { parseMinor } from '../money';
import { PACKAGE_LABELS } from '../../../subscriptions/keys';
import { periodShiftedText } from '../../../../shared/arabic';
import { actorDisplayName, describeEvent } from '../LedgerAudit';
import { OpenInvoice } from './OpenInvoice';
import { CreditNoteRecord, PaymentRecord } from './RecordDetails';
import { ChatterAside,canReadChatter,type ChatterExtra } from '../../../chatter/ui/ChatterAside';
import { recordPanel, useToolbar } from '../../../../web/shell/ControlPanel';
import type { RecordCommands, RecordNavigation } from '../../../../web/control-panel/types';
import { FormViewLayout, FormSheet, FormGrid, FormField, FormNotices, RecordStatusBar, type FormNotice, TextField } from '../../../../web/form';
import { JournalItems, type JournalEntry } from '../JournalItems';
import { useDocumentPrint } from '../../../../web/documents/print';
import { printFailureText } from './invoice-print-text';
import { usePanelHistory } from '../../../../web/use-panel-history';

/**
 * صفحة الفاتورة (التصميم المقفول #18، مواصفة كودكس). كل الأرقام والأهلية من قراءة واحدة:
 * GET /billing/invoices/:id/page. الفعل غير المصرّح به مخفي، والمصرّح به غير المؤهل معطّل بسبب آمن.
 * الشارات: المستند «مسودة/صادرة/ملغاة/رجعت لمسودة»، والسداد «غير مسددة/مسددة جزئيًا/مسددة» (قاموس واحد).
 */
/** غلاف جدول بنود الفاتورة: نفس الـCSS القديم (invoice-lines-wrap/invoice-lines) والصفوف من الليست الموحّد. */
function InvoiceLinesTable({label,children}:{label:string;children:ReactNode}){return <DataTable label={label} tableClassName="invoice-lines" scrollClassName="table-scroll invoice-lines-wrap">{children}</DataTable>;}
type Action = ActionView;
type Line = { subscription_id: string; amount: number; discount_amount: number; child_name: string | null; package_key: string | null };
type DraftDoc = { id: string; family_id: string; reference: string | null; period_start: string; period_end: string; due_date: string; currency: 'USD' | 'EGP'; subtotal: number; discount_total: number; total: number; status: string; family_name: string | null; lines: Line[]; returned?: boolean; origin_invoice_id?: string | null };
type IssuedDoc = { invoice: { id: string; family_id: string; period_start: string; period_end: string; due_date: string; currency: 'USD' | 'EGP'; subtotal: number; discount_total: number; total: number; status: string }; reference?: string | null; family_name: string | null; paid_amount?: number | null; credit_applied?: number | null; credit_note_reduction?: number | null; remaining?: number | null; lines: Line[]; returned_as_credit?: number | null };
type Lot = { id: string; reference?: string | null; balance?: number; reserved?: number; available?: number; created_at?: string };
type LedgerView = { entries: JournalEntry[] };
type PageData = (DraftDoc extends never ? never : { draft: DraftDoc } | IssuedDoc) & {
  actions: Record<string, Action>;
  balances: { currency: string; balance: number | null; reserved: number | null; available: number | null; max_apply: number | null; lots?: Lot[] } | null;
  payments: { id: string; reference: string | null; paid_at: string; created_at: string | null; amount: number; currency: 'USD' | 'EGP'; reversed: boolean }[] | null;
  credit_notes: { id: string; reference: string | null; amount: number; currency: 'USD' | 'EGP'; status: string; debt_reduction: number; credit_amount: number; created_by?: string | null }[] | null;
  chatter: ({ kind: 'event'; id: string; at: string; action?: string; actor?: string; actor_name?: string | null } | { kind: 'note'; id: string; at: string; body: string; created_by?: string; created_by_name?: string | null })[] | null;
  notes: { id: string; body: string; created_at: string }[] | null;
  review?: { invoice_id: string; reviewed_at: string; reviewed_by: string; reviewer_name: string | null; note: string | null } | null;
};

// P10-تكملة: كاتب الملاحظة بالاسم؛ معرّف خام ممنوع.
const noteAuthor = (c: { created_by_name?: string | null; created_by?: string }): string => c.created_by_name ?? (c.created_by ? 'مستخدم مش معروف' : 'النظام');
// تسمية السجل في المسار: رقم الفاتورة الحقيقي زي ما هو من الخادم، أو «مسودة» للمسودة —
// مفيش أرقام فواتير مشتقة، ومفيش معرّف خام في المسار.
export const invoiceRecordLabel = (isDraft: boolean, reference: string | null): string => isDraft ? 'مسودة' : (reference ?? noInvoiceReference);
const note = (v: number | null | undefined, currency: 'USD' | 'EGP') => (typeof v === 'number' ? <Money amount={v} currency={currency} /> : <UnavailableInline />);

export function InvoicePageScreen({ me, id, onClose, onEditDraft, onRecordPayment, onIssued, recordNavigation }: { me: Me; id: string; onClose: () => void; onEditDraft?: (familyId: string, draftId: string) => void; onIssued?: (invoiceId: string) => void; recordNavigation?: RecordNavigation; onRecordPayment?: (invoice: { id: string; family_id: string; family_name?: string | null; currency: 'USD' | 'EGP' }) => void }) {
  const [data, setData] = useState<PageData | null>(null), [error, setError] = useState<{ code: UiErrorCode; detail?: string } | null>(null), [tries, setTries] = useState(0), [busy, setBusy] = useState(false), [flash, setFlash] = useState<string | null>(null), [reload, setReload] = useState(0);
  const saved = useRef(false);
  const [tab, setTab] = useState<'lines' | 'payments' | 'credit_notes' | 'ledger'>('lines'), [preview, setPreview] = useState(false), [returnOpen, setReturnOpen] = useState(false), [reason, setReason] = useState('');
  const [deleteOpen,setDeleteOpen]=useState(false);
  // عيب تنقّل 8 ديسمبر 2026: صفوف الدفعات والإشعارات الدائنة بتفتح سجلها (توسيع الصف) بدل ما تبقى صفوف ساكتة.
  // 8 ديسمبر 2026: توسيع صف الدفعة/الإشعار بيدخل الهيستوري، فالرجوع بيقفل الصف مش الصفحة.
  const paymentRow = usePanelHistory<string>(), creditRow = usePanelHistory<string>();
  const [creditOpen, setCreditOpen] = useState(false), [creditAmount, setCreditAmount] = useState('');
  const [cnOpen, setCnOpen] = useState(false), [cnAmount, setCnAmount] = useState(''), [cnReason, setCnReason] = useState(''), [cnData, setCnData] = useState<{ creditable: number; reasons: string[] | null } | null>(null);
  const [ledger, setLedger] = useState<LedgerView | null>(null), [ledgerError, setLedgerError] = useState(false);
  // طباعة PDF (بند 6): بنرسم نفس صورة الفاتورة المعتمدة، بنعرضها في منطقة طباعة مخفية، وبنفتح حوار الطباعة —
  // منه «حفظ كـ PDF» أو الطابعة. مفيش مستند تاني بيتولّد، فالمطبوع هو نفس اللي العميل بيشوفه.
  const printLayout=useRef<InvoiceImageLayout>({height:0,breaks:[]});
  const {url:printUrl,printing,note:printNote,print:printNow}=useDocumentPrint(async()=>{const {renderInvoiceBlob}=await import('./invoice-render');const layout:InvoiceImageLayout={height:0,breaks:[]};const blob=await renderInvoiceBlob(me,id,'ar',layout);printLayout.current=layout;return blob;},{unavailable:'المسودة مالهاش نسخة للطباعة قبل الإصدار.',failed:printFailureText,blocked:'المتصفح مش بيسمح بالطباعة من هنا.'});
  useEffect(() => { const ac = new AbortController(); setData(null); setError(null); (async () => {
    if (!validId(id)) { setError({ code: 'forbidden' }); return; }
    try { const r = await api<PageData>('GET', '/billing/invoices/' + id + '/page', undefined, ac.signal); if (!ac.signal.aborted) setData(r); }
    catch (e) {
      if (ac.signal.aborted) return;
      const code = (e as { reason?: UiErrorCode }).reason ?? (e as { code?: UiErrorCode }).code ?? 'network';
      setError(saved.current
        ? { code: 'internal', detail: 'التغيير اتحفظ، بس الصفحة ما اتحدّثتش. حدّث الصفحة، وما تكرّرش الإجراء.' }
        : code === 'forbidden' ? { code: 'forbidden' }
        : tries > 0 ? { code, detail: 'لسه مش راضي يفتح الفاتورة. ابعت للمالك رقم الفاتورة ووقت المحاولة.' }
        : { code });
    }
  })(); return () => ac.abort(); }, [id, reload, tries]);
  useEffect(() => {
    if (tab !== 'ledger' || ledger) return;
    const ac = new AbortController();
    (async () => { try { setLedger(await api('GET', '/billing/invoices/' + id + '/ledger', undefined, ac.signal)); } catch { if (!ac.signal.aborted) setLedgerError(true); } })();
    return () => ac.abort();
  }, [tab, id, ledger]);
  // R1 (QA 5 ديسمبر): الإصدار من صفحة المسودة لازم ينقل لصفحة الفاتورة الجديدة — مفيش إعادة تحميل لمسار المسودة بعد كده.
  const leaving = useRef(false);
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    if (busy) return; setBusy(true); setFlash('جارٍ التنفيذ…');
    try { await fn(); saved.current = true; setFlash(ok); if (!leaving.current) setReload(n => n + 1); }
    catch (e) { setFlash(errorText(e)); }
    finally { setBusy(false); }
  };
  const doc = data && 'draft' in data ? data.draft : data && 'invoice' in data ? data.invoice : null;
  const isDraft = !!(data && 'draft' in data);
  const currency = doc?.currency ?? 'USD';
  const ref0 = data && 'draft' in data ? data.draft.reference : data?.reference ?? null;
  const family = data && 'draft' in data ? data.draft.family_name : data?.family_name ?? null;
  const lines = useMemo(() => (isDraft ? (data as { draft: DraftDoc } | null)?.draft.lines : (data as IssuedDoc | null)?.lines) ?? [], [data, isDraft]);
  const actions = data?.actions ?? {};
  // شريط التحكم على شاشة السجل (بند 3، 5 ديسمبر): المسار «الحسابات › فواتير الأسر › رقم الفاتورة»، والمبدّل
  // بيبدأ على «نموذج» و«قائمة» بترجّع للقايمة.
  // QA 5 ديسمبر: في التحميل المباشر المسار كان بيبان ناقص لحظة ما البيانات لسه بتوصل — بنعرض «…» مكان الرقم
  // بدل ما يبان المسار مقطوع. لو الطلب فشل بنشيل مسار السجل خالص (مفيش رقم نعرضه).
  const recordLabel = data ? invoiceRecordLabel(isDraft, ref0) : (error ? null : '…');
  const navigationBlocked = busy || printing || !!printUrl || preview || returnOpen || deleteOpen || creditOpen || cnOpen;
  // Only a successfully read issued record can participate in its list's navigation set.
  const navigation = data && !error && doc && !isDraft && recordNavigation
    ? { ...recordNavigation, disabled: navigationBlocked || recordNavigation.disabled } : undefined;
  const liveNavigation = useRef(navigation);
  liveNavigation.current = navigation;
  const draft = data && 'draft' in data ? data.draft : null;
  const commandState = useRef({ draft, actions, onEditDraft, blocked: navigationBlocked });
  commandState.current = { draft, actions, onEditDraft, blocked: navigationBlocked };
  const editDraft = () => {
    const current = commandState.current;
    if (!current.blocked && current.draft && current.actions.edit_draft?.visible && current.actions.edit_draft.allowed) {
      current.onEditDraft?.(current.draft.family_id, current.draft.id);
    }
  };
  const hideDraft = () => {
    const current = commandState.current;
    if (!current.blocked && current.draft && current.actions.delete_draft?.visible && current.actions.delete_draft.allowed) setDeleteOpen(true);
  };
  const recordCommands: RecordCommands = {
    edit: draft && onEditDraft && actions.edit_draft?.visible
      ? { id: 'edit_draft', label: 'تعديل المسودة', action: actions.edit_draft, busy: navigationBlocked, onRun: editDraft } : undefined,
    actions: draft && actions.delete_draft?.visible
      ? [{ id: 'delete_draft', label: 'إخفاء المسودة', action: actions.delete_draft, busy: navigationBlocked, onRun: hideDraft }] : [],
  };
  const registered = useToolbar({
    ...recordPanel(recordLabel, onClose, navigation && {
      ...navigation, onOpen: next => {
        const current = liveNavigation.current;
        if (current && !current.disabled && current.ids.includes(next)) current.onOpen(next);
      },
    }), recordCommands,
  }, JSON.stringify(['record', id, recordLabel, navigation?.ids, navigation?.scope, navigation?.disabled, recordCommands]));
  // الشاتر الموحد: نفس الخط الزمني اللي كان بيتعرض (سجل المراجعة + الملاحظات القديمة) بيتدمج مع صفوف الشاتر.
  // QA 5 ديسمبر: تاريخ الفاتورة منفصل عن تاريخ الترحيل (قرار الأغلبية 5) — الاتنين بيتعرضوا في بيانات المستند.
  const invoiceDate = (doc as { invoice_date?: string | null } | null)?.invoice_date ?? null;
  const postingDate = (data as { posting_date?: string | null } | null)?.posting_date ?? (data as { invoice?: { posting_date?: string | null } } | null)?.invoice?.posting_date ?? null;
  // QA 5 ديسمبر: بانر الزحزحة — تاريخ القيد اتزحزح عن تاريخ الفاتورة، بنفس نص الخادم (periodShiftedText).
  const shiftNote = !isDraft && invoiceDate && postingDate && postingDate !== invoiceDate ? periodShiftedText(invoiceDate, postingDate) : null;
  const chatterId = data && 'draft' in data ? data.draft.id : id;
  const chatterExtra = useMemo<ChatterExtra[]>(() => (data?.chatter ?? []).map(c => c.kind === 'note'
    ? { id: c.id, at: c.at, text: noteAuthor(c) + ' — ' + c.body, note: true }
    : { id: c.id, at: c.at, text: actorDisplayName(c as never) + ' — ' + describeEvent(c as never), note: false }), [data]);
  // أرصدة متاحة للأسرة: بس اللي ليه رصيد فعلي، والقسم كله بيختفي لو القائمة فاضية.
  const creditLots = (data?.balances?.lots ?? []).filter(l => typeof l.available === 'number' && l.available > 0);
  // كمبوننت الزراير الموحّد: الأهلية والسبب من رد السيرفر بس، والترتيب والشكل من ActionBar.
  const act_ = (key: string, label: string, onClick: () => void, tone: ActionTone = 'secondary') => <ActionButton key={key} action={actions[key]} label={label} onClick={onClick} tone={tone} busy={busy} />;
  const blocked = (key: string) => { const a = actions[key]; return a && a.visible && !a.allowed ? a.reason ?? 'الإجراء مش متاح حاليًا.' : null; };
  // قرار اللجنة 7 ديسمبر 2026: الصفحة بتعرض حالة التسوية المشتقة اللي السيرفر بيبعتها، مش العمود المخزّن —
  // عشان 00236 تقول «تسوية مختلطة» هنا زي القايمة بالحرف، مش «مسددة».
  const settlement = (data as { invoice?: { settlement?: string | null } } | null)?.invoice?.settlement ?? null;
  // عيب 00237 (7 ديسمبر 2026): الحالة المركبة كانت شريحة منفصلة، والنص التاني يقول «مسددة جزئيًا» بس.
  // دلوقتي نص واحد من `settlementHeadline` — الشريط المايل والسطر بيقولوا نفس الكلام بالحرف.
  // وبيسمّي التغطية الحقيقية: إشعار دائن ≠ رصيد مطبّق (عيب 00239).
  const coverage = { note: typeof (data as IssuedDoc | null)?.credit_note_reduction === 'number' && (data as IssuedDoc).credit_note_reduction! > 0, credit: typeof (data as IssuedDoc | null)?.credit_applied === 'number' && (data as IssuedDoc).credit_applied! > 0 };
  const settleBadge = !isDraft && data?.invoice ? (data.invoice.status === 'void' ? 'لا ينطبق' : settlementHeadline(settlement, coverage)) : 'لا ينطبق';
  const settleText = settleBadge;
  // الشارات في سطر واحد بفاصلة ومسافة (كانت بتتلزق «صادرة،مسددة جزئيًا»).
  // الحالة اللي شريط الحالة بيعرضها: المسودة مسودة، والملغاة/المرتجعة ملغاة، والباقي من حالة السداد على الخادم.
  // قرار اللجنة 7 ديسمبر 2026: الشريط بياخد حالته من التصنيف المشتق اللي السيرفر بيبعته — مكانش فيه مصدرين.
  const barDoc = isDraft ? 'draft' : data?.invoice?.status === 'void' ? 'void' : ((data as { invoice?: { document?: string | null } } | null)?.invoice?.document ?? 'issued');
  const barSettlement = isDraft ? null : ((data as { invoice?: { settlement?: string | null } } | null)?.invoice?.settlement ?? null);
  // شريط الركن: مكوّن كلود المشترك (`web/ribbon/StateRibbon`) — النص والدرجة من دالة واحدة،
  // والشاشة مالهاش أي منطق حالة (طلب المنسق 7 ديسمبر 2026). المسودة والتحميل: مفيش شريط.
  const ribbon = data && doc ? invoiceRibbonState(barDoc, barSettlement, coverage) : null;
  // شريط التنبيهات (طلب أحمد 7 ديسمبر، شكل أودو): كل ملاحظة تخص الفاتورة في مكان واحد تحت الأزرار وفوق المستند —
  // نتيجة آخر إجراء، الرصيد الدائن اللي يقدر يسدد الفاتورة، الاستحقاق اللي عدّى، وأسباب المنع.
  const issuedDoc = !isDraft ? (data as IssuedDoc | null) : null;
  const remaining = issuedDoc?.remaining ?? null;
  const open_ = !isDraft && !!data?.invoice && (data.invoice.status === 'open' || data.invoice.status === 'partial');
  const creditAvail = data?.balances?.available ?? 0;
  const applyAction = actions.apply_credit;
  const firstLot = creditLots[0];
  // قرار ٧ ديسمبر ٢٠٢٦ (بعد مراجعة جيميناي على الستيدج): «استخدام الرصيد» كان بيحسب المبلغ من أول مصدر بس،
  // فطلب 5.00 على مصادر 4.00 + 1.00 كان بيحط 4.00 والـ1.00 محتاج ضغطة تانية — والبانر وعد بالـ5.00.
  // أقصى مبلغ قابل للتطبيق = الأقل من (مجموع المتاح، أقصى مبلغ للتطبيق، الباقي على الفاتورة)،
  // والتطبيق الواحد بيستهلك المصادر بالترتيب.
  const applyCap = () => Math.min(
    creditLots.reduce((sum, l) => sum + (l.available ?? 0), 0),
    data?.balances?.max_apply ?? Number.POSITIVE_INFINITY,
    typeof remaining === 'number' ? remaining : Number.POSITIVE_INFINITY);
  const applyPlan = (amount: number) => { const plan: { id: string; amount: number }[] = []; let left = amount; for (const l of creditLots) { if (left <= 0) break; const take = Math.min(left, l.available ?? 0); if (take > 0) { plan.push({ id: l.id, amount: take }); left -= take; } } return plan; };
  const today = cairoDay(new Date().toISOString());
  const pastDue = open_ && typeof remaining === 'number' && remaining > 0 && !!doc?.due_date && !!today && doc.due_date < today;
  const openCredit = () => { setCreditAmount((Math.max(applyCap(), 0) / 100).toFixed(2)); setCreditOpen(true); };
  const notices: (FormNotice | null | false)[] = [
    !!flash && { key: 'flash', role: 'status', tone: 'info', content: flash },
    !!printNote && { key: 'print', role: 'status', tone: 'warning', content: printNote },
    open_ && typeof remaining === 'number' && remaining > 0 && creditAvail > 0 && !!applyAction?.visible && !creditOpen && { key: 'credit', role: 'status', tone: 'info',
      content: <>الأسرة ليها رصيد دائن متاح <Money amount={creditAvail} currency={currency} />، تقدر تسدد بيه {creditAvail >= remaining ? 'الفاتورة كلها' : 'جزء من الفاتورة'}.</>,
      action: <ReasonedButton type="button" className="link" disabled={!applyAction.allowed || busy || !firstLot} reason={!applyAction.allowed ? applyAction.reason ?? 'الإجراء مش متاح حاليًا.' : !firstLot ? 'مفيش رصيد متاح للأسرة يتطبق على الفاتورة دي.' : busy ? 'الطلب شغّال…' : null} onClick={openCredit}>استخدام الرصيد</ReasonedButton> },
    pastDue && { key: 'due', role: 'note', tone: 'warning', content: <>تاريخ الاستحقاق ({formatDate(doc!.due_date, 'مش متاح')}) عدّى والمتبقي <Money amount={remaining} currency={currency} />.</> },
    !!shiftNote && { key: 'shift', role: 'status', tone: 'info', content: shiftNote },
    isDraft && { key: 'draft', role: 'note', tone: 'info', content: 'دي مسودة ولسه ما اتصدرتش.' },
    !isDraft && data?.invoice?.status === 'void' && { key: 'void', role: 'note', tone: 'warning', content: 'الفاتورة ملغاة.' },
    // قاعدة 5 ديسمبر: الفعل اللي الحساب مايقدرش يعمله يختفي مع سطر بيقول مين المسؤول.
    !isDraft && !!data && !canRecord(me) && { key: 'record', role: 'note', tone: 'info', content: RECORD_PAYMENT_NOTE('على الفاتورة دي') },
  ];
  const bar = invoiceBarSteps(barDoc);
  return <section className="invoice-route" aria-label="صفحة الفاتورة">
    <FormViewLayout record notices={<FormNotices label="تنبيهات الفاتورة" items={notices} />} statusbar={data && doc && <RecordStatusBar steps={bar.steps} active={bar.active} tone={bar.active === 'draft' ? 'neutral' : bar.active === 'void' ? 'danger' : 'success'} label="حالة الفاتورة" actionsLabel="إجراءات الفاتورة">
<ActionBar>
        {!registered && isDraft && onEditDraft && doc && act_('edit_draft', 'تعديل المسودة', editDraft, 'primary')}
        {isDraft && act_('confirm_draft', 'إصدار الفاتورة', () => void act(async () => {
          // نفس نصوص تعارض الإصدار اللي المعالج بيستخدمها: تعارض الفترة بيقول السبب الحقيقي مش «السجل ده موجود قبل كده».
          const r = await api<{ invoice_id?: unknown }>('POST', '/billing/invoice-drafts/' + (data as { draft: DraftDoc }).draft.id + '/confirm', {}, undefined, CONFIRM_CONFLICTS).catch((e: unknown) => { throw draftIssueFailure(e); });
          const newId = typeof r?.invoice_id === 'string' ? r.invoice_id : null;
          if (newId && validId(newId) && onIssued) { leaving.current = true; onIssued(newId); }
          return r;
        }, 'الفاتورة اتصدرت.'), 'primary')}
        {isDraft && act_('cancel_draft', 'إلغاء المسودة', () => void act(() => api('POST', '/billing/invoice-drafts/' + (data as { draft: DraftDoc }).draft.id + '/cancel', { reason_code: 'correction' }), 'المسودة اتلغت.'))}
        {!registered && isDraft && act_('delete_draft', 'إخفاء المسودة', hideDraft, 'danger')}
        {!isDraft && onRecordPayment && canRecord(me) && act_('record_payment', 'تسجيل دفعة', () => onRecordPayment({ id, family_id: doc.family_id, family_name: family, currency }))}
        {!isDraft && act_('credit_note', 'إضافة إشعار دائن', () => { setCnOpen(true); void api<{ creditable: number; reasons: string[] | null }>('GET', '/billing/invoices/' + id + '/credit').then(d => { setCnData({ creditable: d.creditable, reasons: d.reasons }); setCnReason(d.reasons?.[0] ?? ''); }).catch(() => setCnData(null)); })}
        {!isDraft && act_('return_to_draft', 'إرجاع لمسودة', () => setReturnOpen(true))}
        {!isDraft && act_('review', 'تمت المراجعة', () => void act(() => api('POST', '/billing/invoices/' + id + '/review', {}), 'اتسجلت المراجعة.'))}
        {!isDraft && act_('preview', 'معاينة الصورة', () => setPreview(true))}
        {!isDraft && <ActionButton key="print" tone="utility" action={LOCAL_ACTION} busy={printing || !!printUrl} label={printing ? 'بيتجهز للطباعة…' : 'طباعة PDF'} onClick={() => void printNow()} />}
        {!registered && <ActionButton key="close" tone="utility" action={LOCAL_ACTION} label="إغلاق" onClick={onClose} /> }
        </ActionBar>
      </RecordStatusBar>} aside={data && doc && canReadChatter(me,isDraft?'invoice_draft':'invoice') && <ChatterAside presentation="always" me={me} entityType={isDraft ? 'invoice_draft' : 'invoice'} entityId={chatterId} extra={chatterExtra} refreshVersion={reload} />}><FormSheet>
    {/* شريط الركن ابن مباشر للكارت (`.wahy-form-sheet`) — الـCSS بتاع المكوّن بيخلّي الأب position:relative لوحده. */}
    {ribbon && <StateRibbon text={ribbon.text} tone={ribbon.tone} />}
    {/* قاعدة 5 ديسمبر: الفعل اللي الحساب مايقدرش يعمله يختفي مع سطر بيقول مين المسؤول (QA: المحاسب شاف زر تسجيل دفعة وضغطه فرجع 403). */}
    {/* QA 5 ديسمبر: بعد «تأكيد وإصدار» الصفحة بتاخد ثواني لحد ما التحميل يخلص — هيكل تحميل بدل نص «جارٍ تحميل» أو «مش متاح». */}
    {!data && !error && <div className="invoice-skeleton" role="status" aria-busy="true" aria-label="جارٍ تحميل الفاتورة"><span className="invoice-skeleton-bar w40" /><span className="invoice-skeleton-bar w70" /><span className="invoice-skeleton-bar w55" /><span className="invoice-skeleton-bar w90" /><span className="invoice-skeleton-bar w65" /></div>}
    {error && <><ErrorState code={error.code} detail={error.detail} retry={() => { setTries(t => t + 1); setReload(n => n + 1); }} /><div className="screen-actions"><LinkButton type="button" onClick={onClose}>إغلاق</LinkButton></div></>}
    {data && doc && <div className="wahy-form-content">
      {creditOpen && <form noValidate className="screen-actions" role="group" aria-label="استخدام رصيد الأسرة" onSubmit={e => { e.preventDefault(); const amt = parseMinor(creditAmount); if (amt === null || amt <= 0 || amt > applyCap()) { setFlash('المبلغ لازم يكون أكبر من صفر وفي حدود المتاح.'); return; } const plan = applyPlan(amt); if (!plan.length) { setFlash('مفيش رصيد متاح للتطبيق.'); return; } void act(async () => { let applied = 0; for (const step of plan) { try { await api('POST', '/billing/credit-applications', { origin_id: step.id, invoice_id: id, amount: step.amount, currency, idempotency_key: crypto.randomUUID() }); applied += step.amount; } catch (err) { if (applied > 0) throw new Error('اتطبق ' + (applied / 100).toFixed(2) + ' من ' + (amt / 100).toFixed(2) + ' — الباقي ما اتحفظش. راجع الفاتورة وجرّب تاني.'); throw err; } } }, 'الرصيد اتطبق على الفاتورة.').then(() => { setCreditOpen(false); setCreditAmount(''); }); }}>
        {/* عيب ٧ ديسمبر ٢٠٢٦: القايمة كانت بتعرض كل المصادر بما فيها اللي متاحها 0.00 (وهي مخفية في «أرصدة متاحة»)،
            والمصدر الواحد مكانش كافي لتطبيق المبلغ كله. بقى فيه سطر بيقول المصادر بترتيب الخصم بدل قايمة مضلّلة. */}
        <p className="hint">{creditLots.length === 1 ? <>المصدر: {creditLots[0]!.reference ?? 'رصيد الأسرة'}، متاح {((creditLots[0]!.available ?? 0) / 100).toFixed(2)} {currency}</> : <>هيتخصم بالترتيب: {applyPlan(parseMinor(creditAmount) ?? 0).map(step => { const lot = creditLots.find(l => l.id === step.id); return (lot?.reference ?? 'رصيد الأسرة') + ' ' + (step.amount / 100).toFixed(2); }).join(' ثم ') || 'غير محدد'}</>}</p>
        <TextField label="المبلغ" ariaLabel="المبلغ من رصيد الأسرة" inputMode="decimal" dir="ltr" value={creditAmount} onChange={setCreditAmount} placeholder="0.00" />
        <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} type="submit" className="billing-secondary" title={busy?'الطلب شغّال…':undefined} label={<>تطبيق الرصيد</>} />
        <LinkButton type="button" onClick={() => setCreditOpen(false)}>تراجع</LinkButton>
      </form>}
      {cnOpen && <form noValidate className="screen-actions" role="group" aria-label="إضافة إشعار دائن" onSubmit={e => { e.preventDefault(); const amt = parseMinor(cnAmount); if (!cnData || amt === null || amt <= 0 || amt > cnData.creditable || !cnReason) { setFlash('راجع المبلغ والسبب وحاول تاني.'); return; } void act(() => api('POST', '/billing/credit-notes', { invoice_id: id, amount: amt, currency, reason_code: cnReason, idempotency_key: crypto.randomUUID() }), 'مسودة الإشعار اتحفظت؛ لازم حد تاني يأكدها.').then(() => { setCnOpen(false); setCnAmount(''); }); }}>
        <TextField label="المبلغ" ariaLabel="المبلغ في إشعار دائن" inputMode="decimal" dir="ltr" value={cnAmount} onChange={setCnAmount} placeholder="0.00" />
        <LabelSelect label="السبب" allowEmpty={false} value={cnReason} onChange={setCnReason} options={(cnData?.reasons ?? []).map(r => ({key:r,label:r === 'correction' ? 'تصحيح' : r === 'duplicate' ? 'فاتورة مكررة' : r === 'service_cancelled' ? 'إلغاء الخدمة' : 'سبب تاني'}))}/>
        <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} type="submit" className="billing-secondary" title={busy?'الطلب شغّال…':undefined} label={<>حفظ المسودة</>} />
        <LinkButton type="button" onClick={() => setCnOpen(false)}>تراجع</LinkButton>
      </form>}
      {returnOpen && <div className="screen-actions" role="group" aria-label="إرجاع الفاتورة لمسودة"><TextField label="سبب الإرجاع" value={reason} onChange={setReason} /><ActionButton shape="legacy" reasonVisible={false} className="billing-danger" title={busy?'الطلب شغّال…':reason.trim().length<3?'اكتب سبب الإرجاع (٣ حروف على الأقل).':undefined} label="تأكيد الإرجاع لمسودة" action={{ visible: true, allowed: !(reason.trim().length < 3 || busy) }} onClick={() => void act(async () => { const r = await returnToDraft(me, id, reason.trim()); if (onEditDraft) onEditDraft(doc!.family_id, r.draft_id); return r; }, 'الفاتورة رجعت لمسودة.').then(() => { setReturnOpen(false); setReason(''); })} /><LinkButton type="button" onClick={() => setReturnOpen(false)}>تراجع</LinkButton></div>}
      {deleteOpen && isDraft && <div className="screen-actions" role="group" aria-label="إخفاء المسودة">
        <FormNotices items={[{ key: 'hide-draft', tone: 'neutral', content: 'الإخفاء بيشيل المسودة من القايمة ومش هتظهر تاني. لو عايز يفضل أثرها ظاهر في السجل، استخدم «إلغاء المسودة». في الحالتين بيسيب صف تدقيق باسم اللي عملها والوقت.' }]} />
        <ActionButton shape="legacy" reasonVisible={false} className="billing-danger" label="تأكيد الإخفاء" action={{ visible: true, allowed: !(busy) }} onClick={() => void act(async () => {
          const r = await api<{ deleted?: unknown }>('DELETE', '/billing/invoice-drafts/' + (data as { draft: DraftDoc }).draft.id);
          return r;
        }, 'المسودة اختفت من القايمة.').then(() => { setDeleteOpen(false); onClose(); })} />
        <LinkButton type="button" onClick={() => setDeleteOpen(false)}>تراجع</LinkButton>
      </div>}
      <div className="invoice-title-wrap">
        <h3>{isDraft ? 'مسودة' : <>فاتورة {ref0 ? <bdi dir="ltr">{ref0}</bdi> : noInvoiceReference}</>}</h3>
      </div>
      <p>الأسرة: {family ?? 'مش متاح'}</p>
      {/* قرار أحمد 7 ديسمبر 2026 (8:39 م): **شريط الحالة هو المكان الوحيد لحالة المستند. العنوان هوية.
          الشريط المايل حالة التسوية.** صف الشارات جوه المستند (بادج «صادرة» + «تمت المراجعة») اتشال:
          الحالة موجودة في شريط الحالة فوق، والمراجعة في سطرها «اتراجعت في …» تحت. */}
      {!isDraft && data?.review && <p className="hint" role="status">اتراجعت في {formatInstant(data.review.reviewed_at)} — {data.review.reviewer_name ?? 'مستخدم مش معروف'}{data.review.note ? ' · ' + data.review.note : ''}</p>}
      <FormGrid items={[
        { key: 'period', span: 6, content: <FormField label="الفترة">{ltrIsolate(formatDate(doc.period_start, 'مش متاح'))} إلى {ltrIsolate(formatDate(doc.period_end, 'مش متاح'))}</FormField> },
        { key: 'due', span: 6, content: <FormField label="تاريخ الاستحقاق">{formatDate(doc.due_date, 'مش متاح')}</FormField> },
        { key: 'invoice-date', span: 6, content: <FormField label="تاريخ الفاتورة">{formatDate(invoiceDate, 'مش متاح')}</FormField> },
        { key: 'posting-date', span: 6, content: <FormField label="تاريخ الترحيل">{postingDate ? formatDate(postingDate, 'مش متاح') : 'لسه ما اترحّلش'}</FormField> }
      ]} />
      {/* قرار أحمد 7 ديسمبر 2026 («زي أودو بالظبط»): البنود أول تبويب والتبويبات بعد بيانات المستند على طول؛
          تحت البنود الملخص — المجاميع على الطرف، ورصيد الأسرة والأرصدة المتاحة جنبها (زي «Outstanding credits» في أودو). */}
      <Notebook<'lines' | 'payments' | 'credit_notes' | 'ledger'> label="تفاصيل الفاتورة" activeKey={tab} onChange={setTab} tabs={[
        { key: 'lines', label: 'بنود الفاتورة', count: lines.length, content: <>
          <ListView label="بنود الفاتورة" rows={lines} rowKey={l=>l.subscription_id} empty={<EmptyState message="الفاتورة مفيهاش بنود."/>} tableLayout="plain" tableAdapter={InvoiceLinesTable} columns={[
              {key:'child',label:'الطالب',render:l=>l.child_name ?? 'مش متاح'},
              {key:'package',label:'الباقة',render:l=>l.package_key ? PACKAGE_LABELS[l.package_key as keyof typeof PACKAGE_LABELS] ?? 'مش متاح' : 'مش متاح'},
              {key:'amount',label:'المبلغ',render:l=><Money amount={l.amount} currency={currency}/>},
              {key:'discount',label:'الخصم',render:l=>l.discount_amount>0?<Money amount={l.discount_amount} currency={currency}/>:'مفيش خصم'},
              {key:'net',label:'الصافي',render:l=><Money amount={l.amount-l.discount_amount} currency={currency}/>},
            ]}/>
          <div className="invoice-lines-summary">
            <dl className="invoice-totals">
              <div><dt>الإجمالي قبل الخصم</dt><dd>{note(doc.subtotal, currency)}</dd></div>
              {doc.discount_total>0&&<div><dt>الخصم</dt><dd>{note(doc.discount_total, currency)}</dd></div>}
              <div className="invoice-grand-total"><dt>إجمالي الفاتورة</dt><dd>{note(doc.total, currency)}</dd></div>
              {!isDraft && <>
                <div><dt>المسدّد بالدفعات</dt><dd>{note((data as IssuedDoc).paid_amount, currency)}</dd></div>
                <div><dt>مخصوم بإشعار دائن</dt><dd>{note((data as IssuedDoc).credit_note_reduction, currency)}</dd></div>
                <div><dt>الرصيد المطبّق</dt><dd>{note((data as IssuedDoc).credit_applied, currency)}</dd></div>
                {/* طلب أحمد 7 ديسمبر 2026: المتبقي هو الرقم اللي يهم — سطر مميّز، ولونه بيقول الحالة (عليه/متأخر/مسدد). */}
                <div className="invoice-due" data-state={typeof remaining !== 'number' ? undefined : remaining <= 0 ? 'settled' : pastDue ? 'overdue' : 'due'}><dt>المتبقي للتحصيل</dt><dd>{note((data as IssuedDoc).remaining, currency)}</dd></div>
              </>}
            </dl>
            <div className="invoice-lines-summary-side">
              {creditLots.length > 0 && <section className="invoice-credit-lots" aria-label="أرصدة متاحة">
                {/* طلب أحمد 4 Dec 2026: كل رصيد دائن للأسرة بسطر — المبلغ وتاريخه وجنبه «إضافة»؛ والقسم بيختفي خالص لو مفيش أرصدة. */}
                <h4>أرصدة متاحة</h4>
                <ul>{creditLots.map(l => {
                  const a = actions.apply_credit, avail = l.available ?? 0;
                  return <li key={l.id}>
                    <span className="credit-lot-source">{l.reference ?? 'رصيد الأسرة'}</span>
                    <Money amount={avail} currency={currency} />
                    {/* عيب ٧ ديسمبر ٢٠٢٦ (مراجعة جيميناي): التاريخ ده تاريخ تحويل المصدر لرصيد دائن، مش تاريخ الدفعة نفسها
                        (PAY/2026/00001 اتعرض «٧ ديسمبر» والدفعة ٣٠ نوفمبر). التسمية بقت صريحة عشان محدش يقراه غلط. */}
                    <time dateTime={l.created_at ?? undefined}>اتحول لرصيد في {formatInstant(l.created_at)}</time>
                    {a?.visible && <ReasonedButton type="button" className="billing-secondary" disabled={!a.allowed || busy} reason={a.allowed ? null : a.reason ?? 'الإجراء مش متاح حاليًا.'}
                      onClick={() => { setCreditAmount((Math.min(avail, applyCap()) / 100).toFixed(2)); setCreditOpen(true); }}>إضافة</ReasonedButton>}
                  </li>;
                })}</ul>
              </section>}
              {!isDraft && data.balances && <section className="invoice-balances" aria-label="رصيد الأسرة">
                <h4>رصيد الأسرة</h4>
                {data.balances.balance === null || data.balances.available === null ? <p>الرصيد مش متاح حاليًا.</p> : <>
                  {/* أرقام الرصيد قايمة تسمية/قيمة زي المجاميع، بدل سطر طويل بنقط بينهم. */}
                  <dl className="invoice-balance-facts">
                    <div><dt>الرصيد</dt><dd><Money amount={data.balances.balance} currency={currency} /></dd></div>
                    <div><dt>المحجوز</dt><dd>{typeof data.balances.reserved === 'number' ? <Money amount={data.balances.reserved} currency={currency} /> : <UnavailableInline />}</dd></div>
                    <div><dt>المتاح بعد الحجز</dt><dd><Money amount={data.balances.available} currency={currency} /></dd></div>
                    <div><dt>أقصى مبلغ للتطبيق</dt><dd>{note(data.balances.max_apply, currency)}</dd></div>
                  </dl>
                </>}
                {/* DE-DISP-01 (QA 4 Dec 2026): لو فيه جزء محجوز، السطر ده بيقول السبب ببساطة قبل الزرار. */}
                {typeof data.balances.reserved === 'number' && data.balances.reserved > 0 && <p className="hint">الجزء المحجوز مربوط بطلب استرداد لسه مفتوح. بيتفك لوحده لما الطلب يتلغي أو يتقفل، وبعدها يبقى متاح للاستخدام.</p>}
                {act_('apply_credit', 'استخدم رصيد الأسرة', openCredit)}
              </section>}
            </div>
          </div>
        </> },
        { key: 'payments', label: 'الدفعات', count: data.payments?.length, content: (!data.payments ? (doc.status === 'draft' ? <EmptyState className="" message="مفيش دفعات على المسودة." /> : <p>الدفعات مش متاحة لحسابك.</p>) : data.payments.length === 0 ? <EmptyState className="" message={`مفيش دفعات على الفاتورة.`} /> : <ListView label="الدفعات" rows={data.payments} rowKey={p=>p.id} empty={<EmptyState message="مفيش دفعات على الفاتورة."/>}
                onRowClick={p=>paymentRow.open===p.id?paymentRow.closePanel():paymentRow.openPanel(p.id)}
                rowDetail={p=>paymentRow.open===p.id?<PaymentRecord id={p.id} reference={p.reference}/>:null}
                columns={[
                {key:'reference',label:'الرقم',render:p=>p.reference?<bdi dir="ltr">{p.reference}</bdi>:<UnavailableInline/>},
                {key:'paid_at',label:'التاريخ',render:p=>formatBusinessDate(p.paid_at,'مش متاح')},
                {key:'created_at',label:'وقت التسجيل',render:p=>formatInstant(p.created_at,undefined,'مش متاح')},
                {key:'amount',label:'إجمالي الدفعة',render:p=><Money amount={p.amount} currency={p.currency}/>},
                {key:'status',label:'الحالة',render:p=>p.reversed?'معكوسة':'غير معكوسة'},
              ]}/>) },
        { key: 'credit_notes', label: 'الإشعارات الدائنة', count: data.credit_notes?.length, content: (!data.credit_notes ? <p>الإشعارات مش متاحة لحسابك.</p> : data.credit_notes.length === 0 ? <EmptyState className="" message={`مفيش إشعارات دائنة.`} /> : <ListView label="الإشعارات الدائنة" primaryColumns={['reference','amount','status']} rows={data.credit_notes} rowKey={n=>n.id} empty={<EmptyState message="مفيش إشعارات دائنة."/>}
                onRowClick={n=>creditRow.open===n.id?creditRow.closePanel():creditRow.openPanel(n.id)}
                rowDetail={n=>creditRow.open===n.id?<CreditNoteRecord id={n.id} reference={n.reference}/>:null}
                columns={[
                {key:'reference',label:'الرقم',render:n=>n.reference?<bdi dir="ltr">{n.reference}</bdi>:<UnavailableInline/>},
                {key:'amount',label:'المبلغ',render:n=><Money amount={n.amount} currency={n.currency}/>},
                {key:'status',label:'الحالة',render:n=>n.status==='confirmed'?'مؤكد':n.status==='cancelled'||n.status==='void'?'ملغاة':<>مسودة {n.created_by!==`user:${me.user.id}`&&<ActionButton action={{visible:true,allowed:!busy,reason:'فيه طلب شغال، استنى لما يخلص.'}} tone="utility" label="تأكيد الإشعار" onClick={()=>void act(()=>api('POST','/billing/credit-notes/'+n.id+'/confirm',{}),'الإشعار اتأكد.')}/>} <ActionButton action={{visible:true,allowed:!busy,reason:'فيه طلب شغال، استنى لما يخلص.'}} tone="utility" label="إلغاء المسودة" onClick={()=>void act(()=>api('POST','/billing/credit-notes/'+n.id+'/cancel',{}),'مسودة الإشعار اتلغت.')}/></>},
                {key:'debt',label:'اتخصم من المستحق',render:n=><Money amount={n.debt_reduction} currency={n.currency}/>},
                {key:'credit',label:'اتضاف لرصيد الأسرة',render:n=><Money amount={n.credit_amount} currency={n.currency}/>},
              ]}/>) },
        ...(actions.ledger?.visible ? [{ key: 'ledger' as const, label: 'القيود', content: (actions.ledger?.visible ? (ledgerError ? <p>القيود ما اتحمّلتش. حدّث الصفحة.</p> : !ledger ? <LoadingState variant="text" label="جارٍ تحميل القيود…" /> : <JournalItems entries={ledger.entries} label="القيود" />) : null) }] : []),
      ]} />
      {preview && <OpenInvoice me={me} id={id} onClose={() => setPreview(false)} onEditDraft={onEditDraft} />}
    </div>}
    </FormSheet></FormViewLayout>
      {printUrl && createPortal(<InvoicePrintPages url={printUrl} layout={printLayout.current} />, document.body)}
  </section>;
}
