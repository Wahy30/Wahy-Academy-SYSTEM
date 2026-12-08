// Automatic FX rate settings (master plan M44, M45, M49). Owner only. The source list is fixed in code; here the owner turns sources on or off, tests one, and can enter a manual rate when the automatic one is missing.
import { Panel } from '../../../web/ui/Panel';
import { ActionButton, LOCAL_ACTION } from '../../../web/ui/actions/ActionButton';
import './billing.css';
import { useState, useRef } from 'react';
import { api, errorText, type Me } from '../../../web/api';
import { ListView } from '../../../web/list/ListView';
import { useResource } from '../../../web/useResource';
import { Result, Table } from './parts';
import { canChangePeriodLock, canReadLedgerScreen } from './ledger-reports-client';
import { scaleRate, rateText } from './ExchangeRates';
import { DisabledReason, reasonAttrs } from '../../../web/ui/disabled-reason';
import { PageHeader, DateField, EmptyState, UnavailablePage } from '../../../web/ui/components';
import { formatDate } from '../../../web/format';
import { ScreenContainer } from '../../../web/ui/ViewContainer';
import { CheckField, FormNotices, TextField } from '../../../web/form';
import { LabelSelect } from '../../../web/ui/components';

interface Src { code: string; label: string; url: string; attribution: { text: string; url: string } | null; enabled: boolean; updated_at: string | null }
interface Sources { sources: Src[]; last_rate: { effective_date: string; rate_scaled: number; status: string; source: string } | null }
const STATUS: Record<string, string> = { accepted: 'تلقائي', carried: 'مرحَّل من يوم سابق', manual: 'يدوي' };
const FROM: Record<string, string> = { cbe: 'البنك المركزي', bank: 'بنك', other: 'حاجة تانية' };
const today = () => new Date().toISOString().slice(0, 10);
export function FxRateSettings({ me }: { me: Me }) {
  if (!canReadLedgerScreen(me)) return <UnavailablePage title="مصدر سعر الصرف" need="محتاجة صلاحية قراءة دفتر الحسابات." />;
  const owner = canChangePeriodLock(me);
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null), [tests, setTests] = useState<Record<string, string>>({});
  const [day, setDay] = useState(today()), [rate, setRate] = useState(''), [src, setSrc] = useState('cbe'), [ref, setRef] = useState(''), [big, setBig] = useState(false);
  const { resource, reload } = useResource('fx-sources:' + me.user.id, (s) => api<Sources>('GET', '/billing/fx-sources', undefined, s));
  const scaled = scaleRate(rate);
  // سبب التعطيل مكتوب في سطر ظاهر (B8) — واحد بس، أول حاجة ناقصة.
  const manualReason = !owner ? 'الكتابة في الشاشة دي للمالك بس.' : busy ? 'الطلب شغال دلوقتي.' : scaled === null ? 'اكتب السعر الأول (رقم موجب، 6 أرقام بعد العلامة كحد أقصى).' : ref.trim().length < 3 ? 'اكتب مرجع السعر (3 حروف على الأقل).' : !/^\d{4}-\d{2}-\d{2}$/.test(day) ? 'اختار تاريخ السريان.' : null;
  const manualKey = useRef(crypto.randomUUID());
  async function run(op: () => Promise<unknown>, ok: string) {
    setBusy(true); setNotice(null);
    try { await op(); setNotice({ ok: true, text: ok }); } catch (e) { setNotice({ ok: false, text: errorText(e) }); } finally { setBusy(false); reload(); }
  }
  const test = async (code: string) => {
    setTests((t) => ({ ...t, [code]: 'بيجرب…' }));
    try { const r = await api<{ ok: boolean; rate_scaled: number | null; error: string | null }>('POST', '/billing/fx-sources/test', { code }); setTests((t) => ({ ...t, [code]: r.ok && r.rate_scaled ? 'شغال: 1 USD = ' + rateText(r.rate_scaled, 1_000_000) + ' EGP' : 'مش شغال (' + (r.error ?? '') + ')' })); }
    catch (e) { setTests((t) => ({ ...t, [code]: errorText(e) })); }
  };
  return <ScreenContainer className="billing-screen" width="reading">
    {!owner && <FormNotices items={[{ key: 'readonly', tone: 'neutral', role: 'status', content: 'الكتابة في الشاشة دي للمالك بس — اللي ظاهر لحسابك للقراءة.' }]} />}
    <PageHeader><p className="billing-intro">السعر بيتجاب تلقائي مرة في اليوم من مصدرين متفقين (فرق أقل من 1%). لو اتغيّر أكتر من 3% بيتوقف لحد ما المالك يأكده. لازم مصدرين على الأقل يفضلوا شغالين. الدولار والجنيه مش بيتجمعوا.</p></PageHeader>
    {notice && <FormNotices items={[{ key: 'notice', tone: 'neutral', role: notice.ok ? 'status' : 'alert', content: notice.text }]} />}
    <Result resource={resource} reload={reload}>{(d) => <>
      <Panel variant="billing" aria-label="المصادر">
        <h3>المصادر (قائمة ثابتة)</h3>
        <p className="hint" data-last-rate>{d.last_rate ? 'آخر سعر: ' + formatDate(d.last_rate.effective_date) + ' — 1 USD = ' + rateText(d.last_rate.rate_scaled, 1_000_000) + ' EGP (' + (STATUS[d.last_rate.status] ?? 'مش معروف') + ')' : 'مفيش سعر لسه.'}</p>
        <ListView label="مصادر سعر الصرف" rows={d.sources} rowKey={s=>s.code} tableLayout="plain" tableAdapter={Table} empty={<EmptyState message="مفيش مصادر سعر صرف مسجّلة. أضف مصدر الأول."/>} columns={[
          {key:'source',label:'المصدر',headerScope:'col',render:s=><>{s.label}{s.attribution && <><br /><a href={s.attribution.url} target="_blank" rel="noopener noreferrer">{s.attribution.text}</a></>}</>},
          {key:'status',label:'الحالة',headerScope:'col',render:s=><>{s.enabled ? 'نشط' : 'مش نشط'} <ActionButton shape="legacy" reasonVisible={false} label={s.enabled ? 'إقفال' : 'تشغيل'} action={{ visible: true, allowed: !(!owner || busy || !s.updated_at) }} onClick={() => void run(() => api('POST', '/billing/fx-sources/enable', { code: s.code, enabled: !s.enabled, expected_updated_at: s.updated_at }), s.enabled ? 'اتقفل المصدر.' : 'اتفتح المصدر.')} />{(busy || !s.updated_at) && <DisabledReason id={'fx-source-' + s.code}>استنى لما التحديث يخلص.</DisabledReason>}</>},
          {key:'test',label:'تجربة',headerScope:'col',render:s=><><ActionButton shape="legacy" reasonVisible={false} label="جرّب الاتصال" action={LOCAL_ACTION} onClick={() => void test(s.code)} /> <span role="status">{tests[s.code]}</span></>}
        ]}/>
      </Panel>
      <Panel variant="billing" aria-label="سعر يدوي">
        <h3>سعر يدوي (لو الجلب التلقائي فشل)</h3>
        <p className="hint">بيتقبل بس لو مفيش سعر تلقائي سليم لليوم ده. لازم مصدر ومرجع. السعر اليدوي مش بيتغيّر ولا بيتحذف تلقائيًا.</p>
        <div className="billing-fields">
          <DateField label="ساري من" value={day} onChange={setDay} />
          <TextField label="1 USD = كام EGP" dir="ltr" inputMode="decimal" placeholder="51.25" value={rate} onChange={setRate} />
          <LabelSelect label="المصدر" allowEmpty={false} value={src} onChange={setSrc} options={Object.entries(FROM).map(([k, v]) => ({key:k,label:v}))}/>
          <TextField label="المرجع" value={ref} onChange={setRef} />
        </div>
        <CheckField ariaLabel="أؤكد إن الفرق عن آخر سعر أكتر من 3% (لو ده الحال)" label="أؤكد إن الفرق عن آخر سعر أكتر من 3% (لو ده الحال)" layout="inline" checked={big} onChange={setBig} />
        {rate !== '' && scaled === null && <FormNotices items={[{ key: 'rate', tone: 'neutral', role: 'alert', content: 'اكتب رقم موجب بحد أقصى 6 أرقام بعد العلامة.' }]} />}
        <ActionButton shape="legacy" reasonVisible={false} label="تسجيل السعر" action={{ visible: true, allowed: !(!owner || busy || scaled === null || ref.trim().length < 3 || !/^\d{4}-\d{2}-\d{2}$/.test(day)) }} onClick={() => void run(async () => { await api('POST', '/billing/exchange-rates/manual', { effective_date: day, rate: scaled! / 1_000_000, source: src, reference: ref.trim(), confirm_large_change: big, idempotency_key: manualKey.current }); manualKey.current = crypto.randomUUID(); setRate(''); setRef(''); setBig(false); }, 'اتسجّل السعر اليدوي.')} />{manualReason && <DisabledReason id="fx-manual-reason">{manualReason}</DisabledReason>}
      </Panel>
    </>}</Result>
  </ScreenContainer>;
}
