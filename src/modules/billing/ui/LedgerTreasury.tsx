// Opening balances, internal transfers and gateway fees (master plan M8, M9, M10). Owner only on screen. USD and EGP are never summed.
import { ActionButton } from '../../../web/ui/actions/ActionButton';
import './billing.css';
import { useEffect, useRef, useState } from 'react';
import { HttpError, api, errorText, type Me } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { Result, Table } from './parts';

import { FormNotices, TextField } from '../../../web/form';
import { EmptyState, PageHeader, LabelSelect, MonthField, UnavailablePage, DateField } from '../../../web/ui/components';
import { ListView } from '../../../web/list/ListView';
import { canChangePeriodLock, canReadLedgerScreen } from './ledger-reports-client';
import { moneyText, parseMinor } from './money';
import { isUlid } from '../../../shared/ulid';
import { reasonText } from '../../../web/error-text';
import { StatusBadge } from '../../../web/ui/components';
import { ScreenContainer } from '../../../web/ui/ViewContainer';
import { TextArea } from '../../../web/form';
import { LinkButton } from '../../../web/ui/actions';



// رقم الدفعة المقبول في الخانتين: الرقم الظاهر PAY/RPAY-YYYY-NNNNN أو المعرّف الداخلي (نفس قاعدة السيرفر).
const PAY_REF = /^(PAY|RPAY)\/\d{4}\/\d{5}$/;
const paymentNumberOk = (v: string) => isUlid(v) || PAY_REF.test(v);
/** سطر واحد لكل فورم: بيقول ناقص إيه، وبيختفي لو فيه خطأ حقيقي في الفورم (زي نفس الحساب). */
function MissingLine({ items, busy, blocked }: { items: (string | false | null | undefined)[]; busy: boolean; blocked?: boolean }) {
  const missing = items.filter((x): x is string => typeof x === 'string');
  if (busy) return <p className="hint" role="status">بيتسجل…</p>;
  if (blocked || missing.length === 0) return null;
  return <p className="hint" role="status">{'الزرار هيتفتح لما تكمّل: ' + missing.join('، ') + '.'}</p>;
}

