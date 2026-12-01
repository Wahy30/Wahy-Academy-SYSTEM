// Ahmed 29 Nov 2026: overdue invoices, payment reversal and refunds on one screen (owner/admin).
// The API re-checks every rule; this screen only collects exact facts and shows results.
import './billing.css';
import { useRef, useState } from 'react';
import type { Currency } from '../../../contracts/types';
import { api, errorText, type Me } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { useDirectory } from '../../../web/directory';
import { formatDate } from '../../../web/format';
import { parseMinor } from './money';
import { Money, Result, Table } from './parts';
import { canRecord, validId } from './client';
import { loadOverdue, overdueSummary } from './overdue-client';

type PaymentFacts = { payment: { id: string; family_id: string; amount: number; currency: Currency; paid_at: string; kind: string; reversed: boolean; refunded: number }; allocations: { id: string; invoice_id: string; amount: number }[] };
type Setup = { enabled: boolean; requesters: { id: string; name: string; role: string }[]; pending: { id: string; payment_id: string; amount: number; currency: Currency; reason_code: string; created_at: string; approved_by: string | null }[] };
const REVERSAL_REASONS = [['recording_error', 'غلط في التسجيل'], ['duplicate_payment', 'دفعة متسجلة مرتين'], ['reallocate', 'إعادة تخصيص على فواتير تانية'], ['correction', 'تصحيح'], ['other', 'سبب تاني']] as const;
const REFUND_REASONS = [['service_cancelled', 'الخدمة اتلغت'], ['duplicate_payment', 'دفعة متكررة'], ['other', 'سبب تاني']] as const;
// QA-I15: server names why a refund is blocked; show it in plain words instead of the generic conflict text.
export const REFUND_CONFLICTS: Readonly<Record<string, string>> = {
  'refund blocked: confirmed invoice needs a credit note first': 'الفاتورة دي متأكدة في الحسابات، فالمرتجع عليها لازم يتعمل من إشعار دائن (credit note) على الفاتورة الأول. الخطوة دي لسه مش موجودة في الشاشة.',
  'refund blocked: payment already reversed': 'الدفعة دي اتعكست قبل كده، فمينفعش يتعمل عليها مرتجع.',
  'refund blocked: payment not fully allocated': 'الدفعة دي مش متخصصة بالكامل على فواتير، والمرتجع محتاج تخصيص كامل.',
  'refund blocked: family has a legacy refund record': 'الأسرة دي عليها مرتجع قديم متسجل بالطريقة القديمة، فالمرتجع الجديد محتاج مراجعة من المهندس.',
  'refund payment unavailable or currency mismatch': 'الدفعة مش متاحة للمرتجع أو العملة مختلفة.',
};
const label = (list: readonly (readonly [string, string])[], k: string) => list.find(([v]) => v === k)?.[1] ?? k;

export function Corrections({ me }: { me: Me }) {
  if (!canRecord(me)) return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  return <section className="billing-screen">
    <div className="screen-heading"><div><h2>المتأخرات والتصحيحات</h2><p className="billing-intro">الفواتير المتأخرة، وعكس دفعة اتسجلت غلط، والمرتجعات. كل خطوة بتتسجل مين عملها وإمتى، ومفيش حاجة بتتمسح.</p></div></div>
    <OverdueSection me={me} />
    <ReversalSection />
    <RefundSection me={me} />
  </section>;
}

