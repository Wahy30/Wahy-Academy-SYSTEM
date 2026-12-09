// Ahmed 29 Nov 2026: overdue invoices, payment reversal and refunds on one screen (owner/admin).
// The API re-checks every rule; this screen only collects exact facts and shows results.
import { Panel, useConfirm, EmptyState, ErrorState, LabelSelect, UnavailablePage, ScreenContainer, ActionButton, FormSection } from '../../../web/ui';
import { DisabledReason, reasonAttrs } from '../../../web/ui/disabled-reason';
import './billing.css';
import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from 'react';
import type { Currency } from '../../../contracts/types';
import { api, errorText, MAKER_CHECKER_REASON, REVERSAL_SELF_REASON, RequestError, type Me } from '../../../web/api';
import { ListView } from '../../../web/list/ListView';
import { useResource } from '../../../web/useResource';
import { useOptionalRead } from '../../../web/use-optional-read';
import { useDirectory } from '../../../web/directory';
import { cairoDay, formatDate, invoicesText, overdueInvoicesText } from '../../../web/format';
import { parseMinor } from './money';
import { REFUND_CREDIT_BLOCK, REVERSAL_CREDIT_BLOCK } from '../credit-block';
import { Result, Table, UnavailableInline, noInvoiceReference, statusLabels } from './parts';
import { Money } from '../../../shared/ui/MoneyView';
import { canRecord, validId, validInvoiceReference, validPaymentReference } from './client';
import { loadOverdue, overdueSummary } from './overdue-client';

type PaymentFacts = { payment: { id: string; family_id: string; amount: number; currency: Currency; paid_at: string; kind: string; reversed: boolean; refunded: number }; allocations: { id: string; invoice_id: string; amount: number; invoice_reference?: string | null; invoice_status: string; invoice_balance: number; credit_blocked?: boolean | number }[] };
type CreditLot = { id: string; source_type: string; source_id: string; currency: Currency; original_amount: number; balance: number; invoice_id: string | null; reference?: string | null; payment_id?: string | null };
type Setup = { enabled: boolean; requesters: { id: string; name: string; role: string }[]; pending: { id: string; payment_id: string; amount: number; currency: Currency; reason_code: string; created_at: string; approved_by: string | null }[] };
// تسميات أسباب العكس والمرتجع بقت من ملف مشترك واحد (مراجعة 7 ديسمبر 2026).
import { REVERSAL_REASONS, REFUND_REASONS } from './reversal-reasons';
import { WRITE_FAIL_STEPS, type UiErrorCode } from '../../../shared/error-text';
import { FormNotices, CheckField, TextArea, TextField } from '../../../web/form';
// QA-I28: plain words for why a payment reversal is refused.
export const REVERSAL_CONFLICTS: Readonly<Record<string, string>> = {
  [REVERSAL_SELF_REASON]: 'مينفعش تعكس الدفعة دي بنفسك لأنك أنت اللي سجلتها. لازم مسؤول تاني عنده صلاحية العكس ينفذها.',
  'payment must reconcile before reversal': 'الدفعة دي ملهاش قيد مرحّل في دفتر الحسابات (غالبًا اتسجلت والمصدر مقفول). المالك يرحّل القيد الناقص من «الأرصدة والتحويلات»، وبعدها يعكسها.',
  'refunded payment cannot be reversed': 'الدفعة دي عليها مرتجع، فمينفعش تتعكس.',
  [REVERSAL_CREDIT_BLOCK]: 'مش هينفع نعكس الدفعة لأن الفاتورة عليها إشعار دائن مؤكد أو رصيد مطبّق. عكسها بيرجّع التخفيض ويسيب الرصيد، فالأسرة تاخد نفس المنفعة مرتين. المسار البديل: تسوية بالتصحيحات المحاسبية المعتمدة.',
  'original payment period locked or unavailable': 'شهر الدفعة الأصلي مقفول أو القيد الأصلي مش متاح. افتح الشهر الأول (المالك بس بيقدر يفتحه).',
};
// QA-I15: server names why a refund is blocked; show it in plain words instead of the generic conflict text.
export const REFUND_CONFLICTS: Readonly<Record<string, string>> = {
  // E-8: نفس النصوص مربوطة بسبب السيرفر الجديد، لأن النص الإنجليزي القديم مبقاش يوصل.
  refund_needs_credit_note: 'الفاتورة دي متأكدة في الحسابات، فالمرتجع عليها لازم يكون من رصيد إشعار دائن. اعمل إشعار دائن وأكّده من القسم اللي فوق، وبعدين اختار رصيده هنا.',
  refund_credit_unavailable: 'رصيد الإشعار الدائن مش كفاية أو مش متاح للمبلغ ده، أو مش على نفس الفاتورة اللي الدفعة متخصصة عليها.',
  'refund blocked: confirmed invoice needs a credit note first': 'الفاتورة دي متأكدة في الحسابات، فالمرتجع عليها لازم يكون من رصيد إشعار دائن. اعمل إشعار دائن وأكّده من القسم اللي فوق، وبعدين اختار رصيده هنا.',
  'refund credit unavailable': 'رصيد الإشعار الدائن مش كفاية أو مش متاح للمبلغ ده.',
  'refund credit does not match allocation': 'رصيد الإشعار الدائن ده مش على نفس الفاتورة اللي الدفعة متخصصة عليها.',
  'refund blocked: payment already reversed': 'الدفعة دي اتعكست قبل كده، فمينفعش يتعمل عليها مرتجع.',
  [REFUND_CREDIT_BLOCK]: 'مش هينفع نردّ فلوس عن دفعة على فاتورة عليها إشعار دائن مؤكد أو رصيد مطبّق. الردّ بيرجّع التخفيض ويسيب الرصيد، فالأسرة تاخد نفس المنفعة مرتين. المسار البديل: تسوية بالتصحيحات المحاسبية المعتمدة.',
  'refund blocked: payment not fully allocated': 'الدفعة دي مش متخصصة بالكامل على فواتير، والمرتجع محتاج تخصيص كامل.',
  'refund blocked: family has a legacy refund record': 'الأسرة دي عليها مرتجع قديم متسجل بالطريقة القديمة، فالمرتجع الجديد محتاج مراجعة من المهندس.',
  'refund approval was cancelled': 'الموافقة دي اتلغت. اعمل موافقة جديدة.',
  'refund approval already used': 'المرتجع ده اتسجل خلاص، فمينفعش تلغي الموافقة.',
  'refund payment unavailable or currency mismatch': 'الدفعة مش متاحة للمرتجع أو العملة مختلفة.',
};
const label = (list: readonly (readonly [string, string])[], k: string) => list.find(([v]) => v === k)?.[1] ?? 'سبب مش معروف';

