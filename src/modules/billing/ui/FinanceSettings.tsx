import { Panel, ActionButton, LOCAL_ACTION, PageHeader, UnavailablePage, ScreenContainer, SearchSelect, ErrorState } from '../../../web/ui';
import './billing.css';
import { useEffect, useState } from 'react';
import { api, errorText, type Me } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { useOptionalRead } from '../../../web/use-optional-read';
import { Result } from './parts';
import { canEditFinanceSettings, canReadLedgerSources, canSwitchLedgerSources, loadLedgerSources, setLedgerSource, type LedgerSource } from './finance-settings-client';
import { ConfigGroup } from '../../core/ui/ConfigGroup';
import { FormNotices } from '../../../web/form';

export function FinanceSettings({ me }: { me: Me }) {
  if (!canEditFinanceSettings(me)) return <UnavailablePage title="إعدادات الحسابات" need="محتاجة صلاحية إدارة إعدادات الحسابات (المالك)." />;
  return <ScreenContainer className="billing-screen" width="reading">
    <PageHeader><p className="billing-intro">حدود الخصم وخصم الأخوات وباقي قيم الحسابات. كل تغيير محتاج سبب، وبيتسجل مين غيّره وإمتى.</p></PageHeader>
    <ConfigGroup me={me} group="finance" />
    <LedgerSources me={me} />
    <PortalPreview me={me} />
  </ScreenContainer>;
}
/** Staging only (host staging.*; the API also refuses outside APP_ENV=staging): the owner opens the parent portal as a fake family, no email, portal switch untouched. */
export function PortalPreview({ me }: { me: Me }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), [pick, setPick] = useState('');
  const show = me.user.role === 'owner' && window.location.hostname.startsWith('staging.');
  // ٩ ديسمبر ٢٠٢٦: قراءة أسر المعاينة كانت بتقع على `{}` فالقايمة تفضل فاضية من غير أي رسالة.
  const familiesRead = useOptionalRead<{ id: string; name: string | null; invoices: number }[]>(show ? 'portal-preview-families' : null, (signal) => api<{ families: { id: string; name: string | null; invoices: number }[] }>('GET', '/portal/preview-families', undefined, signal).then((r) => r.families));
  const list = familiesRead.data ?? [];
  if (!show) return null;
  const open = async () => { setBusy(true); setErr(null); try { await api('POST', '/portal/preview', pick ? { family_id: pick } : {}); window.location.assign('/portal'); } catch (e) { setErr(errorText(e)); setBusy(false); } };
  return <Panel variant="billing" aria-label="معاينة بوابة ولي الأمر">
    <h3>معاينة بوابة ولي الأمر (staging بس)</h3>
    <p className="hint">بتفتح البوابة كأنك ولي أمر لأسرة وهمية (example.com / example.test). مفيش إيميل بيتبعت ومفتاح البوابة مبيتغيرش. الجلسة ساعتين. تقدر تختار أسرة معينة للتجربة.</p>
    {familiesRead.failed && <ErrorState code="network" />}
    {err && <FormNotices items={[{ key: 'err', tone: 'neutral', role: 'alert', content: err }]} />}
    <SearchSelect label="أسرة التجربة" emptyLabel="أنسب أسرة تلقائيًا (عليها فواتير)" value={pick} onChange={setPick} options={list.map(f => ({key:f.id,label:(f.name ?? 'أسرة تجريبية') + ' · ' + f.invoices + ' فاتورة'}))}/>
    <ActionButton shape="legacy" reasonVisible={false} className="primary-action" label="افتح معاينة البوابة" action={{ visible: true, allowed: !(busy) }} onClick={() => void open()} />
  </Panel>;
}
/** Plain-language names for the ledger source codes; unknown codes show as the code itself. */
export const SOURCE_LABELS: Record<string, string> = {
  invoice: 'إصدار الفواتير', payment: 'تسجيل الدفعات', refund: 'المرتجعات', credit_note: 'الإشعارات الدائنة', credit_application: 'استخدام رصيد الأسرة',
  payment_reversal: 'عكس دفعة', expense: 'ترحيل المصروفات', expense_payment: 'سداد المصروفات', payroll_accrual: 'اعتماد استحقاق المدرسين',
  account_transfer: 'تحويل بين الحسابات', fx_conversion: 'تحويل عملة', gateway_fee: 'رسوم بوابة الدفع', opening_balance: 'رصيد افتتاحي', owner_contribution: 'إيداع من المالك', owner_drawing: 'مسحوبات المالك',
  payroll_payment: 'صرف مرتبات المدرسين', staff_payroll_accrual: 'اعتماد استحقاق مرتب العاملين', staff_payroll_payment: 'صرف مرتبات العاملين', ad_spend: 'الصرف الإعلاني', journal_reversal: 'القيود العكسية (تصحيح)',
};
/** Owner-only switches for writing to the ledger. Off = confirm/post for that kind is refused; every change is audited. */
export function LedgerSources({ me }: { me: Me }) {
  const allowed = canReadLedgerSources(me), canSwitch = canSwitchLedgerSources(me);
  const { resource, reload } = useResource(allowed ? 'ledger-sources:' + me.user.id : null, (s) => loadLedgerSources(me, s));
  const [pending, setPending] = useState<LedgerSource | null>(null), [busy, setBusy] = useState(false), [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  // ٩ ديسمبر ٢٠٢٦: الدور اللي مش مسموح كان بيشوف فراغ مكان القسم — يعني بيشوف ولا حاجة ومش فاهم ليه.
  // بقى يشوف عنوان القسم وسطر واحد يقول لمين، من غير أي قراءة ولا طلب للـAPI.
  if (!allowed) return <Panel variant="billing" aria-label="مصادر دفتر الحسابات">
    <h3>مصادر دفتر الحسابات</h3>
    <p className="hint">القسم ده للمالك والمحاسب بس.</p>
  </Panel>;
  async function apply(src: LedgerSource) {
    setBusy(true); setNotice(null);
    try { await setLedgerSource(me, src, !src.active); setNotice({ ok: true, text: (src.active ? 'اتقفل: ' : 'اتشغّل: ') + (SOURCE_LABELS[src.code] ?? src.code) }); setPending(null); reload(); }
    catch (e) { setNotice({ ok: false, text: errorText(e) }); setPending(null); reload(); }
    finally { setBusy(false); }
  }
  return <Panel variant="billing" aria-label="مصادر دفتر الحسابات">
    <h3>مصادر دفتر الحسابات</h3>
    <p className="hint">لما المصدر يكون مقفول، تأكيد العملية دي (فاتورة، مصروف، استحقاق…) بيترفض ومفيش حاجة بتتسجل. التشغيل والإقفال للمالك بس (المحاسب بيشوف الحالة بس)، وكل تغيير بيتسجل باسم المالك ووقته.</p>
    <p className="hint">تنبيه: تشغيل «تسجيل الدفعات» معناه إن تسجيل أي دفعة بيبقى للمالك والإدارة بس.</p>
    {notice && <FormNotices items={[{ key: 'notice', tone: 'neutral', role: notice.ok ? 'status' : 'alert', content: notice.text }]} />}
    <Result resource={resource} reload={reload}>{(rows) => <ul className="billing-settings">{rows.map((src) => <li key={src.code + ':' + src.updated_at}>
      {/* الاسم العربي بس؛ الكود الإنجليزي معرّف داخلي وممنوع يظهر (دفعة التعريب، بند ٣). */}
      <span>{SOURCE_LABELS[src.code] ?? 'مصدر مش معروف'}: <strong>{src.active ? 'نشط' : 'مقفول'}</strong></span>{' '}
      {pending?.code === src.code
        ? <><ActionButton shape="legacy" reasonVisible={false} className="primary-action" label={src.active ? 'أيوه، اقفله' : 'أيوه، شغّله'} action={{ visible: true, allowed: !(busy) }} onClick={() => void apply(src)} /> <ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" action={{ visible: true, allowed: !(busy) }} label={<>رجوع</>} onClick={() => setPending(null)} /></>
        : <ActionButton shape="legacy" className="billing-secondary" action={canSwitch ? { visible: true, allowed: !(busy) } : { visible: true, allowed: false, reason: 'للمالك بس.' }} label={<>{src.active ? 'إقفال' : 'تشغيل'}</>} onClick={() => { setNotice(null); setPending(src); }} />}
    </li>)}</ul>}</Result>
  </Panel>;
}
export { ConfigGroup } from '../../core/ui/ConfigGroup';
