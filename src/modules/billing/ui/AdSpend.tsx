// Phase G: شاشة الصرف الإعلاني — قايمة المستندات، وترحيلها أو تأجيلها (مالك بس).
// المبيعات مستثناة في السياسة (contracts/ad-spend-access)، فالصفحة مش متاحة لهم حتى بالرابط المباشر.
import './billing.css';
import { useState } from 'react';
import { errorText, type Me } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { EmptyState } from '../../../web/components';
import { DisabledReason, reasonAttrs } from '../../../web/disabled-reason';
import { Money, Result, Table } from './parts';
import { canReadAdSpend, canWriteAdSpend, deferAdSpendEntry, listAdSpendEntries, postAdSpendEntry, type AdSpendEntryRow, type AdSpendFilter } from './ad-spend-client';
import { voidReasons } from './payroll-client';

const OWNER_ONLY = 'ترحيل الصرف الإعلاني وتأجيله مسموحين للمالك فقط.';
const READ_ONLY = 'القراءة فقط: الترحيل والتأجيل للمالك. كلّم المالك لو فيه مستند محتاج ترحيل.';
const kindLabel: Record<AdSpendEntryRow['kind'], string> = { base: 'أساسي', adjustment: 'تسوية' };
const sourceLabel: Record<AdSpendEntryRow['source'], string> = { api: 'من المنصة', manual: 'يدوي' };
const iso = (d: string) => <bdi dir="ltr">{d}</bdi>;

export function AdSpend({ me }: { me: Me }) {
  if (!canReadAdSpend(me)) return <p role="alert">الصفحة مش متاحة لحسابك. لو محتاجها كلّم المالك.</p>;
  const write = canWriteAdSpend(me);
  const [filter, setFilter] = useState<AdSpendFilter>({ posted: 'unposted' });
  const [reason, setReason] = useState('correction');
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const list = useResource('ad-spend:' + me.user.id + ':' + JSON.stringify(filter), (s) => listAdSpendEntries(me, filter, s));
  async function act(fn: () => Promise<unknown>, done: string) {
    setBusy(true); setNotice(null);
    try { await fn(); setNotice({ ok: true, text: done }); list.reload(); }
    catch (e) { setNotice({ ok: false, text: errorText(e) }); }
    finally { setBusy(false); }
  }
  const signal = () => new AbortController().signal;
  return <section className="billing-screen">
    <div className="screen-heading"><div><h2>الصرف الإعلاني</h2><p className="billing-intro">مستندات الصرف على حسابات المنصات: اليوم والحملة والمبلغ بعملته. الترحيل بيسجّل قيد المصروف في الدفتر.</p></div></div>
    {!write && <p className="hint" role="note">{READ_ONLY}</p>}
    {notice && <p role={notice.ok ? 'status' : 'alert'} className="billing-notice">{notice.text}</p>}
    <div className="billing-fields">
      <label>الحالة<select value={filter.posted ?? ''} onChange={(e) => setFilter((f) => ({ ...f, posted: e.target.value as AdSpendFilter['posted'] }))}><option value="unposted">مش مترحّل</option><option value="posted">مترحّل</option><option value="">الكل</option></select></label>
      <label>من يوم<input type="date" dir="ltr" value={filter.from ?? ''} onChange={(e) => setFilter((f) => ({ ...f, from: e.target.value || undefined }))} /></label>
      <label>إلى يوم<input type="date" dir="ltr" value={filter.to ?? ''} onChange={(e) => setFilter((f) => ({ ...f, to: e.target.value || undefined }))} /></label>
    </div>
    {write && <div className="billing-fields"><label>سبب التأجيل<select value={reason} onChange={(e) => setReason(e.target.value)}>{voidReasons.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></label></div>}
    <Result resource={list.resource} reload={list.reload}>{(p) => p.rows.length === 0 ? <EmptyState message="مفيش مستندات صرف مطابقة." /> : <Table label="مستندات الصرف الإعلاني">
      <thead><tr><th scope="col">اليوم</th><th scope="col">الحملة</th><th scope="col">المبلغ</th><th scope="col">النوع</th><th scope="col">المصدر</th><th scope="col">الترحيل</th><th scope="col">إجراءات</th></tr></thead>
      <tbody>{p.rows.map((r) => <tr key={r.id}>
        <td>{iso(r.day)}</td><td>{r.campaign_key}</td>
        <td><Money amount={r.amount} currency={r.currency} /></td>
        <td>{kindLabel[r.kind]}</td><td>{sourceLabel[r.source]}</td>
        <td>{r.posting_date ? <>{iso(r.posting_date)}{r.posting_reason ? ' (مؤجل)' : ''}</> : 'لسه'}</td>
        <td>{r.journal_id ? <span className="hint">اترحّل على الدفتر</span> : write ? <div className="screen-actions">
          <button type="button" className="primary-action" disabled={busy} onClick={() => void act(() => postAdSpendEntry(me, r.id, signal()), 'اترحّل المستند.')}>ترحيل</button>
          <button type="button" className="billing-secondary" disabled={busy} onClick={() => void act(() => deferAdSpendEntry(me, r.id, reason, signal()), 'اترحّل المستند مؤجل.')}>ترحيل مؤجل</button>
        </div> : <><span className="hint">مش مترحّل</span><DisabledReason id={'ad-spend-' + r.id}>{OWNER_ONLY}</DisabledReason><span {...reasonAttrs(OWNER_ONLY, 'ad-spend-' + r.id)} /></>}</td>
      </tr>)}</tbody></Table>}</Result>
  </section>;
}
