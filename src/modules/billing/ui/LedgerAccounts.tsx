// Financial account catalog screen (master plan M6). Owner only. Accounts are added or switched off, never deleted.
import './billing.css';
import { useState } from 'react';
import { api, errorText, type Me } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { Result, Table } from './parts';
import { canChangePeriodLock } from './ledger-reports-client';

/** أسماء الحسابات عربي (دفعة التعريب، بند ٢). الحساب المعروف بيتعرض باسمه العربي؛ وغير المعروف باسمه المخزّن، وممنوع الكود النصي. */
export const ACCOUNT_LABELS: Record<string, string> = {
  bank: 'البنك', cash: 'النقدية', family_receivables: 'مديونية الأسر', receivable: 'مديونية الأسر', fx_clearing: 'تسوية تحويل العملة', payment_gateway_clearing: 'تسوية بوابة الدفع',
  opening_equity: 'حقوق الملكية الافتتاحية', owner_current: 'حساب المالك الجاري', admin_pay: 'مستحقات الإدارة', fx_difference: 'فروق العملة', gateway_fees: 'رسوم بوابة الدفع',
  other_expense: 'مصروفات أخرى', teacher_pay: 'مستحقات المدرسين', expense_payable: 'مصروفات مستحقة', family_credit: 'رصيد الأسر الدائن', salary_payable: 'مرتبات مستحقة',
  tax_payable: 'ضرايب مستحقة', tuition_revenue: 'إيراد الاشتراكات', tuition_returns: 'مردودات وخصومات الاشتراكات', discounts: 'الخصومات',
  // الأكواد الحقيقية في البذور (0031/0097) بأسمائها العربية (دفعة التعريب، بند ٢؛ وتسمية 4020 من مراجعة جيميناي 5:44 ص).
  gateway: 'حساب بوابات الدفع المعلّق', tuition: 'إيراد التعليم', returns: 'مرتجعات ومسموحات الرسوم الدراسية',
  discount: 'خصم مسموح به', registration: 'رسوم تسجيل', courses: 'إيراد دورات', training: 'إيراد تدريب', materials: 'إيراد مواد', other_income: 'إيرادات أخرى',
  marketing: 'تسويق', ads: 'إعلانات', bonuses: 'مكافآت', charity: 'تبرعات', software: 'برامج واشتراكات', tax: 'ضرائب ورسوم حكومية', commissions: 'عمولات ومكافآت',
};
export interface AccountRow { account_id: string; code: string; number?: string | null; label: string; account_type: string; active: boolean; is_cash_type?: boolean; updated_at: string }
export const TYPES: Record<string, string> = { asset: 'أصل (كاش، بنك، محفظة)', liability: 'التزام', equity: 'حقوق ملكية', revenue: 'إيراد', contra_revenue: 'خصم من الإيراد', expense: 'مصروف' };
export const validCode = (v: string) => /^[a-z0-9_]{1,64}$/.test(v);

export function LedgerAccounts({ me }: { me: Me }) {
  if (!canChangePeriodLock(me)) return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  const [code, setCode] = useState(''), [num, setNum] = useState(''), [name, setName] = useState(''), [type, setType] = useState('asset'), [cashType, setCashType] = useState(false), [busy, setBusy] = useState(false), [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const { resource, reload } = useResource('ledger-accounts:' + me.user.id, (s) => api<{ accounts: AccountRow[] }>('GET', '/billing/ledger/accounts', undefined, s));
  async function run(op: () => Promise<unknown>, ok: string) {
    setBusy(true); setNotice(null);
    try { await op(); setNotice({ ok: true, text: ok }); } catch (e) { setNotice({ ok: false, text: errorText(e) }); } finally { setBusy(false); reload(); }
  }
  const create = () => run(async () => { await api('POST', '/billing/ledger/accounts', { code, number: num.trim(), label: name.trim(), account_type: type, active: true, ...(type === 'asset' && cashType ? { is_cash_type: true } : {}) }); setCode(''); setNum(''); setName(''); setCashType(false); }, 'الحساب اتضاف.');
  const toggle = (a: AccountRow) => run(() => api('POST', '/billing/ledger/accounts/' + encodeURIComponent(a.account_id), { label: a.label, active: !a.active, expected_updated_at: a.updated_at }), a.active ? 'الحساب اتوقف.' : 'الحساب اشتغل.');
  const canAdd = validCode(code) && /^[0-9]{4,10}$/.test(num.trim()) && name.trim().length > 0 && name.trim().length <= 120;
  return <section className="billing-screen">
    <div className="screen-heading"><div><h2>الحسابات المالية</h2><p className="billing-intro">الحسابات اللي الفلوس بتتحرك فيها (كاش، بنك، بوابة دفع، محافظ). مفيش مسح: الحساب بيتوقف بس، وحركاته القديمة تفضل. المالك بس.</p></div></div>
    {notice && <p role={notice.ok ? 'status' : 'alert'} className="billing-notice">{notice.text}</p>}
    <section className="billing-panel" aria-label="الحسابات">
      <Result resource={resource} reload={reload}>{(r) => <Table label="الحسابات المالية">
        <thead><tr><th scope="col">الكود</th><th scope="col">الاسم</th><th scope="col">النوع</th><th scope="col">الحالة</th><th scope="col" /></tr></thead>
        <tbody>{r.accounts.map((a) => <tr key={a.account_id}><td dir="ltr">{a.number ?? 'غير متاح'}</td><td>{ACCOUNT_LABELS[a.code] ?? a.label}</td><td>{TYPES[a.account_type] ?? 'نوع آخر'}{a.is_cash_type ? ' (حساب نقدي)' : ''}</td><td>{a.active ? 'نشط' : 'غير نشط'}</td><td><button type="button" className="billing-secondary" disabled={busy} onClick={() => void toggle(a)}>{a.active ? 'إيقاف' : 'تشغيل'}</button></td></tr>)}</tbody>
      </Table>}</Result>
    </section>
    <section className="billing-panel" aria-label="إضافة حساب">
      <h3>إضافة حساب</h3>
      <div className="billing-fields">
        <label>الرقم المحاسبي (٤ لـ١٠ أرقام، فريد)<input dir="ltr" inputMode="numeric" value={num} onChange={(e) => setNum(e.target.value)} placeholder="1110" /></label>
        <label>الكود الداخلي (حروف إنجليزي صغيرة وأرقام و_)<input dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} placeholder="vodafone_cash" /></label>
        <label>الاسم<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label>
        <label>النوع<select value={type} onChange={(e) => setType(e.target.value)}>{Object.keys(TYPES).map((k) => <option key={k} value={k}>{TYPES[k]}</option>)}</select></label>
        {type === 'asset' && <label className="billing-check"><input type="checkbox" checked={cashType} onChange={(e) => setCashType(e.target.checked)} />حساب نقدي (بيستقبل ويدفع فلوس: كاش، بنك، بوابة، محفظة)</label>}
      </div>
      {code !== '' && !validCode(code) && <p role="alert" className="billing-notice">الكود حروف إنجليزي صغيرة وأرقام و_ بس.</p>}
      <button type="button" disabled={busy || !canAdd} onClick={() => void create()}>إضافة</button>
    </section>
  </section>;
}