/** خطأ الشاشة: الكود اللي بيتعرض، والنص الحر (لو فيه) تفصيل تحته — مش الرسالة. */
type ScreenError = { code: UiErrorCode; detail?: string };
/** انقطاع الشبكة مالوش كود سيرفر: كود الواجهة `network`، ونصه من نفس السجل. */
const fromError = (e: unknown): ScreenError => e instanceof RequestError ? { code: 'network' } : { code: (e as { reason?: UiErrorCode }).reason ?? (e as { code?: UiErrorCode }).code ?? 'internal' };

export function Corrections({ me }: { me: Me }) {
  if (!canRecord(me)) return <UnavailablePage title="التصحيحات" need="محتاجة صلاحية تسجيل التصحيحات." />;
  return <ScreenContainer className="billing-screen" width="reading">
    <div className="screen-heading"><div><h2>التصحيحات</h2><p className="billing-intro">الفواتير المتأخرة، وعكس دفعة اتسجلت غلط، والإشعارات الدائنة، والمرتجعات. كل خطوة بتتسجل مين عملها وإمتى، ومفيش حاجة بتتحذف.</p></div></div>
    <OverdueSection me={me} />
    <ReversalSection me={me} />
    <CreditNoteSection me={me} />
    <RefundSection me={me} />
  </ScreenContainer>;
}

function OverdueTable({label,mobileCards,children}:{label:string;mobileCards:boolean;children:ReactNode}){return <Table label={label} className="overdue-table" mobileCards={mobileCards}>{children}</Table>;}

function OverdueSection({ me }: { me: Me }) {
  const [currency, setCurrency] = useState<Currency>('USD'), [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null), [busy, setBusy] = useState(false);
  const { resource, reload } = useResource('overdue:' + me.user.id + ':' + currency, (s) => loadOverdue(me, currency, s));
  const families = resource.status === 'ready' ? resource.data.invoices.map((i) => i.family_id) : [];
  const dir = useDirectory(me, families, false);
  const mark = async () => {
    setBusy(true); setNotice(null);
    try { const r = await api<{ event_ids: string[] }>('POST', '/billing/overdue/emit', { currency }); setNotice({ ok: true, text: r.event_ids.length ? `اتسجلت ${overdueInvoicesText(r.event_ids.length)}، والمهام هتطلع للمسؤولين.` : 'كل المتأخرات متسجلة قبل كده.' }); reload(); }
    catch (e) { setNotice({ ok: false, text: errorText(e) }); } finally { setBusy(false); }
  };
  return <Panel variant="billing" aria-labelledby="overdue-h">
    <header className="billing-panel-heading"><div><h3 id="overdue-h">الفواتير المتأخرة</h3><p className="hint">فاتورة غير مسددة أو مسددة جزئيًا وعدى ميعادها والمهلة. المهلة من «إعدادات الحسابات».</p></div>
      <div className="screen-actions"><LabelSelect label="العملة" value={currency} allowEmpty={false} options={[{ key: 'USD', label: 'USD' }, { key: 'EGP', label: 'EGP' }]} onChange={(v) => setCurrency(v as Currency)} />
        <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy || resource.status !== 'ready' || !resource.data.invoices.some((i) => !i.marked)) }} onClick={() => void mark()} label={<>سجّل المتأخرات وطلّع مهام المتابعة</>} /></div></header>
    {notice && <FormNotices items={[{ key: 'notice', tone: 'neutral', role: notice.ok ? 'status' : 'alert', content: notice.text }]} />}
    <Result resource={resource} reload={reload}>{(d) => d.invoices.length === 0 ? <EmptyState message={`مفيش فواتير متأخرة بالـ ${d.currency} (المهلة ${d.grace_days} يوم).`} /> :
      <><OverdueTotal summary={overdueSummary(d)} /><ListView label="الفواتير المتأخرة" rows={d.invoices} rowKey={i=>i.id} tableLayout="responsive" tableAdapter={OverdueTable} empty={<EmptyState message="مفيش فواتير متأخرة."/>} columns={[
          {key:'family',label:'الأسرة',headerScope:'col',mobileLabel:'الأسرة',render:i=><>{dir.family(i.family_id)?.parent_name ?? 'أسرة بدون اسم'}</>},
          {key:'due',label:'الاستحقاق',headerScope:'col',cellClassName:'cell-date',mobileLabel:'الاستحقاق',render:i=><>{formatDate(i.due_date,'مش محدد')}</>},
          {key:'total',label:'الإجمالي',headerScope:'col',mobileLabel:'الإجمالي',render:i=><><Money amount={i.total} currency={i.currency} /></>},
          {key:'allocated',label:'المسدد',headerScope:'col',mobileLabel:'المسدد',render:i=><><Money amount={i.allocated} currency={i.currency} /></>},
          {key:'balance',label:'المتبقي',headerScope:'col',mobileLabel:'المتبقي',render:i=><><strong><Money amount={i.balance} currency={i.currency} /></strong></>},
          {key:'state',label:'الحالة',headerScope:'col',cellClassName:'cell-status',mobileLabel:'الحالة',render:i=><>{i.marked ? 'متعلّمة متأخرة' : 'لسه ما اتعلّمتش كمتأخرة'}</>},
          {key:'invoice',label:'الفاتورة',headerScope:'col',mobileLabel:'الفاتورة',render:i=><><bdi className="cell-id" dir="ltr" title={i.reference ?? undefined}>{'فاتورة '+(i.reference ?? noInvoiceReference)}</bdi></>}
        ]}/></>}</Result>
  </Panel>;
}

