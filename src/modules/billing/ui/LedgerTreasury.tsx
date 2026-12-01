// Opening balances, internal transfers and gateway fees (master plan M8, M9, M10). Owner only on screen. USD and EGP are never summed.
import './billing.css';
import { useState } from 'react';
import { api, errorText, type Me } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { Result, Table } from './parts';
import { canChangePeriodLock } from './ledger-reports-client';
import { moneyText, parseMinor } from './money';

interface Cash { account_id: string; code: string; label: string }
interface Opening { account_id: string; currency: string; amount: number }
const CURS = ['EGP', 'USD'] as const;
export function LedgerTreasury({ me }: { me: Me }) {
  if (!canChangePeriodLock(me)) return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [oAcc, setOAcc] = useState(''), [oCur, setOCur] = useState<string>('EGP'), [oAmt, setOAmt] = useState('');
  const [tFrom, setTFrom] = useState(''), [tTo, setTTo] = useState(''), [tCur, setTCur] = useState<string>('EGP'), [tAmt, setTAmt] = useState(''), [tDay, setTDay] = useState('');
  const [fPay, setFPay] = useState(''), [fAmt, setFAmt] = useState('');
  const accounts = useResource('cash-accounts:' + me.user.id, (s) => api<{ accounts: Cash[] }>('GET', '/billing/ledger/cash-accounts', undefined, s));
  const openings = useResource('opening-balances:' + me.user.id, (s) => api<{ opening_date: string; balances: Opening[] }>('GET', '/billing/ledger/opening-balances', undefined, s));
  async function run(op: () => Promise<unknown>, ok: string) {
    setBusy(true); setNotice(null);
    try { await op(); setNotice({ ok: true, text: ok }); } catch (e) { setNotice({ ok: false, text: errorText(e) }); } finally { setBusy(false); openings.reload(); }
  }
  const o = parseMinor(oAmt), t = parseMinor(tAmt), f = parseMinor(fAmt);
  const name = (id: string) => accounts.resource.status === 'ready' ? accounts.resource.data.accounts.find((a) => a.account_id === id)?.label ?? id : id;
  const opts = (a: Cash[]) => <>{<option value="">اختار</option>}{a.map((x) => <option key={x.account_id} value={x.account_id}>{x.label}</option>)}</>;
  return <section className="billing-screen">
    <div className="screen-heading"><div><h2>الأرصدة والتحويلات</h2><p className="billing-intro">رصيد أول المدة، التحويل بين حسابين، ورسوم البوابة على الدفعة. كل عملة لوحدها (جنيه ودولار مش بيتجمعوا).</p></div></div>
    {notice && <p role={notice.ok ? 'status' : 'alert'} className="billing-notice">{notice.text}</p>}
    <Result resource={accounts.resource} reload={accounts.reload}>{(a) => <>
      <section className="billing-panel" aria-label="الأرصدة الافتتاحية">
        <h3>الأرصدة الافتتاحية (بتاريخ ١ ديسمبر ٢٠٢٦)</h3>
        <Result resource={openings.resource} reload={openings.reload}>{(r) => r.balances.length === 0 ? <p className="hint">مفيش رصيد افتتاحي متسجل.</p> : <Table label="الأرصدة الافتتاحية">
          <thead><tr><th scope="col">الحساب</th><th scope="col">الرصيد</th></tr></thead>
          <tbody>{r.balances.map((b) => <tr key={b.account_id + b.currency}><td>{name(b.account_id)}</td><td dir="ltr">{moneyText(b.amount, b.currency)}</td></tr>)}</tbody>
        </Table>}</Result>
        <div className="billing-fields">
          <label>الحساب<select value={oAcc} onChange={(e) => setOAcc(e.target.value)}>{opts(a.accounts)}</select></label>
          <label>العملة<select value={oCur} onChange={(e) => setOCur(e.target.value)}>{CURS.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>الرصيد<input dir="ltr" inputMode="decimal" value={oAmt} onChange={(e) => setOAmt(e.target.value)} /></label>
        </div>
        <button type="button" disabled={busy || !oAcc || o === null} onClick={() => void run(async () => { await api('POST', '/billing/ledger/opening-balances', { account_id: oAcc, currency: oCur, amount: o }); setOAmt(''); }, 'اتسجّل الرصيد الافتتاحي.')}>حفظ الرصيد</button>
      </section>
      <section className="billing-panel" aria-label="تحويل بين حسابين">
        <h3>تحويل بين حسابين</h3>
        <div className="billing-fields">
          <label>من<select value={tFrom} onChange={(e) => setTFrom(e.target.value)}>{opts(a.accounts)}</select></label>
          <label>إلى<select value={tTo} onChange={(e) => setTTo(e.target.value)}>{opts(a.accounts)}</select></label>
          <label>العملة<select value={tCur} onChange={(e) => setTCur(e.target.value)}>{CURS.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>المبلغ<input dir="ltr" inputMode="decimal" value={tAmt} onChange={(e) => setTAmt(e.target.value)} /></label>
          <label>التاريخ<input dir="ltr" type="date" value={tDay} onChange={(e) => setTDay(e.target.value)} /></label>
        </div>
        {tFrom !== '' && tFrom === tTo && <p role="alert" className="billing-notice">اختار حسابين مختلفين.</p>}
        <button type="button" disabled={busy || !tFrom || !tTo || tFrom === tTo || t === null || t <= 0 || !tDay} onClick={() => void run(async () => { await api('POST', '/billing/ledger/transfers', { transfer_id: ulidLike(), from_account_id: tFrom, to_account_id: tTo, currency: tCur, amount: t, posting_date: tDay }); setTAmt(''); }, 'اتسجّل التحويل.')}>تحويل</button>
      </section>
      <section className="billing-panel" aria-label="رسوم البوابة">
        <h3>رسوم البوابة أو البنك على دفعة</h3>
        <div className="billing-fields">
          <label>رقم الدفعة<input dir="ltr" value={fPay} onChange={(e) => setFPay(e.target.value.trim())} /></label>
          <label>الرسوم<input dir="ltr" inputMode="decimal" value={fAmt} onChange={(e) => setFAmt(e.target.value)} /></label>
        </div>
        <button type="button" disabled={busy || !fPay || f === null || f <= 0} onClick={() => void run(async () => { await api('POST', '/billing/ledger/gateway-fees', { payment_id: fPay, amount: f }); setFAmt(''); }, 'اتسجّلت الرسوم على الدفعة.')}>تسجيل الرسوم</button>
      </section>
    </>}</Result>
  </section>;
}
// Crockford base32 ULID (26 chars) from the clock and random bytes; the server validates and uses it as the idempotency id.
function ulidLike(): string {
  const A = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; let t = Date.now(), ts = '';
  for (let i = 0; i < 10; i++) { ts = A[t % 32] + ts; t = Math.floor(t / 32); }
  const r = crypto.getRandomValues(new Uint8Array(16)); let out = ts; for (let i = 0; i < 16; i++) out += A[r[i]! % 32];
  return out;
}
