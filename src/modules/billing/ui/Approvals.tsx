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
import { canReadApprovals, loadApprovals, type ApprovalRow } from './approvals-client';

const OP_LABELS: Record<ApprovalRow['operation_type'], string> = { payroll: 'مرتبة', expense: 'مصروف', credit_note: 'إشعار دائن', refund: 'مرتجع' };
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
        kanban={(r) => ({ title: OP_LABELS[r.operation_type] ?? r.operation_type, date: formatDate(r.created_at.slice(0, 10)), badge: decisionLabel(r), sub: r.reason_text ?? r.reason_code ?? undefined })} />)}
  </section>;
}
