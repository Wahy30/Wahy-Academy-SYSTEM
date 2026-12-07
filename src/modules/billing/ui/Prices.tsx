import './billing.css';
import { useRef, useState, type ReactNode } from 'react';
import { CURRENCIES, type Currency } from '../../../contracts/types';
import { errorText, type Me } from '../../../web/api';
import { ListView } from '../../../web/list/ListView';
import { useResource } from '../../../web/useResource';
import { EmptyState, StatusBadge } from '../../../web/components';
import { Money, Result } from './parts';
import { parseMinor } from './money';
import { formatDate } from '../../../web/format';
import { DisabledReason, reasonAttrs } from '../../../web/disabled-reason';
import { canConfirmPrices, canTogglePackages, confirmPrice, createPackage, createPrice, loadPrices, setPackageActive, withdrawPrice, type PackageView, type PriceView, type PricesData } from './prices-client';
// مقياس 7 ديسمبر: ساري أخضر · هيبدأ تيل · قديم محايد.
const STATE_TONES: Record<string, 'success' | 'info' | 'neutral'> = { current: 'success', scheduled: 'info', past: 'neutral' };

const STATE_LABEL = { current: 'ساري', scheduled: 'هيبدأ', past: 'قديم' } as const;
const packageName = (p: PackageView) => `${p.lesson_minutes} دقيقة × ${p.lessons_per_week} في الأسبوع`;

export function Prices({ me }: { me: Me }) {
  const { resource, reload } = useResource('prices:' + me.user.id, (s) => loadPrices(me, s));
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  async function act(fn: () => Promise<unknown>, done: string) {
    setBusy(true); setNotice(null);
    try { await fn(); setNotice({ ok: true, text: done }); reload(); } catch (e) { setNotice({ ok: false, text: errorText(e) }); } finally { setBusy(false); }
  }
  return <section className="billing-screen">
    <div className="screen-heading"><div><h2>الباقات والأسعار</h2><p className="billing-intro">كل سعر بيتسجل كنسخة جديدة بتاريخ بداية، والقديم بيفضل في السجل. الاشتراك بياخد السعر الساري يوم بدايته، والفاتورة في التشغيل الفعلي محتاجة سعر متأكد من المالك.</p></div></div>
    {notice && <p role={notice.ok ? 'status' : 'alert'} className="billing-notice">{notice.text}</p>}
    <Result resource={resource} reload={reload}>{(d) => <>
      <AddPackage me={me} busy={busy} onSave={(body) => act(() => createPackage(me, body), 'الباقة اتضافت. ضيف لها سعر من «سعر جديد».')} />
      <AddPrice me={me} data={d} busy={busy} onSave={(body) => act(() => createPrice(me, body), 'السعر اتسجل. محتاج تأكيد المالك.')} />
      {d.packages.length ? [...new Set(d.packages.map((p) => p.lesson_minutes))].sort((a, b) => a - b).map((minutes) => <PackageGroup key={minutes} me={me} minutes={minutes} packages={d.packages.filter((p) => p.lesson_minutes === minutes).sort((a, b) => a.lessons_per_week - b.lessons_per_week)} rows={d.rows} busy={busy}
        onToggle={(p, active) => act(() => setPackageActive(me, p, active), active ? 'الباقة اتفعلت.' : 'الباقة اتوقف بيعها. الاشتراكات القائمة متأثرتش.')}
        onConfirm={(r) => act(() => confirmPrice(me, r), 'السعر اتأكد.')}
        onWithdraw={(r) => act(() => withdrawPrice(me, r), 'السعر اتسحب.')} />) : <EmptyState message="مفيش باقات." />}
    </>}</Result>
  </section>;
}

function PriceTable({label,children}:{label:string;children:ReactNode}){return <div className="screen-table-scroll"><table className="price-table" aria-label={label}>{children}</table></div>;}

