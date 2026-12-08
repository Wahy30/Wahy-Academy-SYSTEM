import { Panel } from '../../../web/ui/Panel';
import { useState, type FormEvent } from 'react';
import { META_SPEND_MAX_DAYS, validMetaSpendPeriod, type MetaConnectionStatus, type MetaSpendPeriod } from '../../../contracts/meta-connection';
import { api } from '../../../web/api';
import { EmptyState, ErrorState, LoadingState, ltrIsolate } from '../../../web/ui/components';
import { WRITE_FAIL_STEPS } from '../../../shared/error-text';
import { DateField } from '../../../web/ui/components';
import { formatDate } from '../../../web/format';
import { useMutation } from '../../../web/useMutation';
import { useResource } from '../../../web/useResource';
import { useToolbar } from '../../../web/shell/ControlPanel';
import { Money } from '../../../shared/ui/MoneyView';
import { RefreshButton } from '../../../web/ui/actions/RefreshButton';
import { ResumeAfterReview } from '../../../web/ui/actions/ResumeAfterReview';
import { TextField } from '../../../web/form';
import { usePanelHistory } from '../../../web/use-panel-history';
import { ActionButton } from '../../../web/ui/actions';

type SyncStatus = MetaConnectionStatus & {days: {date: string; spend: number}[]};
type Snapshot = {date: string; requested_at: string; spend: number | null};

function MetaPeriodReport({connected}: {connected: boolean}) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [filters, setFilters] = useState<{from: string; to: string} | null>(null);
  const query = filters ? new URLSearchParams(filters).toString() : null;
  const report = useResource(connected ? query : null, signal =>
    api<MetaSpendPeriod>('GET', '/meta/spend/period?' + query, undefined, signal));
  const data = report.resource.status === 'ready' ? report.resource.data : null;
  const busy = report.resource.status === 'loading';
  const invalid = !!from && !!to && !validMetaSpendPeriod(from, to);

  function run() {
    if (!connected || busy || !validMetaSpendPeriod(from, to)) return;
    if (filters?.from === from && filters.to === to) report.reload();
    else setFilters({from, to});
  }
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); run(); }
  // سطر الفلتر في مكانه الواحد (شريط التحكم) زي باقي الشاشات؛ والزرار بقى type="button" لأنه بقى برة الـ<form>.
  // Enter في خانة التاريخ لسه بيبعت: الهاندلر راكب على سطر الفلتر نفسه، فهو بيتنقل مع الشريط ويشتغل في الحالتين.
  const filtersUi = <div className="inline-form" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } }}>
      <DateField label="من تاريخ" required value={from} onChange={setFrom}/>
      <DateField label="إلى تاريخ" required value={to} min={from || undefined} onChange={setTo}/>
      <ActionButton shape="legacy" reasonVisible={false} className="primary-action" action={{ visible: true, allowed: !(!connected || busy || invalid || !from || !to) }} label={<>
        {busy ? 'جارٍ جلب التقرير…' : 'عرض تقرير Meta'}
      </>} onClick={run} />
    </div>;
  const inPanel = useToolbar({ filters: filtersUi }, JSON.stringify([from, to, connected, busy, invalid]));

  return <section aria-label="تقرير صرف Meta">
    <h4>صرف Meta خلال فترة</h4>
    {inPanel ? null : <form noValidate onSubmit={submit}>{filtersUi}</form>}
    <p className="hint">التاريخين محسوبين ضمن الفترة بتوقيت الحساب الإعلاني. الحد الأقصى {META_SPEND_MAX_DAYS} يوم.</p>
    {invalid && <p role="alert">اختار فترة صحيحة بحد أقصى {META_SPEND_MAX_DAYS} يوم.</p>}
    {report.resource.status === 'error' && (report.resource.code === 'validation'
      ? <p role="alert">راجع التواريخ. نهاية الفترة لازم تكون في يوم الحساب الحالي أو قبله.</p>
      : <ErrorState message="تقرير الفترة ما وصلش من Meta. راجع حالة ربط Meta في الإعدادات وجرّب تاني." retry={report.reload}/>)}
    {data && <>
      <div className="expense-total" role="status">
        <span>{formatDate(data.from, '') && formatDate(data.to, '') ? <>الإنفاق المتاح من {ltrIsolate(formatDate(data.from))} إلى {ltrIsolate(formatDate(data.to))}</> : 'الإنفاق المتاح'}</span>
        {data.total_minor === null ? <span>Meta ما رجّعتش أرقام صرف للفترة دي.</span> :
          <Money amount={data.total_minor} currency="USD"/>}
      </div>
      {data.requested_to && data.requested_to > data.to && <p className="note" role="status">
        اخترت {formatDate(data.requested_to)}. حساب Meta لسه في يوم {formatDate(data.to)}، فالتقرير لحد اليوم ده.
      </p>}
      {data.to === data.account_today && <p className="hint">الفترة تشمل اليوم الجاري. رقمه تقديري وقابل للتحديث.</p>}
      {data.days.some(day => day.spend === null) && <p className="hint">الأيام اللي Meta ما رجّعتش لها بيانات تظهر «مش متاح».</p>}
      <dl className="expense-values">{data.days.map(day =>
        <div key={day.date}><dt>{formatDate(day.date)}</dt><dd>{day.spend === null ? 'مش متاح' :
          <Money amount={day.spend} currency="USD"/>}</dd></div>
      )}</dl>
    </>}
  </section>;
}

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

  return <Panel variant="billing" >
    <header className="billing-panel-heading">
      <h3>الصرف المسحوب من Meta</h3>
      <p>الحساب الدولاري. السحب اليومي يحفظ الصرف عن اليوم المكتمل بتوقيت الحساب الإعلاني.</p>
    </header>
    {sync.resource.status === 'loading' && <LoadingState/>}
    {sync.resource.status === 'error' && <ErrorState code={sync.resource.code} read network={sync.resource.network} retry={sync.reload}/>}
    {data && <>
      {!enabled && <p>السحب مش متاح حاليًا. راجع حالة ربط Meta في الإعدادات.</p>}
      <div className="screen-actions">
        <ActionButton shape="legacy" reasonVisible={false} className="primary-action" action={{ visible: true, allowed: !(!enabled || snapshot.resource.status === 'loading') }} label={<>
          {snapshot.resource.status === 'loading' ? 'جارٍ السحب…' : 'اسحب الآن'}
        </>} onClick={() => setRequest(value => value + 1)} />
        <RefreshButton onClick={sync.reload} target="السجل اليومي" variant="secondary" />
      </div>
      <p className="hint">صرف اليوم الجاري تقديري حسب أحدث أرقام متاحة من Meta وقد يتأخر تحديثه. يظهر هنا لحين إغلاق اليوم.</p>
      {snapshot.resource.status === 'error' && <ErrorState message="صرف النهارده ما وصلش من Meta. راجع حالة ربط Meta في الإعدادات وجرّب بعد شوية." retry={snapshot.reload}/>}
      {snapshot.resource.status === 'ready' && <div role="status" className="expense-total">
        <span>صرف اليوم الجاري · {formatDate(snapshot.resource.data.date)}</span>
        {snapshot.resource.data.spend === null ? <EmptyState as="span" className="" message={`مفيش بيانات متاحة لهذا اليوم بعد.`} /> :
          <Money amount={snapshot.resource.data.spend} currency="USD"/>}
        <span>وقت الطلب {new Date(snapshot.resource.data.requested_at).toLocaleTimeString('ar-EG', {
          timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit',
        })} بتوقيت القاهرة</span>
      </div>}
      <MetaPeriodReport connected={data.connection_status === 'connected'}/>
      <h4>الأيام المكتملة</h4>
      {data.days.length ? <dl className="expense-values">{data.days.map(day =>
        <div key={day.date}><dt>{formatDate(day.date)}</dt><dd><Money amount={day.spend} currency="USD"/></dd></div>
      )}</dl> : <EmptyState className="" message={`لسه مفيش صرف محفوظ من السحب اليومي.`} />}
    </>}
  </Panel>;
}

