// الإرسال لشريحة: شرائح من فلاتر ثابتة ← معاينة بالعدد وأسباب الاستبعاد ← موافقة (إدارة/مالك) ← إرسال بدفعات.
import { ActionButton, LOCAL_ACTION } from '../../../web/ui/actions/ActionButton';
import { useRef, useState, type FormEvent } from 'react';
import { DisabledReason, reasonAttrs } from '../../../web/ui/disabled-reason';
import { api, type Me } from '../../../web/api';
import { can } from '../../../web/access';
import { useResource } from '../../../web/useResource';
import { EmptyState, ErrorState, LabelSelect, LoadingState, PageHeader, StatusBadge, ltrIsolate } from '../../../web/ui/components';
import { ListView } from '../../../web/list/ListView';
import { formatInstant } from '../../../web/format';
import { loadLabels, type Label } from '../../../web/labels';
import { useConfirm } from '../../../web/ui/dialog';
import { blockText, templateLabel, useAct, type Template, items } from './shared';
import './conversations.css';
import { RefreshButton } from '../../../web/ui/actions/RefreshButton';
import { TextArea, TextField } from '../../../web/form';
import { usePanelHistory } from '../../../web/use-panel-history';
import { LinkButton } from '../../../web/ui/actions';
// مقياس 7 ديسمبر: مسودة محايد · اتوافق تيل · بتتبعت أصفر · خلصت أخضر · اتلغت أحمر.
const BROADCAST_TONES: Record<string, 'neutral' | 'info' | 'warning' | 'success' | 'danger'> = { draft: 'neutral', approved: 'info', sending: 'warning', done: 'success', cancelled: 'danger' };

interface Filter { key: string; label: string; params: string[] }
interface Segment { id: string; name: string; filter_key: string; filter_label: string; params: Record<string, unknown>; created_at: string }
interface Preview { total: number; sendable: number; skipped: Record<string, { count: number; label: string }>; truncated: boolean; max: number }
interface Broadcast { id: string; segment_name: string; template_step_key: string | null; template_category: string | null; body: string | null; status: string; recipients_count: number; sent_count: number; skipped_count: number; failed_count: number; created_at: string; updated_at: string }
interface Detail extends Broadcast { preview: Preview | null; breakdown: { status: string; skip_reason: string | null; n: number; label: string | null }[] }
const STATUS: Record<string, string> = { draft: 'مسودة', approved: 'اتوافق عليها', sending: 'بتتبعت', done: 'خلصت', cancelled: 'اتلغت' };
const R_STATUS: Record<string, string> = { queued: 'مستني', sent: 'اتبعت', skipped: 'اتستبعد', failed: 'فشلت' };