function PackageGroup({ me, minutes, packages, rows, busy, onToggle, onConfirm, onWithdraw }: { me: Me; minutes: number; packages: PackageView[]; rows: PriceView[]; busy: boolean; onToggle: (p: PackageView, active: boolean) => void; onConfirm: (r: PriceView) => void; onWithdraw: (r: PriceView) => void }) {
  return <article className="billing-panel" aria-label={`باقات ${minutes} دقيقة`}>
    <header className="billing-panel-heading"><h3>حصة {minutes} دقيقة</h3></header>
    <ListView label={`أسعار باقات ${minutes} دقيقة`} rows={packages.map(p=>({p,list:rows.filter(r=>r.package_id===p.id)}))} rowKey={x=>x.p.id} tableRowLabel={x=>packageName(x.p)} tableLayout="plain" tableAdapter={PriceTable} showEmptyTable columns={[
      {key:'package',label:'الباقة',render:({p,list})=><><span className="cell-main">{p.lessons_per_week} حصص في الأسبوع</span><span className="cell-sub">{packageName(p)}</span></>},
      {key:'sale',label:'البيع',render:({p,list})=><>{list.length === 0 ? <StatusBadge tone="neutral">مسودة</StatusBadge> : p.active ? <StatusBadge tone="success">بتتباع</StatusBadge> : <StatusBadge tone="danger">موقوفة</StatusBadge>}</>},
      {key:'price',label:'السعر الشهري',render:({p,list})=><>{list.length ? list.map((r) => <div key={r.id}><Money amount={r.amount} currency={r.currency} /></div>) : <span className="hint">مفيش سعر. الباقة دي مسودة — حدّد سعرها عشان تبقى نشطة.</span>}</>},
      {key:'date',label:'يبدأ من',render:({p,list})=><>{list.map((r) => <div key={r.id}>{formatDate(r.effective_from)}</div>)}</>},
      {key:'status',label:'حالة السعر',render:({p,list})=><>{list.map((r) => <div key={r.id} className="screen-actions"><StatusBadge tone={STATE_TONES[r.state]}>{STATE_LABEL[r.state]}</StatusBadge>{r.confirmed ? <StatusBadge tone="success">متأكد</StatusBadge> : <StatusBadge tone="warning">مش متأكد</StatusBadge>}</div>)}</>},
      {key:'actions',label:'إجراءات',render:({p,list})=><><details className="row-menu"><summary aria-label={`إجراءات ${packageName(p)}`}>⋯</summary>
          <div className="row-menu-panel">
            {list.map((r) => <span key={r.id} className="screen-actions">
              {!r.confirmed && canConfirmPrices(me) && <button type="button" disabled={busy} onClick={() => onConfirm(r)}>تأكيد السعر</button>}
              {!r.confirmed && !r.in_use && <button type="button" className="billing-danger" disabled={busy} onClick={() => onWithdraw(r)}>سحب</button>}
            </span>)}
            {canTogglePackages(me) && p.updated_at && <button type="button" className="billing-secondary" disabled={busy} onClick={() => onToggle(p, !p.active)}>{p.active ? 'إيقاف البيع' : 'تفعيل البيع'}</button>}
          </div>
        </details></>}
    ]}/>
  </article>;
}

