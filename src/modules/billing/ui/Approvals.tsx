// شاشة «الموافقات» (قرار 3 و4 — 6 ديسمبر 2026): سجل مين اعتمد إيه وإمتى وبإيه سبب وبأي سعر صرف،
// بالليست الموحد وشريط التحكم بتاع نمط أودو. قراءة بس — القرار نفسه بيتاخد جوه مسار العملية.
import './billing.css';
import { useState } from 'react';
import type { Me } from '../../../web/api';
import { formatDate } from '../../../web/format';
import { useResource, LIST_STALE_MS } from '../../../web/useResource';
import { ListView, useDefaultView, type ListColumn } from '../../../web/list/ListView';
import { useToolbar } from '../../../web/shell/ControlPanel';
import { EmptyState, ErrorState, LoadingState } from '../../../web/components';
import { Money, UnavailableInline } from './parts';
import { canReadApprovals, loadApprovals, parseSummary, type ApprovalRow } from './approvals-client';

const OP_LABELS: Record<ApprovalRow['operation_type'], string> = { payroll: 'مرتبة', expense: 'مصروف', credit_note: 'إشعار دائن', refund: 'مرتجع', invoice: 'فاتورة' };
const FIELD_LABELS: Record<string, string> = { amount: 'المبلغ', currency: 'العملة', category_code: 'التصنيف', period_start: 'بداية الفترة', period_end: 'نهاية الفترة', teacher_id: 'المدرس', expense_date: 'تاريخ المصروف', payee_label: 'المستفيد', description: 'الوصف', receipt_ref: 'مرجع الإيصال', invoice_id: 'الفاتورة', reason_code: 'سبب الإشعار' };
const shown = (v: unknown) => v === null || v === undefined || v === '' ? 'فاضي' : String(v);
/** ملخص التغيير: لو نسخة أولى بنعرض الحقول، ولو معدّلة بنعرض الفرق عن النسخة اللي قبلها (قبل ← بعد). */
function SummaryView({ row }: { row: ApprovalRow }) {
  const s = parseSummary(row.summary_json);
  if (!s) return <UnavailableInline />;
  if (s.first_version) return <span>مسودة جديدة: {Object.entries(s.facts).filter(([k]) => FIELD_LABELS[k] && k !== 'teacher_id' && k !== 'invoice_id').map(([k, v]) => `${FIELD_LABELS[k]}: ${shown(v)}`).join(' · ')}</span>;
  if (s.changes.length === 0) return <span>معدّلة بدون فرق ظاهر في الحقول</span>;
  return <span>{s.changes.map((c) => `${FIELD_LABELS[c.field] ?? c.field}: ${shown(c.before)} ← ${shown(c.after)}`).join(' · ')}</span>;
}
const actorText = (a: string | null) => a ? a.replace(/^user:/, '') : null;
const decisionLabel = (r: ApprovalRow) => r.decision === 'approved' ? 'معتمد' : r.decision === 'rejected' ? 'مرفوض' : (r.required_role === 'owner' ? 'في انتظار المالك' : 'في انتظار الإدارة');

export function Approvals({ me }: { me: Me }) {
  if (!canReadApprovals(me)) return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  const defaultView = useDefaultView();
  const [viewOverride, setViewOverride] = useState<'list' | 'kanban' | null>(null);
  const view = viewOverride ?? defaultView;
  useToolbar({ view: { mode: view, available: ['list', 'kanban'], onChange: (m) => setViewOverride(m === 'form' ? 'list' : m) } }, 'approvals:' + view);
  const { resource, reload } = useResource(['approvals', me.user.id].join(':'), (s) => loadApprovals(me, s), LIST_STALE_MS);

  const columns: ListColumn<ApprovalRow>[] = [
    { key: 'operation', label: 'العملية', render: (r) => OP_LABELS[r.operation_type] ?? r.operation_type },
    { key: 'amount', label: 'المبلغ', align: 'end', render: (r) => <Money amount={r.amount_minor} currency={r.currency} /> },
    { key: 'egp', label: 'مكافئ الجنيه', align: 'end', render: (r) => <Money amount={r.amount_egp_minor} currency="EGP" /> },
    { key: 'limit', label: 'حد المالك', align: 'end', render: (r) => <Money amount={r.limit_egp_minor} currency="EGP" /> },
    { key: 'required', label: 'الاعتماد المطلوب', render: (r) => r.required_role === 'owner' ? 'المالك' : 'الإدارة' },
    { key: 'summary', label: 'ملخص التغيير', render: (r) => <SummaryView row={r} /> },
    { key: 'requested', label: 'طلب الاعتماد', render: (r) => actorText(r.requested_by) ? <bdi dir="ltr">{actorText(r.requested_by)}</bdi> : <UnavailableInline /> },
    { key: 'prepared', label: 'جهّزها', render: (r) => actorText(r.prepared_by) ? <bdi dir="ltr">{actorText(r.prepared_by)}</bdi> : <UnavailableInline /> },
    { key: 'decision', label: 'القرار', render: (r) => decisionLabel(r) },
    { key: 'decided_by', label: 'المعتمد', render: (r) => actorText(r.decided_by) ? <bdi dir="ltr">{actorText(r.decided_by)}</bdi> : <UnavailableInline /> },
    { key: 'reason', label: 'السبب', render: (r) => r.reason_text ?? r.reason_code ?? <UnavailableInline /> },
    { key: 'created', label: 'التاريخ', render: (r) => formatDate(r.created_at.slice(0, 10)) },
  ];
  return <section className="billing-screen">
    <div className="screen-heading"><div><h2>الموافقات</h2>
      <p className="billing-intro">كل عملية مالية عدّت على بوابة الاعتماد: مبلغها ومكافئها بالجنيه بسعر الصرف المثبّت، حد المالك وقتها، مين جهّزها، ومين اعتمدها وبإيه سبب. الإدارة بتعتمد تحت الحد بسبب مكتوب، وفوق الحد للمالك بس.</p>
    </div></div>
    {resource.status === 'loading' && <LoadingState />}
    {resource.status === 'error' && <ErrorState message={resource.message} retry={reload} />}
    {resource.status === 'ready' && (resource.data.length === 0
      ? <EmptyState message="مفيش طلبات موافقة مسجلة لسه." />
      : <ListView label="الموافقات" rows={resource.data} rowKey={(r) => r.request_id} columns={columns} view={view} numbered
        kanban={(r) => ({ title: OP_LABELS[r.operation_type] ?? r.operation_type, date: formatDate(r.created_at.slice(0, 10)), badge: decisionLabel(r), sub: parseSummary(r.summary_json)?.changes.map((c) => `${FIELD_LABELS[c.field] ?? c.field}: ${shown(c.before)} ← ${shown(c.after)}`).join(' · ') || r.reason_text || r.reason_code || undefined })} />)}
  </section>;
}