function OverdueSection({ me }: { me: Me }) {
  const [currency, setCurrency] = useState<Currency>('USD'), [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null), [busy, setBusy] = useState(false);
  const { resource, reload } = useResource('overdue:' + me.user.id + ':' + currency, (s) => loadOverdue(me, currency, s));
  const families = resource.status === 'ready' ? resource.data.invoices.map((i) => i.family_id) : [];
  const dir = useDirectory(me, families, false);
  const mark = async () => {
    setBusy(true); setNotice(null);
    try { const r = await api<{ event_ids: string[] }>('POST', '/billing/overdue/emit', { currency }); setNotice({ ok: true, text: r.event_ids.length ? `اتسجلت ${r.event_ids.length} فاتورة متأخرة، والمهام هتطلع للمسؤولين.` : 'كل المتأخرات متسجلة قبل كده.' }); reload(); }
    catch (e) { setNotice({ ok: false, text: errorText(e) }); } finally { setBusy(false); }
  };
  return <section className="billing-panel" aria-labelledby="overdue-h">
    <header className="billing-panel-heading"><div><h3 id="overdue-h">الفواتير المتأخرة</h3><p className="hint">فاتورة مفتوحة أو مدفوعة جزئيًا وعدى ميعادها والمهلة. المهلة من «إعدادات الفلوس».</p></div>
      <div className="screen-actions"><label>العملة<select value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}><option value="USD">USD</option><option value="EGP">EGP</option></select></label>
        <button type="button" disabled={busy || resource.status !== 'ready' || !resource.data.invoices.some((i) => !i.marked)} onClick={() => void mark()}>سجّل المتأخرات وطلّع مهام المتابعة</button></div></header>
    {notice && <p role={notice.ok ? 'status' : 'alert'} className="billing-notice">{notice.text}</p>}
    <Result resource={resource} reload={reload}>{(d) => d.invoices.length === 0 ? <p className="hint">مفيش فواتير متأخرة بالـ {d.currency} (المهلة {d.grace_days} يوم).</p> :
      <><OverdueTotal summary={overdueSummary(d)} /><Table label="الفواتير المتأخرة"><thead><tr><th scope="col">الأسرة</th><th scope="col">ميعاد الاستحقاق</th><th scope="col">الإجمالي</th><th scope="col">المدفوع</th><th scope="col">الباقي</th><th scope="col">الحالة</th><th scope="col">رقم الفاتورة</th></tr></thead>
        <tbody>{d.invoices.map((i) => <tr key={i.id}><td>{dir.family(i.family_id)?.parent_name ?? '—'}</td><td>{formatDate(i.due_date)}</td><td><Money amount={i.total} currency={i.currency} /></td><td><Money amount={i.allocated} currency={i.currency} /></td><td><strong><Money amount={i.balance} currency={i.currency} /></strong></td><td>{i.marked ? 'متسجلة متأخرة' : 'لسه متسجلتش'}</td><td><bdi className="cell-id" dir="ltr">{i.id}</bdi></td></tr>)}</tbody></Table></>}</Result>
  </section>;
}

/** نفس الملخص اللي بيظهر في كارت «المتأخرات» في لوحة المالك (overdueSummary). */
export function OverdueTotal({ summary }: { summary: ReturnType<typeof overdueSummary> }) {
  return <p className="billing-notice" role="status" data-overdue-count={summary.count}>{summary.count} فاتورة متأخرة · الباقي عليها {summary.balance === null ? 'غير متاح' : <strong><Money amount={summary.balance} currency={summary.currency} /></strong>}</p>;
}