/** نفس الملخص اللي بيظهر في كارت «المتأخرات» في لوحة المالك (overdueSummary). */
export function OverdueTotal({ summary }: { summary: ReturnType<typeof overdueSummary> }) {
  return <FormNotices items={[{ key: 'overdue-total', tone: 'neutral', role: 'status', data: { 'data-overdue-count': summary.count }, content: <>{overdueInvoicesText(summary.count)} · المتبقي عليها {summary.balance === null ? 'مش متاح' : <strong><Money amount={summary.balance} currency={summary.currency} /></strong>}{summary.truncated && <> · الجدول بيعرض أقدم الفواتير بس، والعدد والمبلغ فوق للكل</>}</> }]} />;
}

const PAY_LOOKUP_REASON = 'اكتب رقم الدفعة، زي PAY/2026/00001. رقم الفاتورة مش بيتقبل هنا.';
const payOk = (id: string) => { const v = id.trim(); return validId(v) || validPaymentReference(v); };
function usePaymentLookup() {
  const [id, setId] = useState(''), [facts, setFacts] = useState<PaymentFacts | null>(null), [error, setError] = useState<ScreenError | null>(null), [busy, setBusy] = useState(false);
  // QA 5 ديسمبر: ضغطة واحدة كانت بتطلع طلبين GET لنفس الرقم — حارس طلب واحد شغال في المرة.
  const inFlight = useRef(false);
  const load = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setError(null); setFacts(null);
    const v = id.trim();
    if (!validId(v) && !validPaymentReference(v)) { setError({ code: 'validation', detail: PAY_LOOKUP_REASON }); return; }
    setBusy(true);
    // بند 9: رقم الدفعة المقروء PAY/YYYY/NNNNN فيه «/» فمينفعش يبقى جزء من المسار — بيتبعت كـ query على مسار مستقل.
    const path = validId(v) ? '/billing/payments/' + v + '/allocations' : '/billing/payment-allocations?reference=' + encodeURIComponent(v);
    try { setFacts(await api<PaymentFacts>('GET', path)); } catch (e) { setError(fromError(e)); } finally { inFlight.current = false; setBusy(false); }
  };
  return { id, setId, facts, setFacts, error, busy, load };
}
function PaymentLookup({ lookup, inputRef }: { lookup: ReturnType<typeof usePaymentLookup>; inputRef?: Ref<HTMLInputElement> }) {
  // 7 ديسمبر 2026 (حصر جيميناي): الشاشة بترسم الكومبوننت ده في قسمين، و`id` مكتوب بالإيد كان بيتكرر في الصفحة —
  // فالزرارين كانوا بيشاوروا على نفس سطر السبب. المعرّف بيتولد جوه الكومبوننت نفسه (useId) فمستحيل يتكرر.
  const reasonId = useId();
  const f = lookup.facts?.payment;
  return <><div className="billing-fields"><TextField label="رقم الدفعة" inputRef={inputRef} dir="ltr" value={lookup.id} onChange={(v) => { lookup.setId(v); lookup.setFacts(null); }} placeholder="PAY/2026/00001" />
    <div className="billing-form-footer"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(lookup.busy || !payOk(lookup.id)) }} className="billing-secondary" onClick={() => void lookup.load()} {...reasonAttrs(payOk(lookup.id) ? null : PAY_LOOKUP_REASON, reasonId)} label={<>هات بيانات الدفعة</>} /></div></div>
    {!payOk(lookup.id) && <DisabledReason id={reasonId}>{PAY_LOOKUP_REASON}</DisabledReason>}
    {lookup.error && <ErrorState code={lookup.error.code} detail={lookup.error.detail} fixSteps={WRITE_FAIL_STEPS} />}
    {f && <p className="hint">دفعة بمبلغ <Money amount={f.amount} currency={f.currency} /> بتاريخ {formatDate(cairoDay(f.paid_at))}، متخصصة على {invoicesText(lookup.facts!.allocations.length)}{f.reversed ? ' · الدفعة دي اتعكست قبل كده' : ''}{f.refunded ? <> · اترجع منها <Money amount={f.refunded} currency={f.currency} /></> : null}.</p>}
    {f && lookup.facts!.allocations.length > 0 && <ul className="hint">{lookup.facts!.allocations.map((a) => <li key={a.id}>فاتورة {a.invoice_reference ?? noInvoiceReference}: {statusLabels[a.invoice_status] ?? 'مش متاحة'} · المتبقي <Money amount={a.invoice_balance} currency={f.currency} /></li>)}</ul>}</>;
}

