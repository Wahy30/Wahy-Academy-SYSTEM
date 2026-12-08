import { Panel } from '../../../web/ui/Panel';
import './billing.css';
import { useState } from 'react';
import type { Me } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { EmptyState } from '../../../web/ui/components';
import { formatDate } from '../../../web/format';
import type { Family } from '../../families/ui/client';
import { inFamilyScope } from '../../families/ui/client';
import { canCreateRequest, canRequest, requests } from './client';
import { PaymentForm } from './PaymentForm';
import { Pager, Result, Table, requestTone, statusLabels } from './parts';
import { Money } from '../../../shared/ui/MoneyView';
import { StatusPill } from '../../../web/ui/status/StatusPill';
import { ListView } from '../../../web/list/ListView';
import { ActionButton, LinkButton } from '../../../web/ui/actions';

export function FamilyPaymentRequest({ me, family }: { me: Me; family: Family }) {
  if (me.user.role !== 'sales' || !canRequest(me) || !inFamilyScope(me, family) || family.anonymized_at || family.merged_into_id || family.deleted_at) return null;
  return <SalesRequest key={me.user.id + ':' + family.id} me={me} family={family} />;
}

function SalesRequest({ me, family }: { me: Me; family: Family }) {
  const [open, setOpen] = useState(false), [history, setHistory] = useState(false), [cursors, setCursors] = useState<string[]>([]);
  const list = useResource(history ? JSON.stringify(cursors) : null, (s) => requests(me, s, cursors.at(-1), undefined, family.id, true));
  const rows = (p: { rows: { id: string; paid_at: string; amount: number; currency: 'USD' | 'EGP'; status: string }[]; next_cursor: string | null }) => (
    <>
      {p.rows.length ? (
        <ListView label="طلباتي لهذه الأسرة" rows={p.rows} rowKey={(r) => r.id} tableLayout="plain" tableAdapter={Table} columns={[
          { key: 'paid_at', label: 'تاريخ الطلب', headerScope: 'col', render: (r) => <>{formatDate(r.paid_at)}</> },
          { key: 'amount', label: 'المبلغ المرسل', headerScope: 'col', render: (r) => <Money amount={r.amount} currency={r.currency} /> },
          { key: 'status', label: 'الحالة', headerScope: 'col', render: (r) => <StatusPill tone={requestTone(r.status)}>{statusLabels[r.status] ?? 'مش متاحة'}</StatusPill> }]} />
      ) : <EmptyState message="مفيش طلبات سجلتها للأسرة دي." />}
      <Pager count={cursors.length} next={p.next_cursor} onBack={() => setCursors((c) => c.slice(0, -1))} onNext={(c) => setCursors((old) => [...old, c])} />
    </>
  );

  // قرار الأب ٧ ديسمبر ٢٠٢٦ (١:٣٦): الدور اللي مش قادر يبعت طلب ميشوفش كارت بيوصف الطلب ويوعد بحاجة
  // ويدّيله زرار تاني. بيشوف اللي هو بيعمله فعلًا — طلباته — تحت عنوان بيقول كده، مش عنوان إجراء ممنوع عليه.
  if (!canCreateRequest(me)) {
    return (
      <Panel variant="billing" className="billing-screen">
        <h3>طلبات الدفع اللي بعتها</h3>
        <LinkButton type="button" aria-expanded={history} onClick={() => setHistory((v) => !v)}>طلباتي لهذه الأسرة</LinkButton>
        {history && <Result resource={list.resource} reload={list.reload}>{rows}</Result>}
      </Panel>
    );
  }

  return (
    <Panel variant="billing" className="billing-screen">
      <h3>طلب تسجيل دفعة</h3>
      <p className="hint">سجل مبلغ وصل من الأسرة للمراجعة. مفيش وصول للفواتير أو الإيرادات من حساب المبيعات.</p>
      {open
        ? <PaymentForm me={me} mode="request" fixedFamily={family} onClose={() => setOpen(false)} onSaved={list.reload} />
        : <ActionButton shape="legacy" reasonVisible={false} className="primary-action" label={<>طلب تسجيل دفعة</>} onClick={() => setOpen(true)} />}
      <LinkButton type="button" aria-expanded={history} onClick={() => setHistory((v) => !v)}>طلباتي لهذه الأسرة</LinkButton>
      {history && <Result resource={list.resource} reload={list.reload}>{rows}</Result>}
    </Panel>
  );
}
