import { Panel } from '../../../web/ui/Panel';
import './billing.css';
import { useRef, useState, type ReactNode } from 'react';
import { CURRENCIES, type Currency } from '../../../contracts/types';
import { errorText, type Me } from '../../../web/api';
import { ListView } from '../../../web/list/ListView';
import { RowMenu } from '../../../web/list/RowMenu';
import { useResource } from '../../../web/useResource';
import { PageHeader, EmptyState, LabelSelect, StatusBadge, DataTable } from '../../../web/ui/components';
import { Result } from './parts';
import { Money } from '../../../shared/ui/MoneyView';
import { parseMinor } from './money';
import { formatDate } from '../../../web/format';
import { DisabledReason, reasonAttrs } from '../../../web/ui/disabled-reason';
import { usePanelHistory } from '../../../web/use-panel-history';
import { canConfirmPrices, canTogglePackages, confirmPrice, createPackage, createPrice, loadPrices, setPackageActive, withdrawPrice, type PackageView, type PriceView, type PricesData } from './prices-client';
import { DateField } from '../../../web/ui/components';
import { FormNotices, TextField } from '../../../web/form';
import { ActionButton } from '../../../web/ui/actions';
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
    <PageHeader><p className="billing-intro">كل سعر بيتسجل كنسخة جديدة بتاريخ بداية، والقديم بيفضل في السجل. الاشتراك بياخد السعر الساري يوم بدايته، والفاتورة في التشغيل الفعلي محتاجة سعر متأكد من المالك.</p></PageHeader>
    {notice && <FormNotices items={[{ key: 'notice', tone: 'neutral', role: notice.ok ? 'status' : 'alert', content: notice.text }]} />}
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

function PriceTable({label,children}:{label:string;children:ReactNode}){return <DataTable label={label} tableClassName="price-table">{children}</DataTable>;}

function PackageGroup({ me, minutes, packages, rows, busy, onToggle, onConfirm, onWithdraw }: { me: Me; minutes: number; packages: PackageView[]; rows: PriceView[]; busy: boolean; onToggle: (p: PackageView, active: boolean) => void; onConfirm: (r: PriceView) => void; onWithdraw: (r: PriceView) => void }) {
  // نفس عيب 8 ديسمبر: قايمة «⋯» بتدخل الهيستوري، والرجوع بيقفلها والموظف بيفضل في الشاشة.
  const menu = usePanelHistory<string>();
  return <Panel as="article" variant="billing" aria-label={`باقات ${minutes} دقيقة`}>
    <header className="billing-panel-heading"><h3>حصة {minutes} دقيقة</h3></header>
    <ListView label={`أسعار باقات ${minutes} دقيقة`} rows={packages.map(p=>({p,list:rows.filter(r=>r.package_id===p.id)}))} rowKey={x=>x.p.id} tableRowLabel={x=>packageName(x.p)} tableAdapter={PriceTable} empty={<EmptyState message="مفيش أسعار مسجّلة للباقات دي."/>} columns={[
      {key:'package',label:'الباقة',render:({p,list})=><><span className="cell-main">{p.lessons_per_week} حصص في الأسبوع</span><span className="cell-sub">{packageName(p)}</span></>},
      {key:'sale',label:'البيع',render:({p,list})=><>{list.length === 0 ? <StatusBadge tone="neutral">مسودة</StatusBadge> : p.active ? <StatusBadge tone="success">بتتباع</StatusBadge> : <StatusBadge tone="danger">موقوفة</StatusBadge>}</>},
      {key:'price',label:'السعر الشهري',render:({p,list})=><>{list.length ? list.map((r) => <div key={r.id}><Money amount={r.amount} currency={r.currency} /></div>) : <EmptyState as="span" className="hint" message={`مفيش سعر. الباقة دي مسودة — حدّد سعرها عشان تبقى نشطة.`} />}</>},
      {key:'date',label:'يبدأ من',render:({p,list})=><>{list.map((r) => <div key={r.id}>{formatDate(r.effective_from)}</div>)}</>},
      {key:'status',label:'حالة السعر',render:({p,list})=><>{list.map((r) => <div key={r.id} className="screen-actions"><StatusBadge tone={STATE_TONES[r.state]}>{STATE_LABEL[r.state]}</StatusBadge>{r.confirmed ? <StatusBadge tone="success">متأكد</StatusBadge> : <StatusBadge tone="warning">مش متأكد</StatusBadge>}</div>)}</>},
      {key:'actions',label:'إجراءات',render:({p,list})=><><RowMenu open={menu.open === p.id} onOpenChange={(next) => (next ? menu.openPanel(p.id) : menu.closePanel())} label={`إجراءات ${packageName(p)}`} rowKey={p.id}>
            {list.map((r) => <span key={r.id} className="screen-actions">
              {!r.confirmed && canConfirmPrices(me) && <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} onClick={() => onConfirm(r)} label={<>تأكيد السعر</>} />}
              {!r.confirmed && !r.in_use && <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} className="billing-danger" onClick={() => onWithdraw(r)} label={<>سحب</>} />}
            </span>)}
            {canTogglePackages(me) && p.updated_at && <ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" action={{ visible: true, allowed: !(busy) }} label={<>{p.active ? 'إيقاف البيع' : 'تفعيل البيع'}</>} onClick={() => onToggle(p, !p.active)} />}
        </RowMenu></>}
    ]}/>
  </Panel>;
}