export function Broadcasts({ me }: { me: Me }) {
  const { ask, node: confirmNode } = useConfirm();
  const segs = useResource<{ filters: Filter[]; items: Segment[] }>('segments', s => api('GET', '/conversations/segments', undefined, s));
  const list = useResource<{ items: Broadcast[] }>('broadcasts', s => api('GET', '/conversations/broadcasts', undefined, s));
  const templates = useResource<{ items: Template[] }>('templates', s => api('GET', '/conversations/templates', undefined, s));
  const stages = useResource<Label[]>('labels:stages', s => loadLabels('stages', s));
  const reloadAll = () => { segs.reload(); list.reload(); };
  const { act, busy, Feedback } = useAct(reloadAll);
  const approver = can(me, 'broadcasts.approve');
  const [name, setName] = useState(''), [filter, setFilter] = useState(''), [days, setDays] = useState('14'), [stage, setStage] = useState('');
  const [segment, setSegment] = useState(''), [tpl, setTpl] = useState(''), [text, setText] = useState(''), [preview, setPreview] = useState<Preview | null>(null), [open, setOpen] = useState<string | null>(null);
  // 8 ديسمبر 2026: صندوق المعاينة بيدخل الهيستوري، فالرجوع بيقفله بدل ما يطلّع من الشاشة.
  const previewStep = usePanelHistory<string>(() => setPreview(null));
  const clearPreview = () => { previewStep.closePanel(); setPreview(null); };
  const filters = segs.resource.status === 'ready' ? segs.resource.data.filters ?? [] : [];
  const tplList = templates.resource.status === 'ready' ? items(templates.resource.data).filter(t => t.provider_name) : [];
  const f = filters.find(x => x.key === filter);
  const message = () => tpl ? { template_id: tpl } : { text: text.trim() };
  async function createSegment(e: FormEvent) {
    e.preventDefault(); if (!f) return;
    const params = f.params.includes('stage_key') ? { stage_key: stage } : { days: Number(days) };
    if (await act('POST', '/conversations/segments', { name: name.trim(), filter_key: filter, params }, 'اتعملت الشريحة.')) setName('');
  }
  async function doPreview() {
    setPreview(null);
    const r = await act<Preview>('POST', '/conversations/segments/' + encodeURIComponent(segment) + '/preview', message(), 'دي المعاينة.');
    if (r) { setPreview(r); previewStep.openPanel('preview'); }
  }
  async function createBroadcast() {
    if (await act('POST', '/conversations/broadcasts', { segment_id: segment, ...message() }, 'اتعملت مسودة إرسال. محتاجة موافقة الإدارة أو المالك.')) { setPreview(null); setText(''); setTpl(''); }
  }
  const msgReady = tpl !== '' || text.trim().length > 0;
  // B8-11: أول شرط ناقص بس، بسبب واحد وخطوة واحدة.
  const segmentReason = !name.trim() ? 'اكتب اسم الشريحة.' : !f ? 'اختار الفلتر.' : null;
  const sendReason = !segment ? 'اختار الشريحة.' : !msgReady ? 'اكتب الرسالة أو اختار قالب.' : null;
  // سبب «حفظ كمسودة» بعد ما الشريحة والرسالة يبقوا جاهزين: المعاينة لسه ناقصة. سطر ظاهر بـid مستقل.
  const draftReason = sendReason ?? (preview ? null : 'اعمل معاينة الأول، وبعدها احفظ كمسودة.');
  // B8-11 (حالة 1): كل مانع هنا بيانات ناقصة → الزرار شغال والضغط بيودّي على أول خانة ناقصة (أو زرار المعاينة).
  const segFormRef = useRef<HTMLFormElement | null>(null);
  function focusSegment() { const root = segFormRef.current; if (!root) return; const el = [...root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select')].find((x) => !x.disabled && !x.value); (el ?? root.querySelector<HTMLElement>('input, select'))?.focus(); }
  function focusSend() { const id = !segment ? 'broadcast-segment' : !msgReady ? (tpl ? 'broadcast-template' : 'broadcast-text') : 'broadcast-preview'; document.getElementById(id)?.focus(); }
  return <section className="conversations" dir="rtl">{confirmNode}
    <PageHeader><p className="hint">كل مستلم بيتفحص بنفس قواعد الإرسال: طلب عدم التواصل، نافذة الرد، ومنع القوالب التسويقية لأرقام أمريكا. الإرسال بيبدأ بعد الموافقة بس.</p></PageHeader>
    <section className="card"><h3>الشرائح</h3>
      {segs.resource.status === 'loading' && <LoadingState />}{segs.resource.status === 'error' && <ErrorState code={segs.resource.code} read network={segs.resource.network} retry={segs.reload} />}
      {segs.resource.status === 'ready' && (items(segs.resource.data).length === 0 ? <EmptyState message="مفيش شرائح لسه." /> :
        <ul className="convo-list">{items(segs.resource.data).map(s => <li key={s.id}><b>{s.name}</b> · {s.filter_label}{typeof s.params.stage_key === 'string' && stages.resource.status === 'ready' && `: ${stages.resource.data.find(l => l.key === s.params.stage_key)?.label ?? s.params.stage_key}`}
          {approver && <ActionButton shape="legacy" reasonVisible={false} className="link" label="حذف" action={{ visible: true, allowed: !(busy) }} onClick={async () => { if (await ask({ title: 'حذف الشريحة؟', body: s.name, confirmLabel: 'حذف' })) void act('DELETE', '/conversations/segments/' + encodeURIComponent(s.id), {}, 'اتحذفت الشريحة.'); }} />}</li>)}</ul>)}
      <form ref={segFormRef} noValidate className="convo-send" onSubmit={(e) => { if (!f || !name.trim()) { e.preventDefault(); focusSegment(); return; } void createSegment(e); }}>
        <TextField label="اسم الشريحة" value={name} maxLength={80} required disabled={busy} reason={busy ? 'جاري الحفظ — استنى لحد ما يخلص.' : null} onChange={setName} />
        <LabelSelect label="الفلتر" value={filter} required disabled={busy} onChange={setFilter} options={filters.map(x => ({key:x.key,label:x.label}))} />
        {f?.params.includes('days') && <TextField label={'عدد الأيام' + (days.trim() ? ` (${days.trim()})` : '')} dir="ltr" type="number" min={1} max={365} value={days} required disabled={busy} reason={busy ? 'جاري الحفظ — استنى لحد ما يخلص.' : null} onChange={setDays} />}
        {f?.params.includes('stage_key') && <LabelSelect label="المرحلة" value={stage} required disabled={busy} onChange={setStage} options={stages.resource.status === 'ready' ? stages.resource.data.map(l => ({key:l.key,label:l.label})) : []} />}
        {/* B8-11: أول شرط ناقص بس. */}
        {segmentReason && <DisabledReason id="segment-reason">{segmentReason}</DisabledReason>}
        <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} type="submit" onClick={(e) => { if (!f || !name.trim()) { e.preventDefault(); focusSegment(); } }} {...reasonAttrs(segmentReason, 'segment-reason')} label={<>حفظ الشريحة</>} />
      </form>
    </section>

    <section className="card"><h3>إضافة إرسال</h3>
      <div className="convo-send">
        <LabelSelect label="الشريحة" id="broadcast-segment" value={segment} disabled={busy} onChange={v => { setSegment(v); clearPreview(); }} options={segs.resource.status === 'ready' ? items(segs.resource.data).map(s => ({key:s.id,label:s.name})) : []} />
        <LabelSelect label="قالب" id="broadcast-template" emptyLabel="رسالة حرة (للي نافذة الرد بتاعتهم مفتوحة بس)" value={tpl} disabled={busy} onChange={v => { setTpl(v); setPreview(null); }} options={tplList.map(t => ({key:t.id,label:templateLabel(t, stages.resource.status === 'ready' ? stages.resource.data : null)}))} />
        {!tpl && <TextArea label="الرسالة" id="broadcast-text" rows={3} maxLength={1024} value={text} disabled={busy} onChange={(v) => { setText(v); clearPreview(); }} />}
        {sendReason && <DisabledReason id="send-reason">{sendReason}</DisabledReason>}
        {draftReason && draftReason !== sendReason && <DisabledReason id="draft-reason">{draftReason}</DisabledReason>}
        <div className="screen-actions"><ActionButton shape="legacy" reasonVisible={false} label="معاينة" action={{ visible: true, allowed: !(busy) }} onClick={() => { if (!segment || !msgReady) { focusSend(); return; } void doPreview(); }} />
          <ActionButton shape="legacy" reasonVisible={false} className="primary-action" label="حفظ كمسودة" action={{ visible: true, allowed: !(busy) }} onClick={() => { if (draftReason) { focusSend(); return; } void createBroadcast(); }} /></div>
      </div>
      {previewStep.open && preview && <PreviewBox p={preview} />}
    </section>

    <section className="card"><h3>الإرسالات</h3>
      {list.resource.status === 'loading' && <LoadingState />}{list.resource.status === 'error' && <ErrorState code={list.resource.code} read network={list.resource.network} retry={list.reload} />}
      {list.resource.status === 'ready' && (items(list.resource.data).length === 0 ? <EmptyState message="مفيش إرسالات لسه." /> :
        <ListView label="الإرسالات" rows={items(list.resource.data)} rowKey={b=>b.id} tableLayout="responsive" columns={[
          {key:'segment',label:'الشريحة',render:b=>b.segment_name},
          {key:'message',label:'الرسالة',render:b=>b.template_step_key ? `قالب ${b.template_step_key}` : <bdi dir="auto">{(b.body ?? '').slice(0, 60)}</bdi>},
          {key:'status',label:'الحالة',render:b=><StatusBadge tone={BROADCAST_TONES[b.status]}>{STATUS[b.status] ?? 'مش معروف'}</StatusBadge>},
          {key:'result',label:'اتبعت / اتستبعد / فشل',mobileLabel:'النتيجة',render:b=><>{ltrIsolate(`${b.sent_count} / ${b.skipped_count} / ${b.failed_count}`)} من {ltrIsolate(b.recipients_count)}</>},
          {key:'created',label:'تاريخ الإنشاء',render:b=>formatInstant(b.created_at)},
          {key:'action',label:'',mobileLabel:null,render:b=><LinkButton type="button" onClick={()=>setOpen(open===b.id?null:b.id)}>{open===b.id?'قفل':'تفاصيل'}</LinkButton>}
        ]}/>)}
      {open && <BroadcastDetail key={open} id={open} approver={approver} act={act} busy={busy} />}
    </section>
    <Feedback />
  </section>;
}

function PreviewBox({ p }: { p: Preview }) {
  const skipped = Object.entries(p.skipped);
  return <div className="convo-preview" role="status"><p>{p.total===0?'الشريحة دي فاضية: مفيش حد يتبعتله.':p.sendable===0?`مفيش حد هيتبعتله من ${ltrIsolate(p.total)}.`:`${ltrIsolate(p.sendable)} هيتبعتلهم من ${ltrIsolate(p.total)}.`}{p.truncated && ` (الشريحة أكبر من ${ltrIsolate(p.max)}، هنعرض أول ${ltrIsolate(p.max)} بس)`}</p>
    {skipped.length > 0 && <ul>{skipped.map(([k, v]) => <li key={k}>{v.label || blockText(k)}: {v.count}</li>)}</ul>}</div>;
}

function BroadcastDetail({ id, approver, act, busy }: { id: string; approver: boolean; act: ReturnType<typeof useAct>['act']; busy: boolean }) {
  const { ask, node: confirmNode } = useConfirm();
  const { resource, reload } = useResource<Detail>('broadcast:' + id, s => api('GET', '/conversations/broadcasts/' + encodeURIComponent(id), undefined, s));
  if (resource.status === 'loading') return <LoadingState />;
  if (resource.status === 'error') return <ErrorState message={resource.message} retry={reload} />;
  if (resource.status !== 'ready') return null;
  const b = resource.data, url = '/conversations/broadcasts/' + encodeURIComponent(id);
  return <div className="convo-detail">{confirmNode}
    {b.preview && <PreviewBox p={b.preview} />}
    {b.breakdown.length > 0 && <ul>{b.breakdown.map((r, i) => <li key={i}>{R_STATUS[r.status] ?? 'مش معروف'}{r.label && ` · ${r.label}`}: {r.n}</li>)}</ul>}
    {approver && <div className="screen-actions">
      {b.status === 'draft' && <ActionButton shape="legacy" reasonVisible={false} className="primary-action" label="موافقة وإرسال" action={{ visible: true, allowed: !(busy) }} onClick={async () => { if (await ask({ title: 'الموافقة وبدء الإرسال؟', body: b.segment_name, confirmLabel: 'موافقة وإرسال' })) void act('POST', url + '/approve', { expected_updated_at: b.updated_at }, 'اتوافق عليها. الإرسال بيمشي بدفعات.').then(reload); }} />}
      {(b.status === 'draft' || b.status === 'approved' || b.status === 'sending') && <ActionButton shape="legacy" reasonVisible={false} className="link" label="إلغاء" action={{ visible: true, allowed: !(busy) }} onClick={() => void act('POST', url + '/cancel', {}, 'اتلغى الإرسال.').then(reload)} />}
      <RefreshButton onClick={reload} /></div>}
  </div>;
}
