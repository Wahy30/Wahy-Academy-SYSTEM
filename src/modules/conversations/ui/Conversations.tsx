// المحادثات: «مستني رد» + المحادثة + الإرسال الفردي (بنفس حارس السيرفر) + مسودات المساعد واقتراح الأولوية.
import { Panel } from '../../../web/ui/Panel';
import { ActionButton, LOCAL_ACTION } from '../../../web/ui/actions/ActionButton';
import { TextArea } from '../../../web/form';
import { useState, type FormEvent } from 'react';
import { api, type Me } from '../../../web/api';
import { can } from '../../../web/access';
import { useResource } from '../../../web/useResource';
import { usePanelHistory } from '../../../web/use-panel-history';
import { EmptyState, ErrorState, LoadingState, NameText, PageHeader, StatusBadge } from '../../../web/ui/components';
import { ListView } from '../../../web/list/ListView';
import { formatInstant } from '../../../web/format';
import { loadLabels, type Label } from '../../../web/labels';
import { blockText, CATEGORY_LABELS, MESSAGE_STATUS, templateLabel, useAct, type Template, items } from './shared';
import './conversations.css';
import { RefreshButton } from '../../../web/ui/actions/RefreshButton';
import { LabelSelect } from '../../../web/ui/components';
import { LinkButton } from '../../../web/ui/actions';

interface InboxItem { family_id: string; parent_name: string | null; awaiting_since: string | null; escalated_at: string | null; window_24h_until: string | null; last_client_msg_at: string | null; last_body: string | null; last_direction: string | null; waiting_work_minutes: number | null }
interface Inbox { sla_minutes: number; items: InboxItem[] }
const isLate=(i:InboxItem,sla:number)=>i.waiting_work_minutes!==null&&i.waiting_work_minutes>=sla;
interface Message { id: string; direction: 'in' | 'out'; body: string | null; category: string | null; status: string; error_code: string | null; at: string; broadcast_id: string | null; template_id: string | null }
interface Thread {
  family: { id: string; updated_at: string; parent_name: string | null; contact_opt_out: boolean; priority: string | null; priority_suggested: string | null; priority_suggested_reason: string | null };
  phone: string | null; window: { window_24h_until: string | null; window_72h_until: string | null; awaiting_since: string | null } | null;
  window_open: boolean; sending_enabled: boolean; text_block: string | null; us_number: boolean; messages: Message[];
}
interface Draft { id: string; kind: string; body: string | null; status: 'pending' | 'ready' | 'failed' }
interface AssistantStatus { enabled: boolean; available: boolean; neurons_today: number; daily_limit: number }
const PRIORITY: Record<string, string> = { hot: 'ساخن', warm: 'متوسط', cold: 'بارد' };

export function Conversations({ me, onOpenFamily }: { me: Me; onOpenFamily?: (id: string) => void }) {
  const [view, setView] = useState<'awaiting' | 'all'>('awaiting');
  // 8 ديسمبر 2026: بانل المحادثة بيغطي الشاشة — بيدخل الهيستوري، والرجوع بيقفله ويرجّع للقايمة.
  const thread = usePanelHistory<string>(() => { reload(); });
  const { resource, reload } = useResource<Inbox>('inbox:' + view, s => api('GET', '/conversations?view=' + view, undefined, s));
  return <section className="conversations" dir="rtl">
    <PageHeader><p className="hint">الرسايل الجاية من respond.io. «مستني رد» محسوب بساعات الشغل بتوقيت القاهرة.</p></PageHeader>
    <div className="screen-actions">
      <ActionButton shape="legacy" reasonVisible={false} className={view === 'awaiting' ? 'wahy-selected' : 'link'} ariaPressed={view === 'awaiting'} label="مستني رد" action={LOCAL_ACTION} onClick={() => setView('awaiting')} />
      <ActionButton shape="legacy" reasonVisible={false} ariaPressed={view === 'all'} className={view === 'all' ? 'wahy-selected' : 'link'} onClick={() => setView('all')} label={<>كل المحادثات</>} />
      <RefreshButton onClick={reload} target="القايمة" />
    </div>
    {resource.status === 'loading' && <LoadingState />}
    {resource.status === 'error' && <ErrorState message={resource.message} retry={reload} />}
    {resource.status === 'ready' && (items(resource.data).length === 0 ? <EmptyState message={view === 'awaiting' ? 'مفيش حد مستني رد.' : 'مفيش محادثات لسه.'} /> :
      <ListView label="المحادثات" rows={items(resource.data)} rowKey={i=>i.family_id} tableLayout="responsive" tableRowClassName={i=>isLate(i,resource.data.sla_minutes)?'convo-late':undefined} columns={[
        {key:'parent',label:'ولي الأمر',render:i=><><NameText>{i.parent_name}</NameText>{i.escalated_at && <> <StatusBadge tone="danger">اتصعّد</StatusBadge></>}</>},
        {key:'last',label:'آخر رسالة',render:i=><bdi dir="auto">{i.last_body ?? 'رسالة ميديا'}</bdi>},
        {key:'waiting',label:'مستني من',render:i=><>{i.waiting_work_minutes == null ? 'مش متاح' : `${i.waiting_work_minutes} دقيقة شغل`}{isLate(i,resource.data.sla_minutes) && <> <StatusBadge tone="warning">متأخر</StatusBadge></>}</>},
        {key:'window',label:'نافذة الرد',render:i=>i.window_24h_until ? formatInstant(i.window_24h_until) : 'مقفول'},
        {key:'action',label:'',mobileLabel:null,render:i=><LinkButton type="button" onClick={()=>thread.openPanel(i.family_id)}>فتح</LinkButton>}
      ]}/>)}
    {thread.open && <ThreadView key={thread.open} me={me} familyId={thread.open} onClose={() => thread.closePanel()} onOpenFamily={onOpenFamily} />}
  </section>;
}

