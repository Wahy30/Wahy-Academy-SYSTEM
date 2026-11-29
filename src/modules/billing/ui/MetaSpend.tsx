import { useState, type FormEvent } from 'react';
import type { MetaConnectionStatus } from '../../../contracts/meta-connection';
import { api } from '../../../web/api';
import { ErrorState, LoadingState } from '../../../web/components';
import { formatDate } from '../../../web/format';
import { useMutation } from '../../../web/useMutation';
import { useResource } from '../../../web/useResource';
import { Money } from './parts';

type SyncStatus = MetaConnectionStatus & {days: {date: string; spend: number}[]};
type Snapshot = {date: string; requested_at: string; spend: number | null};

export function MetaSpend() {
  const [request, setRequest] = useState(0);
  const sync = useResource('meta-spend-sync', async signal => {
    const status = await api<SyncStatus>('GET', '/meta/spend/sync', undefined, signal);
    if (!Array.isArray(status?.days)) throw new Error('Invalid Meta spend status');
    return status;
  });
  const snapshot = useResource(request ? String(request) : null, signal =>
    api<Snapshot>('POST', '/meta/spend/snapshot', {}, signal));
  const data = sync.resource.status === 'ready' ? sync.resource.data : null;
  const enabled = data?.connection_status === 'connected' &&
    !['deployment pending', 'blocked: accounting cutover'].includes(data.pull_status);

  return <section className="billing-panel">
    <header className="billing-panel-heading">
      <h3>الصرف المسحوب من Meta</h3>
      <p>الحساب الدولاري. السحب اليومي يحفظ الصرف عن اليوم المكتمل بتوقيت الحساب الإعلاني.</p>
    </header>
    {sync.resource.status === 'loading' && <LoadingState/>}
    {sync.resource.status === 'error' && <ErrorState message={sync.resource.message} retry={sync.reload}/>}
    {data && <>
      {!enabled && <p>السحب غير متاح حاليًا. راجع حالة ربط Meta في الإعدادات.</p>}
      <div className="screen-actions">
        <button type="button" className="primary-action" disabled={!enabled || snapshot.resource.status === 'loading'}
          onClick={() => setRequest(value => value + 1)}>
          {snapshot.resource.status === 'loading' ? 'جاري السحب…' : 'اسحب الآن'}
        </button>
        <button type="button" className="billing-secondary" onClick={sync.reload}>تحديث السجل اليومي</button>
      </div>
      <p className="hint">صرف اليوم الجاري تقديري حسب أحدث أرقام متاحة من Meta وقد يتأخر تحديثه. يظهر هنا لحين إغلاق اليوم.</p>
      {snapshot.resource.status === 'error' && <ErrorState message="تعذر جلب صرف اليوم الجاري من Meta." retry={snapshot.reload}/>}
      {snapshot.resource.status === 'ready' && <div role="status" className="expense-total">
        <span>صرف اليوم الجاري · {formatDate(snapshot.resource.data.date)}</span>
        {snapshot.resource.data.spend === null ? <span>لا توجد بيانات متاحة لهذا اليوم بعد.</span> :
          <Money amount={snapshot.resource.data.spend} currency="USD"/>}
        <span>وقت الطلب {new Date(snapshot.resource.data.requested_at).toLocaleTimeString('ar-EG', {
          timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit',
        })} بتوقيت القاهرة</span>
      </div>}
      <h4>الأيام المكتملة</h4>
      {data.days.length ? <dl className="expense-values">{data.days.map(day =>
        <div key={day.date}><dt>{formatDate(day.date)}</dt><dd><Money amount={day.spend} currency="USD"/></dd></div>
      )}</dl> : <p>لسه مفيش صرف محفوظ من السحب اليومي.</p>}
    </>}
  </section>;
}

export function AddManualAdAccount({onAdded, reload}: {
  onAdded: (id: string) => void;
  reload: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [id, setId] = useState('');
  const mutation = useMutation();
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const accountId = id.trim().replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x660));
    if (!/^(act_)?[0-9]{1,32}$/.test(accountId)) return;
    const result = await mutation.run(signal => api<{account_id: string}>(
      'POST', '/billing/ad-spend/accounts', {account_id: accountId}, signal,
    ));
    if (result.status === 'success') {
      onAdded(result.data.account_id);
      setOpen(false);
      setId('');
    }
    if (result.status === 'uncertain' || result.status === 'error' && result.code === 'conflict') reload();
  }
  return <div>
    <button type="button" className="billing-secondary" aria-expanded={open} disabled={mutation.pending}
      onClick={() => setOpen(value => !value)}>إضافة حساب إعلاني</button>
    {open && <form onSubmit={save} className="billing-fields">
      <label>معرّف حساب Meta المصري
        <input dir="ltr" inputMode="numeric" maxLength={36} required value={id}
          pattern="(act_)?[0-9٠-٩]{1,32}" onChange={event => setId(event.target.value)} disabled={mutation.pending}/>
      </label>
      <p>العملة جنيه مصري (EGP). تقدر تسجّل الصرف يدويًا بعد حفظ الحساب.</p>
      <button type="submit" className="primary-action" disabled={mutation.pending || mutation.uncertain}>
        {mutation.pending ? 'جاري الحفظ…' : 'حفظ الحساب'}
      </button>
      {mutation.message && <p role="alert">{mutation.message}</p>}
      {mutation.uncertain && <button type="button" className="billing-secondary" onClick={mutation.resetAfterReview}>
        راجعت قائمة الحسابات
      </button>}
    </form>}
  </div>;
}
