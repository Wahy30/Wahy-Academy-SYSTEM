// Phase G: شاشة الصرف الإعلاني — قايمة المستندات، ومستند واحد بترحيله وتأجيله (مالك بس).
// المبيعات مستثناة في السياسة (contracts/ad-spend-access)، فالصفحة مش متاحة لهم حتى بالرابط المباشر.
import { ActionButton, LOCAL_ACTION } from '../../../web/ui/actions/ActionButton';
import './billing.css';
import { useState } from 'react';
import { errorText, type Me } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { FormNotices } from '../../../web/form';
import { PageHeader, EmptyState, DateField } from '../../../web/ui/components';
import { StatusPill } from '../../../web/ui/status/StatusPill';
import { ListView } from '../../../web/list/ListView';
import { DisabledReason, reasonAttrs } from '../../../web/ui/disabled-reason';
import { Pager, Result, Table } from './parts';
import { Money } from '../../../shared/ui/MoneyView';
import { useToolbar } from '../../../web/shell/ControlPanel';
import { FilterSelect } from '../../../web/control-panel/FilterControls';
import { AD_SPEND_PAGE_SIZES, adSpendDeferReasons, canReadAdSpend, canWriteAdSpend, deferAdSpendEntry, listAdSpendEntries, postAdSpendEntry, readAdSpendEntry, type AdSpendEntryRow, type AdSpendFilter } from './ad-spend-client';
import { ScreenContainer } from '../../../web/ui/ViewContainer';
import { formatDate } from '../../../web/format';
import { LabelSelect } from '../../../web/ui/components';
import { usePanelHistory } from '../../../web/use-panel-history';

const OWNER_ONLY = 'ترحيل الصرف الإعلاني وتأجيله مسموحين للمالك فقط.';
const READ_ONLY = 'القراءة فقط: الترحيل والتأجيل للمالك. كلّم المالك لو فيه مستند محتاج ترحيل.';
const kindLabel: Record<AdSpendEntryRow['kind'], string> = { base: 'أساسي', adjustment: 'تسوية' };
const sourceLabel: Record<AdSpendEntryRow['source'], string> = { api: 'من المنصة', manual: 'يدوي' };
const journalStatus: Record<string, string> = { posted: 'مرحّل', draft: 'مسودة', void: 'ملغى' };
const iso = (d: string) => <bdi dir="ltr">{d}</bdi>;

/** خانة الحالة: الترحيل مكانه هنا، والإجراءات في خانة الإجراءات. */
function PostingState({ row }: { row: AdSpendEntryRow }) {
  // دفعة التوحيد ٢ (7 ديسمبر 2026): الوسم الموحّد بدل `.billing-status` العريان — مترحّل أخضر، ومش مترحّل محايد.
  if (!row.journal_id) return <StatusPill>مش مترحّل</StatusPill>;
  return <><StatusPill tone="success">اترحّل على الدفتر</StatusPill>
    {row.posting_date && <div className="hint">{formatDate(row.posting_date)}{row.posting_reason ? ' (مؤجل)' : ''}</div>}</>;
}