/** طلب أحمد 5 ديسمبر: باقة جديدة بشكل جديد (مدة الحصة + عدد الحصص). شكل الباقة القائمة مقفول، فالتغيير = باقة جديدة. */
function AddPackage({ me, busy, onSave }: { me: Me; busy: boolean; onSave: (body: { lesson_minutes: number; lessons_per_week: number }) => void }) {
  const [minutes, setMinutes] = useState(30), [lessons, setLessons] = useState(2);
  // قاعدة أحمد 5 ديسمبر: إجراء مش من دور الحساب ما يختفيش في صمت — يظهر سطر واحد بيقول لمين.
  // الصلاحية الحقيقية: settings.manage بنطاق كامل — المالك والإدارة. النص لازم يطابق الصلاحية مش العكس.
  if (!canTogglePackages(me)) return <p className="hint">إنشاء باقة جديدة متاح للمالك والإدارة.</p>;
  return <Panel as="form" variant="billing" noValidate className="billing-form" onSubmit={(e) => { e.preventDefault(); onSave({ lesson_minutes: minutes, lessons_per_week: lessons }); }}>
    <fieldset disabled={busy}><legend>باقة جديدة</legend>
      <div className="billing-fields">
        <LabelSelect label="مدة الحصة" value={String(minutes)} allowEmpty={false} options={[30, 45, 60].map((m) => ({ key: String(m), label: m + ' دقيقة' }))} onChange={(v) => setMinutes(Number(v))} />
        <LabelSelect label="حصص في الأسبوع" value={String(lessons)} allowEmpty={false} options={[1, 2, 3, 4, 5, 6, 7].map((n) => ({ key: String(n), label: String(n) }))} onChange={(v) => setLessons(Number(v))} />
      </div>
      <p className="hint">الباقة الجديدة بتتعمل مسودة، لحد ما تحدّد لها سعر من «سعر جديد» — وبعدها فعّلها من «⋯» عشان تبقى بتتباع.</p>
      <div className="billing-form-footer"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} type="submit" label={<>إضافة الباقة</>} /></div>
    </fieldset>
  </Panel>;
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
  return <Panel as="form" variant="billing" ref={formRef} noValidate className="billing-form" onBlur={() => setShown(true)} onSubmit={(e) => { e.preventDefault(); if (!valid) { setShown(true); focusMissing(); return; } onSave({ package_id: pkg, currency, amount: minor!, effective_from: from }); }}>
    <fieldset><legend>سعر جديد</legend><div className="billing-fields">
      <LabelSelect label="الباقة" value={pkg} required options={active.map((p) => ({ key: p.id, label: packageName(p) }))} onChange={setPkg} />
      <LabelSelect label="العملة" value={currency} allowEmpty={false} options={CURRENCIES.map((c) => ({ key: c, label: c }))} onChange={(v) => setCurrency(v as Currency)} />
      <TextField label="السعر الشهري" inputMode="decimal" dir="ltr" value={amount} onChange={setAmount} placeholder="0.00" invalid={amount !== '' && minor === null} />
      <DateField label="يبدأ من (القاهرة)" min={data.today} value={from} onChange={setFrom} />
    </div>
    {shown && reason && <DisabledReason id="price-reason">{reason}</DisabledReason>}
    <div className="billing-form-footer"><ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy || (!!reason && !fixable)) }} type="submit" onClick={(e) => { if (!valid) { e.preventDefault(); setShown(true); focusMissing(); } }} {...reasonAttrs(reason, 'price-reason')} label={<>حفظ السعر</>} /></div></fieldset>
  </Panel>;
}
