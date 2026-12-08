// Financial account catalog screen (master plan M6). Owner only. Accounts are added or switched off, never deleted.
import { Panel } from '../../../web/ui/Panel';
import './billing.css';
import { useToolbar } from '../../../web/shell/ControlPanel';
import { browserSearchKey } from '../../../shared/search';
import { useState } from 'react';
import { api, errorText, type Me } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { Result, Table } from './parts';
import { ListView } from '../../../web/list/ListView';
import { EmptyState, PageHeader, UnavailablePage } from '../../../web/ui/components';
import { canChangePeriodLock, canReadLedgerReports } from './ledger-reports-client';
import { ScreenContainer } from '../../../web/ui/ViewContainer';
import { FormNotices, CheckField } from '../../../web/form';
import { TextField } from '../../../web/form';
import { LabelSelect } from '../../../web/ui/components';
import { ActionButton } from '../../../web/ui/actions';

/** أسماء الحسابات عربي (دفعة التعريب، بند ٢). الحساب المعروف بيتعرض باسمه العربي؛ وغير المعروف باسمه المخزّن، وممنوع الكود النصي. */

export interface AccountRow { account_id: string; code: string; number?: string | null; label: string; account_type: string; active: boolean; is_cash_type?: boolean; updated_at: string }
export const TYPES: Record<string, string> = { asset: 'أصل (نقدي، بنك، محفظة)', liability: 'التزام', equity: 'حقوق ملكية', revenue: 'إيراد', contra_revenue: 'خصم من الإيراد', expense: 'مصروف' };
export const validCode = (v: string) => /^[a-z0-9_]{1,64}$/.test(v);