export function AdSpend({ me }: { me: Me }) {
  if (!canReadAdSpend(me)) return <p role="alert">الصفحة مش متاحة لحسابك. لو محتاجها كلّم المالك.</p>;
  const write = canWriteAdSpend(me);
  const [filter, setFilter] = useState<AdSpendFilter>({ posted: 'unposted' });
  const [limit, setLimit] = useState<number>(50);
  const [cursors, setCursors] = useState<string[]>([]);
  // 8 ديسمبر 2026: تفاصيل المستند بانل جوّه الشاشة — بيدخل الهيستوري، والرجوع بيرجّع للقايمة.
  const detail = usePanelHistory<string>();
  const cursor = cursors[cursors.length - 1];
  const list = useResource('ad-spend:' + me.user.id + ':' + JSON.stringify(filter) + ':' + limit + ':' + (cursor ?? ''), (s) => listAdSpendEntries(me, filter, { limit, cursor }, s));
  // الحاوية بتشيل الفلاتر والترقيم (قاعدة أحمد: حاوية واحدة لكل صفحة). الفلاتر هنا نفس الكومبوننتس المشتركة؛
  // لو الصفحة اتفتحت من غير PanelHost (مسار قديم/اختبار) بترسمهم بنفسها في `.billing-fields` — مش نسخة تانية.
  const offset = cursors.length * limit, rows = list.resource.status === 'ready' ? list.resource.data.rows : [];
  const next = list.resource.status === 'ready' ? list.resource.data.next_cursor : null;
  const filters = <>
    <FilterSelect label="الحالة" value={filter.posted ?? ''} allLabel="الكل" options={[{ value: 'unposted', label: 'مش مترحّل' }, { value: 'posted', label: 'مترحّل' }]} onChange={(v) => { setFilter((f) => ({ ...f, posted: v as AdSpendFilter['posted'] })); setCursors([]); }} />
    <DateField label="من يوم" value={filter.from ?? ''} onChange={(d) => { setFilter((f) => ({ ...f, from: d || undefined })); setCursors([]); }} />
    <DateField label="إلى يوم" value={filter.to ?? ''} onChange={(d) => { setFilter((f) => ({ ...f, to: d || undefined })); setCursors([]); }} />
    <FilterSelect label="حجم الصفحة" value={String(limit)} options={AD_SPEND_PAGE_SIZES.map((n) => ({ value: String(n), label: n + ' مستند' }))} onChange={(v) => { setLimit(Number(v)); setCursors([]); }} />
  </>;
  const registered = useToolbar({
    filters,
    pager: list.resource.status === 'ready' ? {
      from: rows.length ? offset + 1 : 0, to: offset + rows.length,
      canPrev: cursors.length > 0, canNext: !!next,
      onPrev: () => { detail.closePanel(); setCursors((c) => c.slice(0, -1)); },
      onNext: () => { if (next) { detail.closePanel(); setCursors((old) => [...old, next]); } },
    } : undefined,
  }, JSON.stringify([filter, limit, cursors, list.resource.status, next, rows.length]));
  if (detail.open) return <AdSpendDetail me={me} id={detail.open} write={write} onBack={() => { detail.closePanel(); list.reload(); }} />;
  return <ScreenContainer className="billing-screen" width="reading">
    <PageHeader><p className="billing-intro">مستندات الصرف على حسابات المنصات: اليوم والحساب والمبلغ بعملته. الترحيل بيسجّل قيد المصروف في الدفتر.</p></PageHeader>
    {!write && <p className="hint" role="note">{READ_ONLY}</p>}
    {!registered && <><div className="billing-fields">{filters}</div><Pager count={cursors.length} next={next} onBack={() => { detail.closePanel(); setCursors((c) => c.slice(0, -1)); }} onNext={() => { if (next) { detail.closePanel(); setCursors((old) => [...old, next]); } }} /></>}
    <Result resource={list.resource} reload={list.reload}>{(p) => p.rows.length === 0 ? <EmptyState message="مفيش مستندات صرف مطابقة." /> : <ListView label="مستندات الصرف الإعلاني" rows={p.rows} rowKey={r=>r.id} tableLayout="plain" tableAdapter={Table} columns={[
        {key:'day',label:'اليوم',headerScope:'col',render:r=><>{formatDate(r.day)}</>},
        {key:'account',label:'الحساب الإعلاني',headerScope:'col',render:r=><>{r.account_label}</>},
        {key:'amount',label:'المبلغ',headerScope:'col',render:r=><><Money amount={r.amount} currency={r.currency} />{r.kind==='base'&&r.amount===0&&<small className="hint" data-zero-spend>صفر متسجل</small>}</>},
        {key:'kind',label:'النوع',headerScope:'col',render:r=><>{kindLabel[r.kind]}</>},
        {key:'source',label:'المصدر',headerScope:'col',render:r=><>{sourceLabel[r.source]}</>},
        {key:'status',label:'الحالة',headerScope:'col',render:r=><><PostingState row={r} /></>},
        {key:'action',label:'إجراءات',headerScope:'col',render:r=><><ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label={<>فتح المستند</>} onClick={() => detail.openPanel(r.id)} /></>}
      ]}/>}</Result>
    <p className="billing-table-note">الترحيل والتأجيل للمالك. التصحيح بيتم بمستند تسوية جديد، مش بتعديل مستند مرحّل.</p>
    {!write && <DisabledReason id="ad-spend-read-only">{OWNER_ONLY}</DisabledReason>}
    <span {...reasonAttrs(write ? null : OWNER_ONLY, 'ad-spend-read-only')} />
  </ScreenContainer>;
}

