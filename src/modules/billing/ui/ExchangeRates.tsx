// Monthly exchange rate screen (master plan M5). Reference only: nothing here converts or sums USD and EGP. Owner writes, owner/admin reads.
import { Panel } from '../../../web/ui/Panel';
import { ActionButton } from '../../../web/ui/actions/ActionButton';
import './billing.css';
import { useState } from 'react';
import { api, errorText, HttpError, type Me } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { Result, Table } from './parts';
import { ListView } from '../../../web/list/ListView';
import { canChangePeriodLock, canReadLedgerReports } from './ledger-reports-client';
import { cairoDay, formatDate } from '../../../web/format';
import { DisabledReason, reasonAttrs } from '../../../web/ui/disabled-reason';
import { DateField, LabelSelect, PageHeader, UnavailablePage } from '../../../web/ui/components';
import { FormNotices, CheckField, TextField } from '../../../web/form';
import { ScreenContainer } from '../../../web/ui/ViewContainer';

export interface RateRow { id: string; from_currency: string; to_currency: string; effective_date: string; rate_scaled: number; rate_scale: number; created_by: string; created_at: string }
const CUR = ['USD', 'EGP'] as const;
/** "51.25" -> 51250000. Exact string math, at most 6 decimals, no floats. Null when invalid or not positive. */
export function scaleRate(text: string): number | null {
  const m = /^(\d{1,9})(?:\.(\d{1,6}))?$/.exec(text.trim()); if (!m) return null;
  const n = Number(m[1]) * 1_000_000 + Number((m[2] ?? '').padEnd(6, '0'));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
/** سعر الصرف اللي الموظف بيقراه: **ست منازل عشرية ثابتة** — نفس دقة السعر المخزّن (قرار المالك ٨ ديسمبر ٢٠٢٦:
 *  كل رقم على الشاشة لازم يطابق مصدره؛ التقريب للعرض بيخلّي المحاسب يدوّر على رقم غير اللي القيد اتحسب بيه).
 *  البناء من العدد الصحيح مش من قسمة عشرية، فالرقم ما بيفقدش دقة. */
export const rateText = (scaled: number, scale: number) => {
  if (!Number.isSafeInteger(scaled) || !Number.isFinite(scale) || scale <= 0) return 'مش متاح';
  const digits = Math.round(Math.log10(scale));
  if (digits < 0 || digits > 12) return 'مش متاح';
  const sign = scaled < 0 ? '−' : '';
  const s = String(Math.abs(scaled)).padStart(digits + 1, '0'), cut = s.length - digits;
  return sign + s.slice(0, cut) + '.' + (s.slice(cut) + '000000').slice(0, Math.max(6, digits));
};
const today = () => new Date().toISOString().slice(0, 10);
// رسائل التعارض المسموح عرضها من الخادم (قائمة بيضاء — نص الخادم الخام ميتعرضش أبدًا)
const JUMP_CONFLICT = 'rate differs from the last rate by more than 3%: explicit confirmation required';
const FX_CONFLICTS: Record<string, string> = {
  [JUMP_CONFLICT]: 'السعر مختلف عن آخر سعر بأكتر من 3%، لو متأكد إنه صح، فعّل خانة التأكيد وسجّل تاني.',
  'an automatic rate is available for that day': 'فيه سعر تلقائي معتمد لليوم ده. ميصحش تسجيل سعر يدوي.',
};

export function ExchangeRates({ me }: { me: Me }) {
  if (!canReadLedgerReports(me)) return <UnavailablePage title="أسعار الصرف" need="محتاجة صلاحية قراءة التقارير المحاسبية." />;
  const owner = canChangePeriodLock(me);
  const [from, setFrom] = useState<string>('USD'), [date, setDate] = useState(today()), [rate, setRate] = useState(''), [src, setSrc] = useState<'cbe' | 'bank' | 'other'>('cbe'), [reference, setReference] = useState(''), [busy, setBusy] = useState(false), [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null), [key, setKey] = useState(() => crypto.randomUUID()), [confirmLarge, setConfirmLarge] = useState(false), [askConfirm, setAskConfirm] = useState(false);
  const to = from === 'USD' ? 'EGP' : 'USD', scaled = scaleRate(rate), dateOk = /^\d{4}-\d{2}-\d{2}$/.test(date);
  // سبب التعطيل مكتوب في سطر ظاهر (B8) — واحد بس، أول حاجة ناقصة.
  const saveReason = busy ? 'الطلب شغال دلوقتي.' : scaled === null ? 'اكتب السعر الأول (رقم موجب، 6 أرقام بعد العلامة كحد أقصى).' : !dateOk ? 'اختار تاريخ السريان.' : reference.trim().length < 3 ? 'اكتب مرجع السعر (3 حروف على الأقل).' : null;
  const { resource, reload } = useResource(['exchange-rates', me.user.id, from].join(':'), (s) => api<{ rates: RateRow[] }>('GET', `/billing/exchange-rates?from_currency=${from}&to_currency=${to}`, undefined, s));
  async function save() {
    if (scaled === null || !dateOk) return;
    setBusy(true); setNotice(null); setAskConfirm(false);
    try { await api('POST', '/billing/exchange-rates', { from_currency: from, to_currency: to, effective_date: date, rate_scaled: scaled, source: 'manual_' + src, reference: reference.trim(), confirm_large_change: confirmLarge, idempotency_key: key }, undefined, FX_CONFLICTS); setNotice({ ok: true, text: 'السعر اتسجل.' }); setRate(''); setReference(''); setConfirmLarge(false); setKey(crypto.randomUUID()); }
    catch (e) { const text = errorText(e); setNotice({ ok: false, text }); if (e instanceof HttpError && e.safeConflictMessage === FX_CONFLICTS[JUMP_CONFLICT]) setAskConfirm(true); } // قفزة فوق 3% بتتعرف برسالة التعارض المخطط لها نفسها، مش بالنص المعروض (مراجعة جزء 18)
    finally { setBusy(false); reload(); }
  }
  return <ScreenContainer className="billing-screen" width="reading">
    <PageHeader><p className="billing-intro">للمرجع بس: الدولار والجنيه بيفضلوا منفصلين ومفيش جمع بينهم. السعر بيتسجل ومش بيتعدل. لو غلط سجّل سعر جديد بنفس التاريخ وهو اللي يتحسب.</p></PageHeader>
    <Panel variant="billing" aria-label="الأسعار">
      <div className="billing-fields"><LabelSelect label="من عملة" value={from} allowEmpty={false} options={CUR.map((c) => ({ key: c, label: c }))} onChange={setFrom} /><TextField label="إلى" value={to} readOnly dir="ltr" /></div>
      <Result resource={resource} reload={reload}>{(r) => r.rates.length === 0 ? <FormNotices items={[{ key: 'no-rates', tone: 'neutral', role: 'status', content: 'مفيش أسعار مسجلة للزوج ده.' }]} /> : (() => { const rows = r.rates.map((rate)=>({rate,aligned:rateText(rate.rate_scaled,rate.rate_scale)})); return <ListView label="أسعار الصرف" rows={rows} rowKey={x=>x.rate.id} tableLayout="plain" tableAdapter={Table} columns={[
        {key:'date',label:'ساري من',headerScope:'col',mobileLabel:'ساري من',render:x=>formatDate(x.rate.effective_date)},
        {key:'rate',label:'السعر',headerScope:'col',mobileLabel:'السعر',dir:'ltr',render:x=><>1 {x.rate.from_currency} = {x.aligned} {x.rate.to_currency}</>},
        {key:'created',label:'اتسجل',headerScope:'col',mobileLabel:'اتسجل',render:x=>formatDate(cairoDay(x.rate.created_at))}
      ]}/>; })()}</Result>
    </Panel>
    {owner ? <Panel variant="billing" aria-label="تسجيل سعر">
      <h3>تسجيل سعر جديد</h3>
      <div className="billing-fields"><DateField label="ساري من" value={date} onChange={setDate} /><TextField label={'1 '+from+' = كام '+to} ariaLabel={'1 '+from+' = كام '+to} dir="ltr" inputMode="decimal" placeholder="51.25" value={rate} onChange={setRate} /><LabelSelect label="المصدر" value={src} allowEmpty={false} options={[{ key: 'cbe', label: 'البنك المركزي' }, { key: 'bank', label: 'بنك تاني' }, { key: 'other', label: 'مصدر تاني' }]} onChange={(v) => setSrc(v as 'cbe' | 'bank' | 'other')} /><TextField label="المرجع" dir="rtl" placeholder="مثال: نشرة البنك المركزي" value={reference} onChange={setReference} /></div>
      {rate !== '' && scaled === null && <FormNotices items={[{ key: 'bad-rate', tone: 'neutral', role: 'alert', content: 'اكتب رقم موجب بحد أقصى 6 أرقام بعد العلامة.' }]} />}
      {askConfirm && <CheckField ariaLabel="أأكد إن السعر ده صح مع إنه مختلف عن آخر سعر بأكتر من 3%" checked={confirmLarge} onChange={setConfirmLarge} label="أأكد إن السعر ده صح مع إنه مختلف عن آخر سعر بأكتر من 3%" />}
      {notice && <FormNotices items={[{ key: 'notice', tone: 'neutral', role: notice.ok ? 'status' : 'alert', content: notice.text }]} />}
      <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy || scaled === null || !dateOk || reference.trim().length < 3) }} {...reasonAttrs(saveReason, 'fx-save-reason')} onClick={() => void save()} label={<>تسجيل</>} />{saveReason && <DisabledReason id="fx-save-reason">{saveReason}</DisabledReason>}
    </Panel> : <p className="hint">تسجيل الأسعار للمالك بس.</p>}
  </ScreenContainer>;
}