function usePaymentLookup() {
  const [id, setId] = useState(''), [facts, setFacts] = useState<PaymentFacts | null>(null), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const load = async () => {
    setError(null); setFacts(null);
    if (!validId(id.trim())) { setError('رقم الدفعة مش صحيح. انسخه من «الفواتير والمدفوعات».'); return; }
    setBusy(true);
    try { setFacts(await api<PaymentFacts>('GET', '/billing/payments/' + id.trim() + '/allocations')); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  return { id, setId, facts, setFacts, error, busy, load };
}
function PaymentLookup({ lookup }: { lookup: ReturnType<typeof usePaymentLookup> }) {
  const f = lookup.facts?.payment;
  return <><div className="billing-fields"><label>رقم الدفعة<input dir="ltr" value={lookup.id} onChange={(e) => { lookup.setId(e.target.value); lookup.setFacts(null); }} placeholder="01J..." /></label>
    <div className="billing-form-footer"><button type="button" className="billing-secondary" disabled={lookup.busy || !lookup.id.trim()} onClick={() => void lookup.load()}>هات بيانات الدفعة</button></div></div>
    {lookup.error && <p role="alert" className="billing-notice">{lookup.error}</p>}
    {f && <p className="hint">دفعة بمبلغ <Money amount={f.amount} currency={f.currency} /> بتاريخ {formatDate(f.paid_at.slice(0, 10))}، متخصصة على {lookup.facts!.allocations.length} فاتورة{f.reversed ? ' · الدفعة دي اتعكست قبل كده' : ''}{f.refunded ? <> · اترجع منها <Money amount={f.refunded} currency={f.currency} /></> : null}.</p>}</>;
}

function ReversalSection() {
  const lookup = usePaymentLookup(), [mode, setMode] = useState<'cash_correction' | 'to_credit'>('cash_correction'), [reason, setReason] = useState('recording_error');
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null), [busy, setBusy] = useState(false), [sure, setSure] = useState(false);
  // The confirmation belongs to one payment and one choice: loading another payment or changing type/reason clears it.
  const confirmedFor = useRef<PaymentFacts | null>(null);
  if (confirmedFor.current !== lookup.facts) { confirmedFor.current = lookup.facts; if (sure) setSure(false); }
  const p = lookup.facts?.payment, ready = !!p && !p.reversed && p.kind === 'payment' && sure;
  const submit = async () => {
    if (!p) return; setBusy(true); setNotice(null);
    try { await api('POST', '/billing/payment-reversals', { payment_id: p.id, currency: p.currency, mode, reason_code: reason, idempotency_key: crypto.randomUUID() }); setNotice({ ok: true, text: 'اتعكست الدفعة، والفواتير رجعت مفتوحة بالمبلغ ده.' }); setSure(false); await lookup.load(); }
    catch (e) { setNotice({ ok: false, text: errorText(e) }); } finally { setBusy(false); }
  };
  return <section className="billing-panel" aria-labelledby="reversal-h"><header className="billing-panel-heading"><div><h3 id="reversal-h">عكس دفعة</h3><p className="hint">لدفعة اتسجلت غلط أو مرتين. الدفعة الأصلية بتفضل في السجل، وبيتعمل قيد عكسي. الفلوس مبتتحركش من هنا.</p></div></header>
    <form className="billing-form" onSubmit={(e) => { e.preventDefault(); if (ready) void submit(); }}><fieldset><legend>بيانات العكس</legend>
      <PaymentLookup lookup={lookup} />
      <div className="billing-fields">
        <label>نوع العكس<select value={mode} onChange={(e) => { setMode(e.target.value as typeof mode); setSure(false); }}><option value="cash_correction">تصحيح: الدفعة متحسبش خالص</option><option value="to_credit">الفلوس تفضل رصيد للأسرة</option></select></label>
        <label>السبب<select value={reason} onChange={(e) => { setReason(e.target.value); setSure(false); }}>{REVERSAL_REASONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      </div>
      <label><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} disabled={!p} /> متأكد إني عايز أعكس الدفعة دي ({label(REVERSAL_REASONS, reason)})</label>
      {notice && <p role={notice.ok ? 'status' : 'alert'} className="billing-notice">{notice.text}</p>}
      <div className="billing-form-footer"><button type="submit" className="billing-danger" disabled={busy || !ready}>اعكس الدفعة</button></div>
    </fieldset></form></section>;
}

function RefundSection({ me }: { me: Me }) {
  const { resource, reload } = useResource('refund-setup:' + me.user.id, (s) => api<Setup>('GET', '/billing/refund-setup', undefined, s));
  return <section className="billing-panel" aria-labelledby="refund-h"><header className="billing-panel-heading"><div><h3 id="refund-h">المرتجعات</h3><p className="hint">المرتجع محتاج شخصين: واحد من الإدارة أو المالك يوافق، والتاني يسجّله بعد ما الفلوس ترجع فعلًا للأسرة بالكود اللي بيطلع من الموافقة.</p></div></header>
    <Result resource={resource} reload={reload}>{(d) => !d.enabled ? <p className="hint">المرتجعات مقفولة حاليًا من الإعدادات.</p> : <>
      <RefundApprove setup={d} />
      <RefundRecord setup={d} onDone={reload} />
    </>}</Result></section>;
}
function RefundApprove({ setup }: { setup: Setup }) {
  const lookup = usePaymentLookup(), [amountText, setAmount] = useState(''), [reason, setReason] = useState('service_cancelled'), [who, setWho] = useState('');
  const [code, setCode] = useState<string | null>(null), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const p = lookup.facts?.payment, amount = parseMinor(amountText), left = p ? p.amount - p.refunded : 0;
  const valid = !!p && !p.reversed && amount !== null && amount <= left && !!who;
  const split = () => { let rest = amount ?? 0; const out: { allocation_id: string; amount: number }[] = []; for (const a of lookup.facts?.allocations ?? []) { if (rest <= 0) break; const n = Math.min(rest, a.amount); out.push({ allocation_id: a.id, amount: n }); rest -= n; } return rest === 0 ? out : null; };
  const submit = async () => {
    const allocations = split(); if (!p || !allocations || amount === null) { setError('المبلغ أكبر من المتخصص على الفواتير.'); return; }
    setBusy(true); setError(null); const key = crypto.randomUUID();
    try { await api('POST', '/billing/refund-approvals', { payment_id: p.id, amount, currency: p.currency, reason_code: reason, allocations, idempotency_key: key, requester_user_id: who }, undefined, REFUND_CONFLICTS); setCode(key); }
    catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  if (!setup.requesters.length) return <p className="hint">محتاج حساب إدارة أو مالك تاني نشط عشان يسجّل المرتجع.</p>;
  return <form className="billing-form" onSubmit={(e) => { e.preventDefault(); if (valid) void submit(); }}><fieldset><legend>١. موافقة على مرتجع</legend>
    <PaymentLookup lookup={lookup} />
    <div className="billing-fields">
      <label>المبلغ{p ? ` (${p.currency})` : ''}<input dir="ltr" inputMode="decimal" value={amountText} onChange={(e) => setAmount(e.target.value)} aria-invalid={amountText !== '' && (amount === null || amount > left)} /></label>
      <label>السبب<select value={reason} onChange={(e) => setReason(e.target.value)}>{REFUND_REASONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label>اللي هيسجّل المرتجع<select value={who} onChange={(e) => setWho(e.target.value)}><option value="">اختار</option>{setup.requesters.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
    </div>
    {error && <p role="alert" className="billing-notice">{error}</p>}
    {code && <p role="status" className="billing-notice">اتوافق على المرتجع. ابعت الكود ده للي هيسجّله: <bdi dir="ltr" className="cell-id">{code}</bdi></p>}
    <div className="billing-form-footer"><button type="submit" disabled={busy || !valid || !!code}>وافق على المرتجع</button></div>
  </fieldset></form>;
}
function RefundRecord({ setup, onDone }: { setup: Setup; onDone: () => void }) {
  const [pick, setPick] = useState(''), [code, setCode] = useState(''), [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null), [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true); setNotice(null);
    try { await api('POST', '/billing/refunds', { approval_id: pick, idempotency_key: code.trim() }); setNotice({ ok: true, text: 'اتسجل المرتجع.' }); setPick(''); setCode(''); onDone(); }
    catch (e) { setNotice({ ok: false, text: errorText(e) }); } finally { setBusy(false); }
  };
  return <form className="billing-form" onSubmit={(e) => { e.preventDefault(); if (pick && code.trim()) void submit(); }}><fieldset><legend>٢. تسجيل مرتجع اتوافق عليه</legend>
    {setup.pending.length === 0 ? <p className="hint">مفيش مرتجعات مستنياك.</p> : <>
      <div className="billing-fields"><label>المرتجع<select value={pick} onChange={(e) => setPick(e.target.value)}><option value="">اختار</option>{setup.pending.map((a) => <option key={a.id} value={a.id}>{(a.amount / 100).toFixed(2)} {a.currency} · {label(REFUND_REASONS, a.reason_code)}{a.approved_by ? ' · وافق ' + a.approved_by : ''}</option>)}</select></label>
        <label>كود الموافقة<input dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} /></label></div>
      {notice && <p role={notice.ok ? 'status' : 'alert'} className="billing-notice">{notice.text}</p>}
      <div className="billing-form-footer"><button type="submit" disabled={busy || !pick || !code.trim()}>سجّل المرتجع</button></div></>}
  </fieldset></form>;
}