function ReversalSection({ me }: { me: Me }) {
  const lookup = usePaymentLookup(), [mode, setMode] = useState<'cash_correction' | 'to_credit'>('cash_correction'), [reason, setReason] = useState('recording_error'), [written, setWritten] = useState('');
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null), [busy, setBusy] = useState(false), [sure, setSure] = useState(false);
  // The confirmation belongs to one payment and one choice: loading another payment or changing type/reason clears it.
  const confirmedFor = useRef<PaymentFacts | null>(null);
  if (confirmedFor.current !== lookup.facts) { confirmedFor.current = lookup.facts; if (sure) setSure(false); }
  // الزر بيتعطّل لو أي فاتورة عليها إشعار دائن مؤكد أو رصيد مطبّق — نفس حارس الخادم (قرار 4:56 ص).
  const creditBlocked = !!lookup.facts?.allocations.some((a) => !!a.credit_blocked);
  const p = lookup.facts?.payment, ready = !!p && !p.reversed && p.kind === 'payment' && !creditBlocked && sure && written.trim().length >= 8;
  // B8-07: أول شرط ناقص بس، بسبب واحد وخطوة واحدة، والمحال إليه اسم المسؤول.
  const owner = me.user.role === 'owner';
  // B8-07 (قاعدة 5 ديسمبر): المانع اللي المستخدم يقدر يصلحه (بيانات/تأكيد/سبب) ميعطّلش الزرار —
  // الضغط بيودّي على أول خانة ناقصة وينقل التركيز ليها، والنص اللي تحته هو نفسه اللي بيتقال.
  // خانة رقم الدفعة مش بتتعرف بـid ثابت: الكومبوننت بيولّد معرّفاته بنفسه، فبنمسك الخانة بـref
  // (كان `paylookup-id` مكرر في الصفحة، فالتركيز كان بيروح لخانة القسم التاني).
  const payInput = useRef<HTMLInputElement>(null);
  const fixTarget = !p ? null : !sure ? 'reverse-sure' : written.trim().length < 8 ? 'reverse-written' : null;
  const hardBlocked = !!p && (p.reversed || p.kind !== 'payment' || creditBlocked);
  const focusMissing = () => { if (!p) { payInput.current?.focus(); return; } if (fixTarget) document.getElementById(fixTarget)?.focus(); };
  const revReason = !p ? 'هات بيانات الدفعة الأول.'
    : p.reversed ? (owner ? 'الدفعة دي اتعكست قبل كده فمينفعش تتعكس تاني. راجع حالة الفواتير المتأثرة تحت.' : 'الدفعة دي اتعكست قبل كده. لو محتاج حاجة تانية كلّم المالك.')
    : p.kind !== 'payment' ? (owner ? 'دي مش دفعة عادية فمينفعش تتعكس من هنا. اختار دفعة عادية.' : 'دي مش دفعة عادية، فمينفعش تتعكس من هنا. كلّم المالك.')
    : creditBlocked ? (owner ? 'الدفعة دي محجوبة بسبب إشعار دائن مؤكد أو رصيد مطبّق فمينفعش تتعكس. راجع إشعار الدائن على الفاتورة.' : 'الدفعة دي محجوبة ومش ممكن تتعكس. كلّم المالك.')
    : !sure ? 'علّم على خانة التأكيد.'
    : written.trim().length < 8 ? 'اكتب سبب العكس، 8 حروف على الأقل.'
    : null;
  const submit = async () => {
    if (!p) return; setBusy(true); setNotice(null);
    try { await api('POST', '/billing/payment-reversals', { payment_id: p.id, currency: p.currency, mode, reason_code: reason, reversal_reason: written.trim(), idempotency_key: crypto.randomUUID() }, undefined, REVERSAL_CONFLICTS); setNotice({ ok: true, text: mode === 'to_credit' ? 'اتعكست الدفعة: المبلغ بقى رصيد للأسرة، مش مرتجع نقدي. راجع حالة كل فاتورة متأثرة تحت بعد التحديث.' : 'اتعكست الدفعة كتصحيح نقدي مسجل في الدفاتر. راجع حالة كل فاتورة متأثرة تحت بعد التحديث.' }); setSure(false); setWritten(''); await lookup.load(); }
    catch (e) { setNotice({ ok: false, text: errorText(e) }); } finally { setBusy(false); }
  };
  return <Panel variant="billing" aria-labelledby="reversal-h"><header className="billing-panel-heading"><div><h3 id="reversal-h">عكس دفعة</h3><p className="hint">لدفعة اتسجلت غلط أو مرتين. الدفعة الأصلية بتفضل في السجل، وبيتعمل قيد عكسي. الفلوس مبتتحركش من هنا.</p></div></header>
    <form noValidate className="billing-form" onSubmit={(e) => { e.preventDefault(); if (ready) void submit(); }}><FormSection legend="بيانات العكس">
      <PaymentLookup lookup={lookup} inputRef={payInput} />
      <div className="billing-fields">
        <LabelSelect label="نوع العكس" value={mode} allowEmpty={false} options={[{ key: 'cash_correction', label: 'تصحيح: الدفعة متحسبش خالص' }, { key: 'to_credit', label: 'الفلوس تفضل رصيد للأسرة' }]} onChange={(v) => { setMode(v as typeof mode); setSure(false); }} />
        <LabelSelect label="السبب" value={reason} allowEmpty={false} options={REVERSAL_REASONS.map(([k, l]) => ({ key: k, label: l }))} onChange={(v) => { setReason(v); setSure(false); }} />
        <TextArea label="سبب العكس كتابةً" id="reverse-written" rows={3} value={written} onChange={(v) => { setWritten(v); setSure(false); }} minLength={8} required placeholder="اكتب سبب العكس بالتفصيل (8 أحرف على الأقل)" />
      </div>
      <CheckField id="reverse-sure" ariaLabel={'متأكد إني عايز أعكس الدفعة دي (' + label(REVERSAL_REASONS, reason) + ')'} label={'متأكد إني عايز أعكس الدفعة دي (' + label(REVERSAL_REASONS, reason) + ')'} checked={sure} onChange={setSure} disabled={!p} />
      {creditBlocked && <FormNotices items={[{ key: 'credit-blocked', tone: 'neutral', role: 'alert', content: REVERSAL_CONFLICTS[REVERSAL_CREDIT_BLOCK] }]} />}
      {notice && <FormNotices items={[{ key: 'notice', tone: 'neutral', role: notice.ok ? 'status' : 'alert', content: notice.text }]} />}
      {revReason && <DisabledReason id="reverse-reason">{revReason}</DisabledReason>}
      <div className="billing-form-footer"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy || hardBlocked) }} type="submit" className="billing-danger" {...reasonAttrs(hardBlocked ? revReason : null, 'reverse-reason')} onClick={(e) => { if (fixTarget) { e.preventDefault(); focusMissing(); } }} label={<>اعكس الدفعة</>} /></div>
    </FormSection></form></Panel>;
}