/** طلب أحمد 5 ديسمبر: باقة جديدة بشكل جديد (مدة الحصة + عدد الحصص). شكل الباقة القائمة مقفول، فالتغيير = باقة جديدة. */
function AddPackage({ me, busy, onSave }: { me: Me; busy: boolean; onSave: (body: { lesson_minutes: number; lessons_per_week: number }) => void }) {
  const [minutes, setMinutes] = useState(30), [lessons, setLessons] = useState(2);
  // قاعدة أحمد 5 ديسمبر: إجراء مش من دور الحساب ما يختفيش في صمت — يظهر سطر واحد بيقول لمين.
  // الصلاحية الحقيقية: settings.manage بنطاق كامل — المالك والإدارة. النص لازم يطابق الصلاحية مش العكس.
  if (!canTogglePackages(me)) return <p className="hint">إنشاء باقة جديدة متاح للمالك والإدارة.</p>;
  return <form noValidate className="billing-form billing-panel" onSubmit={(e) => { e.preventDefault(); onSave({ lesson_minutes: minutes, lessons_per_week: lessons }); }}>
    <fieldset disabled={busy}><legend>باقة جديدة</legend>
      <div className="billing-fields">
        <label>مدة الحصة<select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>{[30, 45, 60].map((m) => <option key={m} value={m}>{m} دقيقة</option>)}</select></label>
        <label>حصص في الأسبوع<select value={lessons} onChange={(e) => setLessons(Number(e.target.value))}>{[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
      </div>
      <p className="hint">الباقة الجديدة بتتعمل مسودة، لحد ما تحدّد لها سعر من «سعر جديد» — وبعدها فعّلها من «⋯» عشان تبقى بتتباع.</p>
      <div className="billing-form-footer"><button type="submit" disabled={busy}>إضافة الباقة</button></div>
    </fieldset>
  </form>;
}

function AddPrice({ me, data, busy, onSave }: { me: Me; data: PricesData; busy: boolean; onSave: (b: { package_id: string; currency: Currency; amount: number; effective_from: string }) => void }) {
  const active = data.packages.filter((p) => p.active);
  const [pkg, setPkg] = useState(''), [currency, setCurrency] = useState<Currency>('USD'), [amount, setAmount] = useState(''), [from, setFrom] = useState(data.today);
  // عيب QA 5 ديسمبر: التلميح البرتقالي كان بيظهر من أول ما الشاشة تفتح. بقى يظهر بعد محاولة حفظ أو بعد ما حد يلمس خانة ويسيبها.
  const [shown, setShown] = useState(false);
  const minor = parseMinor(amount), valid = !!pkg && minor !== null && from >= data.today;
  // B8-08 (حالة 1): الزرار شغال لو المانع بيانات ناقصة، والضغط بيودّي على أول خانة ناقصة. تاريخ فات = قاعدة → معطّل.
  const formRef = useRef<HTMLFormElement | null>(null);
  const fixable = !pkg || minor === null;
  function focusMissing() { const root = formRef.current; if (!root) return; const el = [...root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select')].find((x) => !x.value); (el ?? root.querySelector<HTMLElement>('input, select'))?.focus(); }
  // B8-08: أول شرط ناقص بس.
  const reason = !pkg ? 'اختار الباقة.' : minor === null ? 'اكتب مبلغ صحيح أكبر من صفر.'
    : from < data.today ? (me.user.role === 'owner' ? 'تاريخ بداية السعر لازم يكون النهارده أو بعده. لو السعر لازم ينسحب لتاريخ فات، كلّم المالك.' : 'تاريخ بداية السعر لازم يكون النهارده أو بعده. لو السعر لازم ينسحب لتاريخ فات، كلّم المالك.')
    : null;
  return <form ref={formRef} noValidate className="billing-form billing-panel" onBlur={() => setShown(true)} onSubmit={(e) => { e.preventDefault(); if (!valid) { setShown(true); focusMissing(); return; } onSave({ package_id: pkg, currency, amount: minor!, effective_from: from }); }}>
    <fieldset><legend>سعر جديد</legend><div className="billing-fields">
      <label>الباقة<select value={pkg} required onChange={(e) => setPkg(e.target.value)}><option value="">اختار</option>{active.map((p) => <option key={p.id} value={p.id}>{packageName(p)}</option>)}</select></label>
      <label>العملة<select value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>{CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
      <label>السعر الشهري<input inputMode="decimal" dir="ltr" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" aria-invalid={amount !== '' && minor === null} /></label>
      <label>يبدأ من (القاهرة)<input type="date" min={data.today} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
    </div>
    {shown && reason && <DisabledReason id="price-reason">{reason}</DisabledReason>}
    <div className="billing-form-footer"><button type="submit" disabled={busy || (!!reason && !fixable)} onClick={(e) => { if (!valid) { e.preventDefault(); setShown(true); focusMissing(); } }} {...reasonAttrs(reason, 'price-reason')}>حفظ السعر</button></div></fieldset>
  </form>;
}