function AdSpendDetail({ me, id, write, onBack }: { me: Me; id: string; write: boolean; onBack: () => void }) {
  const detail = useResource(id, (s) => readAdSpendEntry(me, id, s));
  const reasons = useResource(write ? 'ad-spend-reasons' : null, (s) => adSpendDeferReasons(me, s));
  const [reason, setReason] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const signal = () => new AbortController().signal;
  const codes = reasons.resource.status === 'ready' ? reasons.resource.data : [];
  const chosen = reason || codes[0]?.code || '';
  async function act(fn: () => Promise<unknown>, done: string) {
    setBusy(true); setNotice(null);
    try { await fn(); setNotice({ ok: true, text: done }); detail.reload(); }
    catch (e) { setNotice({ ok: false, text: errorText(e) }); }
    finally { setBusy(false); }
  }
  return <ScreenContainer className="billing-screen" width="reading">
    <div className="screen-heading"><div><h2>مستند صرف إعلاني</h2><p className="billing-intro">مستند واحد بقيده المحاسبي لو اترحّل.</p></div><ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label={<>رجوع للقايمة</>} onClick={onBack} /></div>
    {notice && <FormNotices items={[{ key: 'notice', tone: 'neutral', role: notice.ok ? 'status' : 'alert', content: notice.text }]} />}
    <Result resource={detail.resource} reload={detail.reload}>{(r) => <>
      <dl className="payroll-facts">
        <div><dt>اليوم</dt><dd>{formatDate(r.day)}</dd></div>
        <div><dt>الحساب الإعلاني</dt><dd>{r.account_label}</dd></div>
        <div><dt>المبلغ</dt><dd><Money amount={r.amount} currency={r.currency} /></dd></div>
        <div><dt>النوع</dt><dd>{kindLabel[r.kind]}</dd></div>
        <div><dt>المصدر</dt><dd>{sourceLabel[r.source]}</dd></div>
        <div><dt>حالة الترحيل</dt><dd><PostingState row={r} /></dd></div>
        <div><dt>القيد المحاسبي</dt><dd>{r.journal ? <><span data-journal-id={r.journal.id}>قيد يوم {formatDate(r.journal.posting_date)}</span><div className="hint">{journalStatus[r.journal.status] ?? 'حالة مش معروفة'} · {r.journal.currency}</div></> : 'مفيش قيد — المستند لسه مش مترحّل.'}</dd></div>
      </dl>
      {write && !r.journal_id && !r.period_locked && <div className="screen-actions">
        <ActionButton shape="legacy" reasonVisible={false} className="primary-action" label="ترحيل" action={{ visible: true, allowed: !(busy) }} onClick={() => void act(() => postAdSpendEntry(me, r.id, signal()), 'اترحّل المستند على الدفتر.')} />
      </div>}
      {write && !r.journal_id && r.period_locked && <>
        <p className="hint" role="note">شهر الصرف مقفول في الحسابات، فالترحيل العادي مش متاح. التأجيل بيرحّل في أول شهر مفتوح وبيحفظ يوم الصرف الأصلي.</p>
        <div className="screen-actions">
          <LabelSelect label="سبب التأجيل" allowEmpty={false} value={chosen} onChange={setReason} disabled={codes.length === 0} options={codes.map((c) => ({key:c.code,label:c.label}))}/>
          <ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label="ترحيل مؤجل" action={{ visible: true, allowed: !(busy || !chosen) }} onClick={() => void act(() => deferAdSpendEntry(me, r.id, chosen, signal()), 'اترحّل المستند ترحيل مؤجل بيوم الصرف الأصلي محفوظ.')} />
          {!chosen && <DisabledReason id="ad-spend-defer-reason">مفيش سبب تأجيل متاح من السيرفر دلوقتي. حمّل الصفحة تاني.</DisabledReason>}
        </div>
      </>}
      {!write && <p className="hint" role="note">{READ_ONLY}</p>}
    </>}</Result>
  </ScreenContainer>;
}