// Ahmed 1 Dec 2026 (QA-I15 option A): a confirmed invoice is refunded only from a credit note's credit.
type NoteRow = { id: string; reference: string | null; amount: number; currency: Currency; reason_code: string; created_at: string; created_by: string; status: 'draft' | 'confirmed' | 'cancelled'; debt_reduction: number; credit_amount: number };
/** القيمة المعروضة لما الفاتورة ملهاش رقم مخزّن — ممنوع نعرض المعرّف الداخلي مكانه. */
const UNAVAILABLE_REF = 'مش متاح';
type InvoiceCredit = { invoice: { id: string; reference?: string | null; family_id: string; currency: Currency; total: number; status: string; settled: number; managed: boolean }; credited: number; creditable: number; notes: NoteRow[]; reasons: string[] | null };
const CREDIT_REASONS: Record<string, string> = { correction: 'تصحيح', service_cancelled: 'إلغاء الخدمة', other: 'سبب تاني' };
const NOTE_STATUS: Record<NoteRow['status'], string> = { draft: 'مسودة (مستني تأكيد)', confirmed: 'متأكد', cancelled: 'ملغي' };
export const MAKER_CHECKER_TEXT = 'اللي عمل المسودة مينفعش يأكدها بنفسه. لازم مالك أو أدمن تاني يأكدها.';
export const CREDIT_CONFLICTS: Readonly<Record<string, string>> = {
  [MAKER_CHECKER_REASON]: MAKER_CHECKER_TEXT,
  'confirmed invoice unavailable': 'الفاتورة دي مش متأكدة في الحسابات أو مش متاحة، فمينفعش عليها إشعار دائن.',
  'creditable balance exceeded': 'المبلغ أكبر من اللي فاضل يتعمل عليه إشعار دائن في الفاتورة دي.',
  'correction ledger source disabled': 'مصدر «الإشعار الدائن» مقفول في دفتر الحسابات. المالك يفتحه من «إعدادات الحسابات».',
  'payment must reconcile before credit': 'دفعة على الفاتورة دي لسه متطابقتش مع دفتر الحسابات، فمينفعش يطلع رصيد للأسرة قبل المطابقة.',
  'invoice already refunded': 'الفاتورة دي اترجع عليها مرتجع قديم، فمينفعش عليها إشعار دائن.',
  'credit note unavailable': 'الإشعار الدائن ده مش متاح أو حالته اتغيرت.',
  'credit note changed': 'الإشعار الدائن اتغير في نفس الوقت. حدّث وجرّب تاني.',
  'credit confirmation changed': 'التأكيد اتغير في نفس الوقت. حدّث وجرّب تاني.',
  'correction accounting period locked': 'الشهر المحاسبي ده مقفول.',
};
function CreditNoteSection({ me }: { me: Me }) {
  const [id, setId] = useState(''), [data, setData] = useState<InvoiceCredit | null>(null), [error, setError] = useState<ScreenError | null>(null), [busy, setBusy] = useState(false);
  const [amountText, setAmount] = useState(''), [reason, setReason] = useState(''), [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const load = async (typed = id.trim()) => {
    setError(null);
    // 0140 (أحمد 12:48 ص + 1:06 ص): الخانة بتقبل رقم الفاتورة أو المعرّف الداخلي، لكن بعد الجلب بتعرض رقم الفاتورة بس،
    // والمعرّف الداخلي مبيظهرش ولا كمثال ولا كقيمة محفوظة؛ ولو الفاتورة بلا رقم مخزّن تظهر «غير متاح» مش المُدخل القديم.
    if (typed === UNAVAILABLE_REF && data) { setBusy(true); try { const d = await api<InvoiceCredit>('GET', '/billing/invoices/' + data.invoice.id + '/credit'); setData(d); setReason((r) => r && d.reasons?.includes(r) ? r : d.reasons?.[0] ?? ''); } catch (e) { setError(fromError(e)); } finally { setBusy(false); } return; }
    if (!validId(typed) && !validInvoiceReference(typed)) { setData(null); setError({ code: 'validation', detail: 'رقم الفاتورة مش صحيح. انسخه من «فواتير الأسر».' }); return; }
    setBusy(true);
    try {
      let invoiceId = typed;
      if (!validId(typed)) {
        const found = await api<{ rows?: { id?: string }[] }>('GET', '/billing/invoices?limit=1&reference=' + encodeURIComponent(typed));
        const hit = Array.isArray(found?.rows) ? found.rows.find((r) => validId(r?.id)) : undefined;
        if (!hit) { setData(null); setError({ code: 'not_found', detail: 'مفيش فاتورة بالرقم ده. راجع الرقم من «فواتير الأسر».' }); return; }
        invoiceId = hit.id!;
      }
      const d = await api<InvoiceCredit>('GET', '/billing/invoices/' + invoiceId + '/credit');
      setData(d); setId(d.invoice.reference ?? UNAVAILABLE_REF);
      setReason((r) => r && d.reasons?.includes(r) ? r : d.reasons?.[0] ?? '');
    } catch (e) { setData(null); setError(fromError(e)); } finally { setBusy(false); }
  };
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setNotice(null);
    try { await fn(); setNotice({ ok: true, text: ok }); await load(data!.invoice.id); } catch (e) { setNotice({ ok: false, text: errorText(e) }); } finally { setBusy(false); }
  };
  const i = data?.invoice, amount = parseMinor(amountText), canCreate = !!i && i.managed && !!reason && amount !== null && amount > 0 && amount <= (data?.creditable ?? 0);
  // B8: سبب واضح للزرار المعطّل، أول شرط ناقص بس.
  const createReason = !i ? 'هات بيانات الفاتورة الأول.'
    : !i.managed ? 'الفاتورة دي مش متأكدة في الحسابات، فالإشعار عليها بيتعمل من قسم المرتجعات.'
    : data!.reasons === null ? 'أسباب الإشعار الدائن في الإعدادات مش صالحة. المالك يصلحها الأول.'
    : !reason ? 'اختار سبب الإشعار.'
    : amount === null ? 'اكتب مبلغ صحيح، رقمين عشريين على الأكثر.'
    : amount <= 0 ? 'المبلغ لازم يكون أكبر من صفر.'
    : amount > (data?.creditable ?? 0) ? 'المبلغ أكبر من الفاضل على الفاتورة.'
    : null;
  const create = () => act(() => api('POST', '/billing/credit-notes', { invoice_id: i!.id, amount, currency: i!.currency, reason_code: reason, idempotency_key: crypto.randomUUID() }, undefined, CREDIT_CONFLICTS).then(() => setAmount('')), 'اتعملت مسودة الإشعار الدائن. لازم حد تاني من الإدارة أو المالك يأكّدها.');
  const confirm = (n: NoteRow) => act(() => api('POST', '/billing/credit-notes/' + n.id + '/confirm', {}, undefined, CREDIT_CONFLICTS), 'اتأكد الإشعار الدائن. لو الفاتورة كانت مسددة، المبلغ بقى رصيد للأسرة وتقدر تعمل منه مرتجع تحت.');
  const cancel = (n: NoteRow) => act(() => api('POST', '/billing/credit-notes/' + n.id + '/cancel', {}, undefined, CREDIT_CONFLICTS), 'اتلغت مسودة الإشعار الدائن.');
  return <Panel variant="billing" aria-labelledby="credit-h"><header className="billing-panel-heading"><div><h3 id="credit-h">إشعار دائن على فاتورة</h3><p className="hint">بيقلل مستحق فاتورة متأكدة. الجزء اللي مكانش لسه مسدد بيتشال من الدين، والجزء المسدد بيبقى رصيد للأسرة، ومنه بس يتعمل مرتجع فلوس. محتاج شخصين: واحد يعمل المسودة والتاني يأكّدها.</p></div></header>
    <form noValidate className="billing-form" onSubmit={(e) => { e.preventDefault(); if (canCreate) void create(); }}><FormSection legend="الفاتورة">
      <div className="billing-fields"><TextField label="رقم الفاتورة" dir="ltr" value={id} onChange={(v) => { setId(v); setData(null); setNotice(null); }} placeholder="INV/2026/00161" />
        <div className="billing-form-footer"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy || !id.trim()) }} className="billing-secondary" onClick={() => void load()} {...reasonAttrs(id.trim() ? null : 'اكتب رقم الفاتورة.', 'invoice-lookup-reason')} label={<>هات بيانات الفاتورة</>} /></div></div>
      {!id.trim() && <DisabledReason id="invoice-lookup-reason">اكتب رقم الفاتورة.</DisabledReason>}
      {error && <ErrorState code={error.code} detail={error.detail} fixSteps={WRITE_FAIL_STEPS} />}
      {i && <p className="hint">فاتورة بإجمالي <Money amount={i.total} currency={i.currency} />، المسدد منها <Money amount={i.settled} currency={i.currency} />، عليها إشعارات دائنة متأكدة بـ <Money amount={data!.credited} currency={i.currency} />، وفاضل يتعمل عليها لحد <Money amount={data!.creditable} currency={i.currency} />.{i.managed ? '' : ' الفاتورة دي مش متأكدة في الحسابات (فاتورة قديمة)، فالمرتجع عليها بيتعمل مباشرة من قسم المرتجعات.'}</p>}
      {data && data.notes.length > 0 && <ListView label="الإشعارات الدائنة على الفاتورة" rows={data.notes} rowKey={n=>n.id} tableLayout="plain" primaryColumns={['ref','amount','action']} tableAdapter={Table} empty={<EmptyState message="مفيش إشعارات دائنة على الفاتورة دي."/>} columns={[
          {key:'ref',label:'الرقم',headerScope:'col',render:n=><>{n.reference ? <bdi dir="ltr">{n.reference}</bdi> : n.status === 'confirmed' ? <UnavailableInline /> : 'لسه ما اتصدرش'}</>},
          {key:'amount',label:'المبلغ',headerScope:'col',render:n=><><Money amount={n.amount} currency={n.currency} /></>},
          {key:'reason',label:'السبب',headerScope:'col',render:n=><>{CREDIT_REASONS[n.reason_code] ?? n.reason_code}</>},
          {key:'state',label:'الحالة',headerScope:'col',render:n=><>{NOTE_STATUS[n.status]}</>},
          {key:'debt',label:'اتشال من الدين',headerScope:'col',render:n=><>{n.status === 'confirmed' ? <Money amount={n.debt_reduction} currency={n.currency} /> : 'لسه ما اتأكدش'}</>},
          {key:'credit',label:'بقى رصيد',headerScope:'col',render:n=><>{n.status === 'confirmed' ? <Money amount={n.credit_amount} currency={n.currency} /> : 'لسه ما اتأكدش'}</>},
          {key:'action',label:'إجراء',headerScope:'col',render:n=>{const mine=n.created_by==='user:'+me.user.id;return <>{n.status === 'draft' ? <><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy || mine) }} title={mine ? 'اللي عمل المسودة ميأكدهاش' : undefined} onClick={() => void confirm(n)} label={<>أكّد</>} /> <ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" action={{ visible: true, allowed: !(busy) }} label={<>الغي</>} onClick={() => void cancel(n)} />{mine && <span className="hint"> لازم حد تاني يأكّدها</span>}</> : ''}</>;}}
        ]}/>}
      {i?.managed && <><div className="billing-fields">
        <TextField label={'مبلغ الإشعار (' + i.currency + ')'} dir="ltr" inputMode="decimal" value={amountText} onChange={setAmount} invalid={amountText !== '' && !canCreate} />
        <LabelSelect label="السبب" value={reason} allowEmpty={false} options={(data!.reasons ?? []).map((r) => ({ key: r, label: CREDIT_REASONS[r] ?? r }))} onChange={setReason} />
      </div>
      {data!.reasons === null && <FormNotices items={[{ key: 'reasons-invalid', tone: 'neutral', role: 'alert', content: 'أسباب الإشعار الدائن في الإعدادات مش صالحة. المالك يصلحها الأول.' }]} />}
      {createReason && <DisabledReason id="credit-create-reason">{createReason}</DisabledReason>}
      <div className="billing-form-footer"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy || !canCreate) }} type="submit" {...reasonAttrs(createReason, 'credit-create-reason')} label={<>اعمل مسودة إشعار دائن</>} /></div></>}
            {notice && <FormNotices items={[{ key: 'notice', tone: 'neutral', role: notice.ok ? 'status' : 'alert', content: notice.text }]} />}
    </FormSection></form></Panel>;
}