export function AddManualAdAccount({onAdded, reload}: {
  onAdded: (id: string) => void;
  reload: () => void;
}) {
  // 8 ديسمبر 2026: فورم إضافة الحساب الإعلاني بيدخل الهيستوري، فالرجوع بيقفله بدل ما يطلّع من الشاشة.
  const addForm = usePanelHistory<string>(), open = addForm.open !== null;
  const [id, setId] = useState('');
  const mutation = useMutation();
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const accountId = id.trim().replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x660));
    if (!/^(act_)?[0-9]{8,32}$/.test(accountId)) return;
    const result = await mutation.run(signal => api<{account_id: string}>(
      'POST', '/billing/ad-spend/accounts', {account_id: accountId}, signal,
    ));
    if (result.status === 'success') {
      onAdded(result.data.account_id);
      addForm.closePanel();
      setId('');
    }
    if (result.status === 'uncertain' || result.status === 'error' && result.code === 'conflict') reload();
  }
  return <div>
    <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(mutation.pending) }} className="billing-secondary" aria-expanded={open} onClick={() => (open ? addForm.closePanel() : addForm.openPanel('add'))} label={<>إضافة حساب إعلاني</>} />
    {open && <form noValidate onSubmit={save} className="billing-fields">
      <TextField label="معرّف حساب Meta المصري" dir="ltr" inputMode="numeric" maxLength={36} required pattern="(act_)?[0-9٠-٩]{8,32}"
        value={id} onChange={setId} disabled={mutation.pending} reason={mutation.pending?'جاري التسجيل — استنى لحد ما يخلص.':null} />
      <p>العملة جنيه مصري (EGP). تقدر تسجّل الصرف يدويًا بعد حفظ الحساب.</p>
      <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(mutation.pending || mutation.uncertain) }} type="submit" className="primary-action" label={<>
        {mutation.pending ? 'جارٍ الحفظ…' : 'حفظ الحساب'}
      </>} />
      {mutation.message && <ErrorState cause={mutation.message} fixSteps={WRITE_FAIL_STEPS} />}
      {mutation.uncertain && <ResumeAfterReview kind="retry" detail="قائمة الحسابات" onResume={mutation.resetAfterReview}/>}
    </form>}
  </div>;
}