export function ThreadView({ me, familyId, onClose, onOpenFamily }: { me: Me; familyId: string; onClose: () => void; onOpenFamily?: (id: string) => void }) {
  const { resource, reload } = useResource<Thread>('thread:' + familyId, s => api('GET', '/conversations/' + encodeURIComponent(familyId), undefined, s));
  const templates = useResource<{ items: Template[] }>('templates', s => api('GET', '/conversations/templates', undefined, s));
  const stageLabels = useResource<Label[]>('labels:stages', s => loadLabels('stages', s));
  const drafts = useResource<{ items: Draft[] }>('drafts:' + familyId, s => api('GET', '/assistant/families/' + encodeURIComponent(familyId) + '/drafts', undefined, s));
  const ai = useResource<AssistantStatus>('assistant-status', s => api('GET', '/assistant/status', undefined, s));
  const refresh = () => { reload(); drafts.reload(); };
  const { act, busy, Feedback } = useAct(refresh);
  const [text, setText] = useState(''), [tpl, setTpl] = useState(''), [usedDraft, setUsedDraft] = useState<string | null>(null);
  const writable = can(me, 'families.write');
  if (resource.status === 'loading') return <Panel><LoadingState /></Panel>;
  if (resource.status === 'error') return <Panel><ErrorState message={resource.message} retry={reload} /></Panel>;
  if (resource.status !== 'ready') return null;
  const t = resource.data, base = '/conversations/' + encodeURIComponent(familyId);
  const tplList = templates.resource.status === 'ready' ? items(templates.resource.data) : [];
  const chosen = tplList.find(x => x.id === tpl);
  const usBlocked = !!chosen && chosen.category === 'marketing' && t.us_number && !t.window_open;
  const canSendText = t.sending_enabled && !t.text_block && text.trim().length > 0;
  async function send(e: FormEvent) {
    e.preventDefault(); if (busy) return;
    const body = tpl ? { template_id: tpl } : { text: text.trim() };
    const r = await act('POST', base + '/messages', body, 'الرسالة في طابور الإرسال.');
    if (r) { setText(''); setTpl(''); if (usedDraft) { void api('POST', '/assistant/drafts/' + encodeURIComponent(usedDraft) + '/close', { status: 'used' }).catch(() => null); setUsedDraft(null); drafts.reload(); } }
  }
  const aiOn = ai.resource.status === 'ready' && ai.resource.data.enabled;
  const draftList = drafts.resource.status === 'ready' ? items(drafts.resource.data) : [];
  return <Panel className="convo-thread" aria-labelledby="thread-h">
    <div className="screen-heading"><div><h3 id="thread-h"><NameText>{t.family.parent_name}</NameText></h3>
      {t.phone && <bdi dir="ltr" className="hint">{t.phone}</bdi>} {t.family.contact_opt_out && <StatusBadge tone="neutral">عدم التواصل</StatusBadge>}
      <p className="hint">{t.window_open ? `نافذة الرد مفتوحة لحد ${formatInstant(t.window?.window_72h_until && t.window.window_72h_until > (t.window.window_24h_until ?? '') ? t.window.window_72h_until : t.window?.window_24h_until)}` : 'نافذة الرد مقفولة: قوالب بس.'}{t.us_number && ' · رقم أمريكي: ممنوع القوالب التسويقية برّا نافذة الرد.'}</p></div>
      <div className="screen-actions">{onOpenFamily && <LinkButton type="button" onClick={() => onOpenFamily(familyId)}>فتح بطاقة الأسرة</LinkButton>}<RefreshButton onClick={refresh} target="المحادثة" /><LinkButton type="button" onClick={onClose}>قفل</LinkButton></div></div>

    {(t.family.priority_suggested || (writable && aiOn)) && <div className="convo-priority">
      {t.family.priority&&<span>الأولوية الحالية: {PRIORITY[t.family.priority] ?? t.family.priority}</span>}
      {t.family.priority_suggested && <><span> · المساعد بيقترح: <b>{PRIORITY[t.family.priority_suggested] ?? t.family.priority_suggested}</b>{t.family.priority_suggested_reason && ` (${t.family.priority_suggested_reason})`}</span>
        {writable && <><ActionButton shape="legacy" reasonVisible={false} className="link" label="اعتماد" action={{ visible: true, allowed: !(busy) }} onClick={() => void act('POST', '/families/' + encodeURIComponent(familyId) + '/priority-suggestion', { decision: 'accept', expected_updated_at: t.family.updated_at }, 'اتغيرت الأولوية.')} />
          <ActionButton shape="legacy" reasonVisible={false} className="link" label="تجاهل" action={{ visible: true, allowed: !(busy) }} onClick={() => void act('POST', '/families/' + encodeURIComponent(familyId) + '/priority-suggestion', { decision: 'dismiss', expected_updated_at: t.family.updated_at }, 'اتجاهل الاقتراح.')} /></>}</>}
      {writable && aiOn && <ActionButton shape="legacy" reasonVisible={false} className="link" label="اطلب اقتراح أولوية" action={{ visible: true, allowed: !(busy) }} onClick={() => void act('POST', '/assistant/families/' + encodeURIComponent(familyId) + '/priority', {}, 'اتطلب اقتراح أولوية. حدّث بعد شوية.')} />}
    </div>}

    <ol className="convo-messages">{(t.messages ?? []).length === 0 && <EmptyState as="li" message="مفيش رسايل." />}
      {(t.messages ?? []).map(m => <li key={m.id} className={m.direction === 'in' ? 'in' : 'out'}>
        <bdi dir="auto">{m.body ?? 'مرفق بدون نص'}</bdi>
        <small>{formatInstant(m.at)}{m.direction === 'out' && ` · ${MESSAGE_STATUS[m.status] ?? 'مش معروف'}`}{m.category && ` · ${CATEGORY_LABELS[m.category] ?? m.category}`}{m.broadcast_id && ' · إرسال لشريحة'}{m.error_code && ` · ${blockText(m.error_code)}`}</small>
      </li>)}</ol>

    {writable && <>
      {!t.sending_enabled && <p className="hint">الإرسال مقفول لحد ما المالك يربط respond.io ويفعّل الإرسال من الإعدادات.</p>}
      <form noValidate className="convo-send" onSubmit={send}>
        <LabelSelect label="قالب" emptyLabel="رسالة حرة" value={tpl} disabled={busy} onChange={setTpl} options={tplList.map(x => ({key:x.id,label:templateLabel(x, stageLabels.resource.status === 'ready' ? stageLabels.resource.data : null)+(!x.provider_name ? ' (مش مربوط)' : ''),disabled:!x.provider_name}))}/>
        {tpl ? <p className="hint"><bdi dir="auto">{chosen?.body}</bdi></p> : <TextArea label="الرسالة" value={text} maxLength={4000} rows={3} disabled={busy} reason={busy ? 'جاري الإرسال — استنى لحد ما يخلص.' : null} onChange={setText} />}
        {!tpl && t.text_block && <p className="hint" role="note">ممنوع رسالة حرة: {blockText(t.text_block)}</p>}
        {usBlocked && <p className="hint" role="note">{blockText('us_marketing_block')}</p>}
        <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy || !t.sending_enabled || (tpl ? usBlocked || t.family.contact_opt_out : !canSendText)) }} type="submit" label={<>إرسال</>} />
      </form>
      {aiOn && <div className="convo-drafts"><h4>مسودات المساعد</h4><p className="hint">المساعد بيكتب مسودة بس. مفيش حاجة بتتبعت إلا لما تراجعها وتضغط إرسال.</p>
        <ActionButton shape="legacy" reasonVisible={false} className="link" label="اكتبلي مسودة متابعة" action={{ visible: true, allowed: !(busy) }} onClick={() => void act('POST', '/assistant/families/' + encodeURIComponent(familyId) + '/drafts', {}, 'اتطلبت مسودة. حدّث بعد شوية.')} />
        {draftList.map(d => <div key={d.id} className="sales-row"><div>{d.status === 'pending' ? <span className="hint">بتتكتب…</span> : d.status === 'failed' ? <span className="hint">المساعد معرفش يكتب مسودة.</span> : <bdi dir="auto">{d.body}</bdi>}</div>
          <div className="screen-actions">{d.status === 'ready' && d.body && <LinkButton type="button" disabled={busy} onClick={() => { setTpl(''); setText(d.body ?? ''); setUsedDraft(d.id); }}>استخدمها</LinkButton>}
            {d.status !== 'pending' && <ActionButton shape="legacy" reasonVisible={false} className="link" label="شيلها" action={{ visible: true, allowed: !(busy) }} onClick={() => void act('POST', '/assistant/drafts/' + encodeURIComponent(d.id) + '/close', { status: 'dismissed' }, 'اتشالت المسودة.')} />}</div></div>)}
      </div>}
    </>}
    <Feedback />
  </Panel>;
}
