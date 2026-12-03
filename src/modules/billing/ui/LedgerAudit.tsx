// Audit view (master plan M25). Owner only: who switched a ledger source, closed or reopened a month (with the reason), or changed an account, and when.
import './billing.css';
import { useState } from 'react';
import { api, type Me } from '../../../web/api';
import { SOURCE_LABELS } from './FinanceSettings';
import { useResource } from '../../../web/useResource';
import { Result, Table } from './parts';
import { canChangePeriodLock } from './ledger-reports-client';

export interface AuditEvent { id: string; at: string; actor: string; actor_name: string | null; entity: string; action: string; source_code: string | null; account_code: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null }
const on = (v: unknown) => (v === 1 || v === true ? 'نشط' : v === 0 || v === false ? 'مقفول' : 'غير محدد'); // قيمة ناقصة ≠ مقفول (رِلي المنسق 2:41:30 م)
const srcName = (e: AuditEvent) => { const code = e.source_code; if (!code) return 'غير محدد'; const label = typeof e.after?.label === 'string' ? e.after.label : typeof e.before?.label === 'string' ? e.before.label : (SOURCE_LABELS[code] ?? code); return `${label} (${code})`; }; // اسم المصدر وقت الحدث من before/after لو متسجل، وإلا قاموس النهارده (رِلي المنسق 2:41:30 م)
const accName = (e: AuditEvent) => { const code = e.account_code; if (!code) return 'غير محدد'; const label = typeof e.after?.label === 'string' ? e.after.label : typeof e.before?.label === 'string' ? e.before.label : null; return label ? `${label} (${code})` : code; };
export function describeEvent(e: AuditEvent): string {
  if (e.entity === 'financial_source_types') return `مصدر «${srcName(e)}»: ${e.action === 'create' ? 'اتسجّل' : e.action === 'deactivate' ? 'اتقفل' : `من ${on(e.before?.active)} إلى ${on(e.after?.active)}`}`;
  if (e.entity === 'period_lock_actions') { const p = String(e.after?.period ?? e.before?.period ?? 'غير محدد'), reason = typeof e.after?.reason === 'string' ? ` · السبب: ${e.after.reason}` : ''; return `${e.action === 'close' ? 'إقفال' : 'فتح'} شهر ${p}${reason}`; }
  if (e.entity === 'ledger_accounts') { const a = e.action === 'create' ? 'اتضاف' : e.action === 'update' ? 'اتعدّل' : e.action === 'deactivate' ? 'اتقفل' : 'عملية أخرى'; return `حساب «${accName(e)}»: ${a}`; }
  return 'تغيير في الحسابات';
}
const when = (iso: string) => new Date(iso).toLocaleString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo' });
export function LedgerAudit({ me }: { me: Me }) {
  if (!canChangePeriodLock(me)) return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  const [cursors, setCursors] = useState<string[]>([]), after = cursors.length ? cursors[cursors.length - 1]! : null;
  const { resource, reload } = useResource(['ledger-audit', me.user.id, after ?? ''].join(':'), (s) => api<{ events: AuditEvent[]; next_cursor: string | null }>('GET', '/billing/ledger/audit?limit=50' + (after ? '&after=' + encodeURIComponent(after) : ''), undefined, s));
  return <section className="billing-screen">
    <div className="screen-heading"><div><h2>سجل التغييرات المحاسبية</h2><p className="billing-intro">مين غيّر إيه وإمتى: تشغيل وإيقاف مصادر الدفتر، وقفل وفتح الشهر بالسبب، وتعديل الحسابات. للقراءة بس والمالك بس.</p></div></div>
    <section className="billing-panel" aria-label="السجل">
      <Result resource={resource} reload={reload}>{(r) => <>
        {r.events.length === 0 ? <p className="billing-notice" role="status">مفيش تغييرات مسجلة.</p> : <Table label="سجل التغييرات">
          <thead><tr><th scope="col">الوقت (القاهرة)</th><th scope="col">مين</th><th scope="col">إيه اللي حصل</th></tr></thead>
          <tbody>{r.events.map((e) => <tr key={e.id}><td>{when(e.at)}</td><td>{e.actor_name ?? e.actor}</td><td>{describeEvent(e)}</td></tr>)}</tbody>
        </Table>}
        <div className="billing-pager"><button type="button" className="billing-secondary" disabled={cursors.length === 0} onClick={() => setCursors(cursors.slice(0, -1))}>السابقة</button><button type="button" className="billing-secondary" disabled={!r.next_cursor} onClick={() => setCursors([...cursors, r.next_cursor!])}>التالية</button></div>
      </>}</Result>
    </section>
  </section>;
}