function RefundSection({ me }: { me: Me }) {
  const { resource, reload } = useResource('refund-setup:' + me.user.id, (s) => api<Setup>('GET', '/billing/refund-setup', undefined, s));
  return <Panel variant="billing" aria-labelledby="refund-h"><header className="billing-panel-heading"><div><h3 id="refund-h">المرتجعات</h3><p className="hint">المرتجع محتاج شخصين: واحد من الإدارة أو المالك يوافق، والتاني يسجّله بعد ما الفلوس ترجع فعلًا للأسرة بالكود اللي بيطلع من الموافقة.</p></div></header>
    <Result resource={resource} reload={reload}>{(d) => !d.enabled ? <p className="hint">المرتجعات مقفولة حاليًا من الإعدادات.</p> : <>
      <RefundApprove setup={d} />
      <RefundRecord setup={d} onDone={reload} />
    </>}</Result></Panel>;
}
// دوت round70 (ثانيًا، رِلي 5:31:15 م): المفتاح ما يتولّدش عند الفتح/التحديث — زر «موافقة جديدة» هو اللي بيولّده صراحة. قفل إرسال متزامن جوه المعالج، وعند النتيجة غير المؤكدة المفتاح والبيانات بيفضلوا كما هما فإعادة المحاولة بنفس المفتاح آمنة.
export function useRefundApproval() {
  const [key, setKey] = useState<string | null>(null), [busy, setBusy] = useState(false), [done, setDone] = useState<string | null>(null);
  const inflight = useRef(false);
  const begin = () => { if (inflight.current) return null; const k = crypto.randomUUID(); setKey(k); setDone(null); return k; };
  const submit = async (call: (key: string) => Promise<void>): Promise<'ok' | 'error' | 'locked'> => {
    if (inflight.current || !key || done) return 'locked';
    inflight.current = true; setBusy(true);
    try { await call(key); setDone(key); return 'ok'; }
    catch { return 'error'; }
    finally { inflight.current = false; setBusy(false); }
  };
  return { key, busy, done, begin, submit };
}
function RefundApprove({ setup }: { setup: Setup }) {
  const lookup = usePaymentLookup(), [amountText, setAmount] = useState(''), [reason, setReason] = useState('service_cancelled'), [who, setWho] = useState('');
  const approval = useRefundApproval(), key = approval.key, code = approval.done, busy = approval.busy;
  const [error, setError] = useState<ScreenError | null>(null);
  // Credit lots (from confirmed credit notes) on this payment's invoices: a confirmed invoice is refunded only from one of them.
  // ٩ ديسمبر ٢٠٢٦: القراءة دي كانت بتقع على `setLots([])` فالفشل كان بيبان «مفيش أرصدة دائنة»،
  // والفورم يتقفل والموظف واقف مش عارف ليه. دلوقتي الفشل بيقول نفسه والاختيار بيفضل مقفول.
  const facts = lookup.facts;
  const lotsKey = facts ? 'credit:' + facts.payment.family_id + ':' + facts.payment.currency : null;
  const lotsRead = useOptionalRead<CreditLot[]>(lotsKey, (signal) =>
    api<{ lots: CreditLot[] }>('GET', '/billing/families/' + facts!.payment.family_id + '/credit?currency=' + facts!.payment.currency, undefined, signal)
      .then((r) => r.lots.filter((l) => l.balance > 0 && (facts!.payment.reversed ? l.payment_id === facts!.payment.id && facts!.allocations.length === 1 : l.invoice_id !== null && facts!.allocations.some((a) => a.invoice_id === l.invoice_id)))));
  const lots = lotsRead.data, lotsFailed = lotsRead.failed;
  const [lotId, setLotId] = useState('');
  useEffect(() => { setLotId(''); }, [lotsKey]);
  const lot = lots?.find((l) => l.id === lotId) ?? null, lotAllocation = lot ? (lot.payment_id ? lookup.facts?.allocations[0] ?? null : lookup.facts?.allocations.find((a) => a.invoice_id === lot.invoice_id) ?? null) : null;
  const p = lookup.facts?.payment, amount = parseMinor(amountText), left = p ? Math.min(p.amount - p.refunded, lot ? Math.min(lot.balance, lotAllocation?.amount ?? 0) : Infinity) : 0;
  const valid = !!p && (!p.reversed || (!!lot && lot.payment_id === p.id)) && amount !== null && amount > 0 && amount <= left && !!who && (!lot || !!lotAllocation);
  const split = () => { if (lot) return lotAllocation && amount !== null && amount <= lotAllocation.amount ? [{ allocation_id: lotAllocation.id, amount }] : null; let rest = amount ?? 0; const out: { allocation_id: string; amount: number }[] = []; for (const a of lookup.facts?.allocations ?? []) { if (rest <= 0) break; const n = Math.min(rest, a.amount); out.push({ allocation_id: a.id, amount: n }); rest -= n; } return rest === 0 ? out : null; };
  const submit = async () => {
    const allocations = split(); if (!p || !allocations || amount === null) { setError({ code: 'validation', detail: 'المبلغ أكبر من المتبقي على الفواتير المختارة. قلّل المبلغ أو ضيف فاتورة تانية.' }); return; }
    setError(null);
    let failed: unknown = null;
    const out = await approval.submit(async (k) => { try { await api('POST', '/billing/refund-approvals', { payment_id: p.id, amount, currency: p.currency, reason_code: reason, allocations, idempotency_key: k, requester_user_id: who, ...(lot ? { credit_lot_id: lot.id } : {}) }, undefined, REFUND_CONFLICTS); } catch (e) { failed = e; throw e; } });
    if (out === 'error') setError({ code: 'internal', detail: failed instanceof RequestError ? 'الاتصال اتقطع قبل ما نتأكد إن الموافقة اتسجلت. البيانات والمفتاح محفوظين زي ما هم، فتقدر تعيد بنفس البيانات.' : errorText(failed) });
  };
  const fresh = () => { setAmount(''); setWho(''); setLotId(''); setError(null); approval.begin(); };
  if (!setup.requesters.length) return <p className="hint">محتاج حساب إدارة أو مالك تاني نشط عشان يسجّل المرتجع.</p>;
  return <form noValidate className="billing-form" onSubmit={(e) => { e.preventDefault(); if (valid) void submit(); }}><FormSection legend="1. موافقة على مرتجع">
    <PaymentLookup lookup={lookup} />
    <div className="billing-fields">
      {lotsFailed && <ErrorState code="network" />}
      <LabelSelect label="من رصيد الأسرة (إشعار دائن أو فاتورة ملغاة)" value={lotId} disabled={!lots} emptyLabel="من غير رصيد (فاتورة قديمة مش متأكدة)" options={(lots ?? []).map((l) => ({ key: l.id, label: 'رصيد ' + (l.balance / 100).toFixed(2) + ' ' + l.currency + (l.invoice_id ? ' · فاتورة ' + (l.reference ?? noInvoiceReference) : ' · من إلغاء فاتورة (رصيد الأسرة)') }))} onChange={setLotId} />
      <TextField label={p ? 'المبلغ (' + p.currency + ')' : 'المبلغ'} dir="ltr" inputMode="decimal" value={amountText} onChange={setAmount} invalid={amountText !== '' && (amount === null || amount > left)} />
      <LabelSelect label="السبب" value={reason} allowEmpty={false} options={REFUND_REASONS.map(([k, l]) => ({ key: k, label: l }))} onChange={setReason} />
      <LabelSelect label="اللي هيسجّل المرتجع" value={who} options={setup.requesters.map((u) => ({ key: u.id, label: u.name }))} onChange={setWho} />
    </div>
    {error && <ErrorState code={error.code} detail={error.detail} fixSteps={WRITE_FAIL_STEPS} />}
    {code && <FormNotices items={[{ key: 'refund-code', tone: 'neutral', role: 'status', content: <>اتوافق على المرتجع. ابعت الكود ده للي هيسجّله: <bdi dir="ltr" className="cell-id">{code}</bdi></> }]} />}
    <div className="billing-form-footer">{!key || code
      ? <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} onClick={fresh} label={<>إعادة ضبط الموافقة</>} />
      : <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy || !valid) }} type="submit" label={<>وافق على المرتجع</>} />}</div>
  </FormSection></form>;
}
function RefundRecord({ setup, onDone }: { setup: Setup; onDone: () => void }) {
  const [pick, setPick] = useState(''), [code, setCode] = useState(''), [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null), [busy, setBusy] = useState(false);
  const { askReason, node: reasonNode } = useConfirm();
  const submit = async () => {
    setBusy(true); setNotice(null);
    try { await api('POST', '/billing/refunds', { approval_id: pick, idempotency_key: code.trim() }); setNotice({ ok: true, text: 'اتسجل المرتجع.' }); setPick(''); setCode(''); onDone(); }
    catch (e) { setNotice({ ok: false, text: errorText(e) }); } finally { setBusy(false); }
  };
  // M28: an approval that names the wrong recorder can be cancelled (with a reason) instead of staying stuck.
  const cancel = async () => {
    if (!pick) return;
    const reason = (await askReason({ title: 'إلغاء موافقة المرتجع', label: 'سبب إلغاء الموافقة (3 حروف على الأقل)', confirmLabel: 'إلغاء الموافقة', maxLength: 200 }))?.trim(); if (!reason) return;
    setBusy(true); setNotice(null);
    try { await api('POST', `/billing/refund-approvals/${pick}/cancel`, { reason }); setNotice({ ok: true, text: 'اتلغت الموافقة. اعمل موافقة جديدة وحدد الشخص الصح.' }); setPick(''); setCode(''); onDone(); }
    catch (e) { setNotice({ ok: false, text: errorText(e) }); } finally { setBusy(false); }
  };
  return <form noValidate className="billing-form" onSubmit={(e) => { e.preventDefault(); if (pick && code.trim()) void submit(); }}><FormSection legend="2. تسجيل مرتجع اتوافق عليه">{reasonNode}
    {setup.pending.length === 0 ? <EmptyState message={`مفيش مرتجعات مستنياك.`} /> : <>
      <div className="billing-fields"><LabelSelect label="المرتجع" value={pick} options={setup.pending.map((a) => ({ key: a.id, label: (a.amount / 100).toFixed(2) + ' ' + a.currency + ' · ' + label(REFUND_REASONS, a.reason_code) + (a.approved_by ? ' · وافق ' + a.approved_by : '') }))} onChange={setPick} />
        <TextField label="كود الموافقة" dir="ltr" value={code} onChange={setCode} /></div>
      {notice && <FormNotices items={[{ key: 'notice', tone: 'neutral', role: notice.ok ? 'status' : 'alert', content: notice.text }]} />}
      <div className="billing-form-footer"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy || !pick || !code.trim()) }} type="submit" label={<>سجّل المرتجع</>} /><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy || !pick) }} className="secondary" onClick={() => void cancel()} label={<>إلغاء الموافقة دي</>} /></div></>}
  </FormSection></form>;
}