interface Cash { account_id: string; code: string; number?: string | null; label: string }
interface Recon { account_id: string; number?: string | null; label: string; currency: string; ledger_balance: number; check: null | { statement_balance: number; difference: number; reconciled: boolean; checked_at: string; stale: boolean } }
interface Opening { account_id: string; currency: string; amount: number }
const CURS = ['EGP', 'USD'] as const;
export function LedgerTreasury({ me }: { me: Me }) {
  if (!canReadLedgerScreen(me)) return <UnavailablePage title="الأرصدة والتحويلات" need="محتاجة صلاحية قراءة دفتر الحسابات." />;
  const owner = canChangePeriodLock(me);
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  // اسم الحقل اللي الـAPI رجّع عليه خطأ (error.field) — الخانة بتاخد aria-invalid (QA 5 ديسمبر)
  const [badField, setBadField] = useState<string | null>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  // الرسالة كانت بتظهر أعلى الصفحة برا الشاشة لما الموظف واقف عند الفورم — بنقرّبها منه (QA 5 ديسمبر)
  useEffect(() => { if (notice && !notice.ok) noticeRef.current?.scrollIntoView?.({ block: 'center' }); }, [notice]);
  const [oAcc, setOAcc] = useState(''), [oCur, setOCur] = useState<string>('EGP'), [oAmt, setOAmt] = useState('');
  const [tFrom, setTFrom] = useState(''), [tTo, setTTo] = useState(''), [tCur, setTCur] = useState<string>('EGP'), [tAmt, setTAmt] = useState(''), [tDay, setTDay] = useState('');
  const [fPay, setFPay] = useState(''), [fAmt, setFAmt] = useState('');
  const [period, setPeriod] = useState(() => new Date().toISOString().slice(0, 7)), [rAcc, setRAcc] = useState(''), [rCur, setRCur] = useState<string>('EGP'), [rAmt, setRAmt] = useState('');
  const [cU, setCU] = useState(''), [cE, setCE] = useState(''), [cUa, setCUa] = useState(''), [cEa, setCEa] = useState(''), [cDay, setCDay] = useState('');
  const [wAcc, setWAcc] = useState(''), [wCur, setWCur] = useState<string>('EGP'), [wAmt, setWAmt] = useState(''), [wDay, setWDay] = useState(''), [wKind, setWKind] = useState<'owner-drawings' | 'owner-contributions'>('owner-drawings');
  const [csv, setCsv] = useState(''), [csvPre, setCsvPre] = useState<{ rows: { line: number; reference: string; kind: string; problems: string[] }[]; valid: number; invalid: number } | null>(null);
  const [mPay, setMPay] = useState(''), [mWhy, setMWhy] = useState('');
  // تحقق فوري على رقم الدفعة قبل الإرسال (QA 5 ديسمبر): الخانة بتتعلّم والزرار يقفل والرسالة تحت الخانة.
  const mPayBad = mPay !== '' && !paymentNumberOk(mPay), fPayBad = fPay !== '' && !paymentNumberOk(fPay);
  // t22 audit: one id per form instance; a retry after a failed submit must replay the SAME id, success rotates it.
  const tId = useRef(ulidLike()), cId = useRef(ulidLike()), wId = useRef(ulidLike());
  const accounts = useResource('cash-accounts:' + me.user.id, (s) => api<{ accounts: Cash[] }>('GET', '/billing/ledger/cash-accounts', undefined, s));
  const openings = useResource('opening-balances:' + me.user.id, (s) => api<{ opening_date: string; balances: Opening[] }>('GET', '/billing/ledger/opening-balances', undefined, s));
  const recon = useResource('reconciliations:' + me.user.id + ':' + period, (s) => api<{ period: string; accounts: Recon[] }>('GET', '/billing/ledger/reconciliations?period=' + period, undefined, s));
  async function run(op: () => Promise<unknown>, ok: string) {
    setBusy(true); setNotice(null);
    // FIN-42: العملية ممكن ترجّع نص أدق من الرسالة الافتراضية.
    setBadField(null);
    try { const done = await op(); setNotice({ ok: true, text: typeof done === 'string' ? done : ok }); } catch (e) { setNotice({ ok: false, text: errorText(e) }); if (e instanceof HttpError) setBadField(e.field ?? null); } finally { setBusy(false); openings.reload(); recon.reload(); }
  }
  const zeroOk = (v: string) => /^\s*[٠0]([.٫][٠0]{1,2})?\s*$/.test(v) ? 0 : parseMinor(v);
  const r = zeroOk(rAmt), validPeriod = /^\d{4}-(0[1-9]|1[0-2])$/.test(period), o = zeroOk(oAmt), t = parseMinor(tAmt), f = parseMinor(fAmt), cu = parseMinor(cUa), ce = parseMinor(cEa), w = parseMinor(wAmt);
  // جدول المطابقة: الرقم قبل الاسم زي باقي القوائم.
  const name = (id: string) => accounts.resource.status === 'ready' ? (() => { const a = accounts.resource.data.accounts.find((x) => x.account_id === id); return a ? (a.number ? a.number + ' ' + a.label : a.label) : id; })() : id;
  // تحويل العملة مايخرجش من حساب «تحت التحصيل لدى البوابات» (عيب 1030)
  const convertible = (a: Cash[]) => a.filter((x) => x.code !== 'gateway');
  // اللي ناقص في نموذج التحويل — بيتعرض تحت الزرار بدل ما يقف ساكت
  const tMissing = [!tFrom && 'الحساب اللي هيتحوّل منه', !tTo && 'الحساب اللي هيستلم', !(typeof t === 'number' && t > 0) && 'المبلغ', !tDay && 'التاريخ'].filter((x): x is string => !!x);
  // نفس الخيارات اللي كانت بتتكتب بالإيد، بس كبيانات تروح لـ`LabelSelect` المشترك.
  const accOpts = (a: Cash[]) => a.map((x) => ({ key: x.account_id, label: x.number ? x.number + ' ' + x.label : x.label }));
  return <ScreenContainer className="billing-screen" width="reading">
    {!owner && <FormNotices items={[{ key: 'owner-only', tone: 'neutral', role: 'status', content: 'الكتابة في الشاشة دي للمالك بس — اللي ظاهر لحسابك للقراءة.' }]} />}
    <PageHeader><p className="billing-intro">رصيد أول المدة، التحويل بين حسابين، ورسوم البوابة على الدفعة. كل عملة لوحدها (جنيه ودولار مش بيتجمعوا).</p></PageHeader>
    {notice && <FormNotices focusRef={noticeRef} tabIndex={-1} items={[{ key: 'notice', tone: 'neutral', role: notice.ok ? 'status' : 'alert', content: notice.text }]} />}
    <Result resource={accounts.resource} reload={accounts.reload}>{(a) => <>
      <section className="billing-panel" aria-label="الأرصدة الافتتاحية">
        <h3>الأرصدة الافتتاحية (بتاريخ 1 ديسمبر 2026)</h3>
        <Result resource={openings.resource} reload={openings.reload}>{(r) => r.balances.length === 0 ? <EmptyState message={`مفيش رصيد افتتاحي متسجل.`} /> : <ListView label="الأرصدة الافتتاحية" rows={r.balances} rowKey={b=>b.account_id + b.currency} tableLayout="plain" tableAdapter={Table} columns={[
          {key:'account',label:'الحساب',headerScope:'col',render:b=><>{name(b.account_id)}</>},
          {key:'balance',label:'الرصيد',headerScope:'col',dir:'ltr',render:b=><>{moneyText(b.amount, b.currency)}</>}
        ]}/>}</Result>
        <div className="billing-fields">
          <LabelSelect label="الحساب" value={oAcc} options={accOpts(a.accounts)} onChange={setOAcc} />
          <LabelSelect label="العملة" value={oCur} allowEmpty={false} options={CURS.map((c) => ({ key: c, label: c }))} onChange={setOCur} />
          <TextField label="الرصيد" dir="ltr" inputMode="decimal" value={oAmt} onChange={setOAmt} />
        </div>
        <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(!owner || busy || !oAcc || o === null) }} onClick={() => void run(async () => { await api('POST', '/billing/ledger/opening-balances', { account_id: oAcc, currency: oCur, amount: o }); setOAmt(''); }, 'اتسجّل الرصيد الافتتاحي.')} label={<>حفظ الرصيد</>} />
      </section>
      <section className="billing-panel" aria-label="تحويل بين حسابين">
        <h3>تحويل بين حسابين</h3>
        <div className="billing-fields">
          <LabelSelect label="من" value={tFrom} options={accOpts(a.accounts)} onChange={setTFrom} />
          <LabelSelect label="إلى" value={tTo} options={accOpts(a.accounts)} onChange={setTTo} />
          <LabelSelect label="العملة" value={tCur} allowEmpty={false} options={CURS.map((c) => ({ key: c, label: c }))} onChange={setTCur} />
          <TextField label="المبلغ" dir="ltr" inputMode="decimal" value={tAmt} onChange={setTAmt} />
          <DateField label="التاريخ" value={tDay} onChange={setTDay} />
        </div>
        {tFrom !== '' && tFrom === tTo && <FormNotices items={[{ key: 'same-account', tone: 'neutral', role: 'alert', content: 'اختار حسابين مختلفين.' }]} />}
        {/* الزرار المقفول لازم يقول ناقص إيه (قاعدة أحمد: الإجراء غير الجاهز يظهر بسبب ظاهر) */}
        <MissingLine items={tMissing} busy={busy} blocked={tFrom !== '' && tFrom === tTo} />
        <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(!owner || busy || !tFrom || !tTo || tFrom === tTo || t === null || t <= 0 || !tDay) }} onClick={() => void run(async () => { await api('POST', '/billing/ledger/transfers', { transfer_id: tId.current, from_account_id: tFrom, to_account_id: tTo, currency: tCur, amount: t, posting_date: tDay }); tId.current = ulidLike(); setTAmt(''); }, 'اتسجّل التحويل.')} label={<>تحويل</>} />
      </section>
      <section className="billing-panel" aria-label="تحويل عملة">
        <h3>تحويل عملة (دولار إلى جنيه)</h3>
        <p className="hint">بيتسجّل بالمبلغين الفعليين. الفرق عن سعر الصرف المرجعي بيروح على حساب فروق العملة، والدولار والجنيه مش بيتجمعوا.</p>
        <div className="billing-fields">
          <LabelSelect label="حساب الدولار" value={cU} options={accOpts(convertible(a.accounts))} onChange={setCU} />
          <TextField label="المبلغ بالدولار" dir="ltr" inputMode="decimal" value={cUa} onChange={setCUa} />
          <LabelSelect label="حساب الجنيه" value={cE} options={accOpts(convertible(a.accounts))} onChange={setCE} />
          <TextField label="المبلغ بالجنيه" dir="ltr" inputMode="decimal" value={cEa} onChange={setCEa} />
          <DateField label="التاريخ" value={cDay} onChange={setCDay} />
        </div>
        <MissingLine busy={busy} items={[!cU && 'حساب الدولار', !cE && 'حساب الجنيه', !(typeof cu === 'number' && cu > 0) && 'المبلغ بالدولار', !(typeof ce === 'number' && ce > 0) && 'المبلغ بالجنيه', !cDay && 'التاريخ']} />
        <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(!owner || busy || !cU || !cE || cu === null || cu <= 0 || ce === null || ce <= 0 || !cDay) }} onClick={() => void run(async () => { await api('POST', '/billing/ledger/fx-conversions', { conversion_id: cId.current, usd_account_id: cU, egp_account_id: cE, usd_amount: cu, egp_amount: ce, posting_date: cDay }); cId.current = ulidLike(); setCUa(''); setCEa(''); }, 'اتسجّل تحويل العملة.')} label={<>تسجيل التحويل</>} />
      </section>
      <section className="billing-panel" aria-label="الحساب الجاري للمالك">
        <h3>الحساب الجاري للمالك (سحب أو إيداع)</h3>
        <div className="billing-fields">
          <LabelSelect label="النوع" value={wKind} allowEmpty={false} options={[{ key: 'owner-drawings', label: 'سحب شخصي' }, { key: 'owner-contributions', label: 'إيداع من المالك' }]} onChange={(v) => setWKind(v as typeof wKind)} />
          <LabelSelect label="الحساب" value={wAcc} options={accOpts(a.accounts)} onChange={setWAcc} />
          <LabelSelect label="العملة" value={wCur} allowEmpty={false} options={CURS.map((c) => ({ key: c, label: c }))} onChange={setWCur} />
          <TextField label="المبلغ" dir="ltr" inputMode="decimal" value={wAmt} onChange={setWAmt} />
          <DateField label="التاريخ" value={wDay} onChange={setWDay} />
        </div>
        <MissingLine busy={busy} items={[!wAcc && 'الحساب', !(typeof w === 'number' && w > 0) && 'المبلغ', !wDay && 'التاريخ']} />
        <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(!owner || busy || !wAcc || w === null || w <= 0 || !wDay) }} onClick={() => void run(async () => { await api('POST', '/billing/ledger/' + wKind, { transaction_id: wId.current, account_id: wAcc, currency: wCur, amount: w, posting_date: wDay }); wId.current = ulidLike(); setWAmt(''); }, 'اتسجّلت الحركة على الحساب الجاري.')} label={<>تسجيل</>} />
      </section>
      <section className="billing-panel" aria-label="ترحيل قيد ناقص">
        <h3>ترحيل قيد ناقص لدفعة</h3>
        <p className="hint">لدفعة اتسجلت والمصدر مقفول فملهاش قيد في دفتر الحسابات (بتظهر «ناقصة» في المطابقة وتمنع قفل الشهر). المصدر «الدفعات» لازم يكون مفتوح. العملية بتتسجل بالسبب. اكتب رقم الدفعة زي ما هو معروض في شاشة المدفوعات، مثال PAY/2026/00001.</p>
        <div className="billing-fields">
          <TextField label="رقم الدفعة" invalid={mPayBad || badField === 'source_id'} dir="ltr" placeholder="PAY/2026/00001" value={mPay} onChange={(v) => setMPay(v.trim())} />
          <TextField label="السبب" value={mWhy} onChange={setMWhy} />
        </div>
        <MissingLine busy={busy} items={[!mPay && 'رقم الدفعة', mWhy.trim().length < 3 && 'السبب (3 حروف على الأقل)']} />
        {mPayBad && <p className="hint" role="alert">{reasonText('field_invalid_format', 'payment_id')}</p>}
        <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(!owner || busy || !mPay || mPayBad || mWhy.trim().length < 3) }} onClick={() => void run(async () => { await api('POST', '/billing/ledger/post-missing-journal', { source_type: 'payment', source_id: mPay, reason: mWhy.trim() }); setMPay(''); setMWhy(''); }, 'اترحّل القيد الناقص للدفعة.')} label={<>ترحيل القيد</>} />
      </section>
      <section className="billing-panel" aria-label="رسوم البوابة">
        <h3>رسوم البوابة أو البنك على دفعة</h3>
        <div className="billing-fields">
          <TextField label="رقم الدفعة" invalid={fPayBad || badField === 'payment_id'} dir="ltr" placeholder="PAY/2026/00001" value={fPay} onChange={(v) => setFPay(v.trim())} />
          <TextField label="الرسوم" dir="ltr" inputMode="decimal" value={fAmt} onChange={setFAmt} />
        </div>
        <MissingLine busy={busy} items={[!fPay && 'رقم الدفعة', !(typeof f === 'number' && f > 0) && 'قيمة الرسوم']} />
        {fPayBad && <p className="hint" role="alert">{reasonText('field_invalid_format', 'payment_id')}</p>}
        <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(!owner || busy || !fPay || fPayBad || f === null || f <= 0) }} onClick={() => void run(async () => { await api('POST', '/billing/ledger/gateway-fees', { payment_id: fPay, amount: f }); setFAmt(''); }, 'اتسجّلت الرسوم على الدفعة.')} label={<>تسجيل الرسوم</>} />
      </section>
      <section className="billing-panel" aria-label="المطابقة الشهرية">
        <h3>تسوية لكل حساب</h3>
        <div className="billing-fields"><MonthField label="الشهر" value={period} onChange={setPeriod} /></div>
        {validPeriod && <Result resource={recon.resource} reload={recon.reload}>{(d) => d.accounts.length === 0 ? <EmptyState message={`مفيش حركة على حسابات نقدية لحد الشهر ده.`} /> : <ListView label="المطابقة الشهرية" rows={d.accounts} rowKey={x=>x.account_id + x.currency} tableLayout="plain" tableAdapter={Table} columns={[
          {key:'account',label:'الحساب',headerScope:'col',render:x=><>{x.number ? x.number + ' ' + x.label : x.label}{' (' + x.currency + ')'}</>},
          {key:'ledger',label:'رصيد الدفاتر',headerScope:'col',dir:'ltr',render:x=><>{moneyText(x.ledger_balance, x.currency)}</>},
          {key:'statement',label:'رصيد الكشف',headerScope:'col',dir:'ltr',render:x=><>{x.check ? moneyText(x.check.statement_balance, x.currency) : ''}</>},
          {key:'difference',label:'الفرق',headerScope:'col',dir:'ltr',render:x=><>{x.check ? moneyText(x.check.difference, x.currency) : ''}</>},
          {key:'status',label:'الحالة',headerScope:'col',render:x=>(() => {
            // مقياس 7 ديسمبر: لسه متطابقش محايد · الدفاتر اتغيرت أصفر (محتاج إعادة) · اتطابق أخضر · فيه فرق أحمر.
            const tone = !x.check ? 'neutral' : x.check.stale ? 'warning' : x.check.reconciled ? 'success' : 'danger';
            const text = !x.check ? 'لسه متطابقش' : x.check.stale ? 'الدفاتر اتغيرت بعد المطابقة، اعمل مطابقة تاني' : x.check.reconciled ? 'اتطابق' : 'فيه فرق';
            return <StatusBadge tone={tone}>{text}</StatusBadge>;
          })()}
        ]}/>}</Result>}
        <div className="billing-fields">
          <LabelSelect label="الحساب" value={rAcc} options={accOpts(a.accounts)} onChange={setRAcc} />
          <LabelSelect label="العملة" value={rCur} allowEmpty={false} options={CURS.map((c) => ({ key: c, label: c }))} onChange={setRCur} />
          <TextField label="رصيد الكشف في آخر الشهر" dir="ltr" inputMode="decimal" value={rAmt} onChange={setRAmt} />
        </div>
        <MissingLine busy={busy} items={[!validPeriod && 'الشهر (زي 2026-12)', !rAcc && 'الحساب', r === null && 'رصيد الكشف']} />
        <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(!owner || busy || !validPeriod || !rAcc || r === null) }} onClick={() => void run(async () => { await api('POST', '/billing/ledger/reconciliations', { account_id: rAcc, currency: rCur, period, statement_balance: r }); setRAmt(''); }, 'اتسجّلت المطابقة.')} label={<>سجّل المطابقة</>} />
      </section>
      <section className="billing-panel" aria-label="استيراد ملف">
        <h3>استيراد تحويلات ورسوم من ملف CSV</h3>
        {/* QA 4 Dec 2026: أسماء الأعمدة الإنجليزي هي أسماء أعمدة ملف الاستيراد نفسها، فبتتعرض كسطر جاهز للنسخ مش جملة شرح. */}
        <p className="hint">أول سطر في الملف لازم يكون بأسماء الأعمدة دي بالترتيب، وانسخه زي ما هو:
          <code className="copy-line" dir="ltr">kind,date,reference,usd_account,egp_account,usd_amount,egp_amount,payment_id,fee_amount</code>
          <LinkButton type="button" onClick={() => void navigator.clipboard?.writeText('kind,date,reference,usd_account,egp_account,usd_amount,egp_amount,payment_id,fee_amount')}>نسخ السطر</LinkButton>
        </p>
        <p className="hint">المعاينة مبتكتبش حاجة، والتسجيل بيتم صف صف ولو الملف اتعاد مبيتسجلش مرتين.</p>
        <TextArea label="محتوى الملف" dir="ltr" rows={6} value={csv} onChange={(v) => { setCsv(v); setCsvPre(null); }} />
        <MissingLine busy={busy} items={[csv.trim() === '' && 'محتوى الملف']} />
        <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(!owner || busy || csv.trim() === '') }} onClick={() => void run(async () => { setCsvPre(await api('POST', '/billing/ledger/csv-import/preview', { csv })); }, 'المعاينة جاهزة.')} label={<>معاينة</>} />
        {csvPre && <>
          <p role="status">{csvPre.valid} صف سليم و{csvPre.invalid} فيه مشكلة.</p>
          {csvPre.rows.filter((x) => x.problems.length > 0).map((x) => <p key={x.line} role="alert">سطر {x.line} ({x.reference}): {x.problems.join('، ')}</p>)}
          <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(!owner || busy || csvPre.invalid > 0 || csvPre.valid === 0) }} onClick={() => void run(async () => { let posted = 0, already = 0; for (const x of csvPre.rows) { const r = await api<{ status: string }>('POST', '/billing/ledger/csv-import/apply', { csv, line: x.line }); if (r.status === 'already_applied') already++; else posted++; } setCsv(''); setCsvPre(null); const ar = (n: number, one: string, few: string, many: string) => `${n} ${n === 1 ? one : n === 2 ? few : n >= 3 && n <= 10 ? many : one}`; return posted === 0 ? 'كل الصفوف كانت مطبّقة قبل كده. مفيش قيود جديدة.' : already === 0 ? (posted === 1 ? 'اتسجّل صف واحد.' : `اتسجّل ${posted} صفوف.`) : `${ar(posted, 'صف جديد', 'صفين جداد', 'صفوف جداد')} و${ar(already, 'صف كان مطبّق قبل كده', 'صفين كانوا مطبّقين قبل كده', 'صفوف كانت مطبّقة قبل كده')}، مفيش قيود مكررة.`; }, 'اتسجّلت الصفوف.')} label={<>تسجيل كل الصفوف</>} />
        </>}
      </section>
    </>}</Result>
  </ScreenContainer>;
}
// Crockford base32 ULID (26 chars) from the clock and random bytes; the server validates and uses it as the idempotency id.
function ulidLike(): string {
  const A = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; let t = Date.now(), ts = '';
  for (let i = 0; i < 10; i++) { ts = A[t % 32] + ts; t = Math.floor(t / 32); }
  const r = crypto.getRandomValues(new Uint8Array(16)); let out = ts; for (let i = 0; i < 16; i++) out += A[r[i]! % 32];
  return out;
}