export function LedgerAccounts({ me }: { me: Me }) {
  // قرار 5 ديسمبر 2026 (تصويت 4-0): القراءة للمالك والمحاسب، والإضافة/الإيقاف للمالك بس — الزراير بتختفي مع سطر بيقول صاحبها.
  // نفس قاعدة الصفحة في access.ts بالظبط: المالك والمحاسب بس، عشان مفيش شاشة بتفتح من غير بوابتها.
  if (!(me.user.role === 'owner' || me.user.role === 'accountant') || !canReadLedgerReports(me)) return <UnavailablePage />;
  const owner = canChangePeriodLock(me);
  const [code, setCode] = useState(''), [num, setNum] = useState(''), [name, setName] = useState(''), [type, setType] = useState('asset'), [cashType, setCashType] = useState(false), [busy, setBusy] = useState(false), [q, setQ] = useState(''), [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const { resource, reload } = useResource('ledger-accounts:' + me.user.id, (s) => api<{ accounts: AccountRow[] }>('GET', '/billing/ledger/accounts', undefined, s));
  async function run(op: () => Promise<unknown>, ok: string) {
    setBusy(true); setNotice(null);
    try { await op(); setNotice({ ok: true, text: ok }); } catch (e) { setNotice({ ok: false, text: errorText(e) }); } finally { setBusy(false); reload(); }
  }
  const create = () => run(async () => { await api('POST', '/billing/ledger/accounts', { code, number: num, label: name.trim(), account_type: type, active: true, ...(type === 'asset' && cashType ? { is_cash_type: true } : {}) }); setCode(''); setNum(''); setName(''); setCashType(false); }, 'الحساب اتضاف.');
  const toggle = (a: AccountRow) => run(() => api('POST', '/billing/ledger/accounts/' + encodeURIComponent(a.account_id), { label: a.label, active: !a.active, expected_updated_at: a.updated_at }), a.active ? 'الحساب اتوقف.' : 'الحساب اشتغل.');
  // بند ٦: المسافة بتتشال من الواجهة، والخادم بيرفض أي رقم مش ٤ أرقام إنجليزي بالظبط (من غير trim صامت).
  const numOk = /^[0-9]{4}$/.test(num);
  const canAdd = validCode(code) && numOk && name.trim().length > 0 && name.trim().length <= 120;
  // بند ٧: لما الزر مقفول، سطر صغير بيقول السبب.
  const why = !validCode(code) ? 'الكود الداخلي لازم حروف إنجليزي صغيرة وأرقام و_ بس.'
    : !numOk ? 'الرقم لازم ٤ أرقام إنجليزي بالظبط.'
    : name.trim().length === 0 ? 'الاسم مطلوب.'
    : name.trim().length > 120 ? 'الاسم أطول من ١٢٠ حرف.' : '';
  // حاوية واحدة (قرار أحمد 8 ديسمبر 2026): البحث في شريط التحكم بدل سطر جوه البانل.
  useToolbar({ search: { label: 'بحث بالرقم أو الاسم', value: q, onChange: setQ, placeholder: '1040 أو مدينو الرسوم' } }, JSON.stringify([q, owner, busy]));
  return <ScreenContainer className="billing-screen" width="reading">
    <PageHeader><p className="billing-intro">الحسابات اللي الفلوس بتتحرك فيها (نقدية، بنك، بوابة دفع، محافظ). مفيش حذف: الحساب بيتوقف بس، وحركاته القديمة تفضل. الإضافة والإيقاف للمالك بس.</p></PageHeader>
    {notice && <FormNotices items={[{ key: 'notice', tone: 'neutral', role: notice.ok ? 'status' : 'alert', content: notice.text }]} />}
    <Panel variant="billing" aria-label="الحسابات">
      <Result resource={resource} reload={reload}>{(r) => { const needle = browserSearchKey(q); const rows = needle === '' ? r.accounts : r.accounts.filter((a) => browserSearchKey((a.number ?? '') + ' ' + (a.label ?? '')).includes(needle)); return <ListView label="شجرة الحسابات" rows={rows} rowKey={a=>a.account_id} tableLayout="plain" tableAdapter={Table} empty={<EmptyState message="مفيش حسابات على البحث ده."/>} columns={[
        {key:'number',label:'الرقم',headerScope:'col',dir:'ltr',render:a=>a.number ?? 'مش متاح'},
        {key:'name',label:'الاسم',headerScope:'col',render:a=>a.label && a.label.trim() ? a.label : 'مش متاح'},
        {key:'type',label:'النوع',headerScope:'col',render:a=><>{TYPES[a.account_type] ?? 'نوع آخر'}{a.is_cash_type ? ' (حساب نقدي)' : ''}</>},
        {key:'status',label:'الحالة',headerScope:'col',render:a=>a.active ? 'نشط' : 'مش نشط'},
        {key:'action',label:'',headerScope:'col',render:a=>owner ? <ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" action={{ visible: true, allowed: !(busy) }} label={<>{a.active ? 'إيقاف' : 'تشغيل'}</>} onClick={() => void toggle(a)} /> : null}
      ]}/>; }}</Result>
    </Panel>
    {!owner && <p className="hint" role="note">إضافة حساب أو إيقافه للمالك بس.</p>}
    {owner && <Panel variant="billing" aria-label="إضافة حساب">
      <h3>إضافة حساب</h3>
      <div className="billing-fields">
        <TextField label="الرقم المحاسبي (٤ أرقام إنجليزي، فريد)" dir="ltr" inputMode="numeric" value={num} onChange={(v) => setNum(v.replace(/\s+/g, ''))} placeholder="1110" />
        <TextField label="الكود الداخلي (حروف إنجليزي صغيرة وأرقام و_)" dir="ltr" value={code} onChange={setCode} placeholder="vodafone_cash" />
        <TextField label="الاسم" value={name} maxLength={120} onChange={setName} />
        <LabelSelect label="النوع" allowEmpty={false} value={type} onChange={setType} options={Object.keys(TYPES).map((k) => ({key:k,label:TYPES[k]}))}/>
        {type === 'asset' && <CheckField ariaLabel="حساب نقدي (بيستقبل ويدفع فلوس: نقدية، بنك، بوابة، محفظة)" checked={cashType} onChange={setCashType} label="حساب نقدي (بيستقبل ويدفع فلوس: نقدية، بنك، بوابة، محفظة)" />}
      </div>
      {code !== '' && !validCode(code) && <FormNotices items={[{ key: 'bad-code', tone: 'neutral', role: 'alert', content: 'الكود حروف إنجليزي صغيرة وأرقام و_ بس.' }]} />}
      {why !== '' && <p className="hint" role="status">الزر مقفول: {why}</p>}
      <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy || !canAdd) }} onClick={() => void create()} label={<>إضافة</>} />
    </Panel>}
  </ScreenContainer>;
}
