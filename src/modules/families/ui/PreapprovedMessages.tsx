// الرسايل المعتمدة مسبقًا (preapproved_map): بتتطابق مع إعلانات فيسبوك/واتساب قبل ما الأسرة تتعمل.
// القراءة لكل من عنده families.read، والكتابة settings.manage (نفس بوابة الراوت على السيرفر).
import { Panel } from '../../../web/ui/Panel';
import { ActionButton } from '../../../web/ui/actions/ActionButton';
import { useState, type FormEvent } from 'react';
import { api } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { useMutation } from '../../../web/useMutation';
import { EmptyState, ErrorState, LoadingState } from '../../../web/ui/components';
import { ResumeAfterReview } from '../../../web/ui/actions/ResumeAfterReview';
import { TextField } from '../../../web/form/TextField';
import { TextArea } from '../../../web/form/TextArea';
import { usePanelHistory } from '../../../web/use-panel-history';
import { LinkButton } from '../../../web/ui/actions';

export interface Preapproved { id: string; message_text: string; campaign_id: string | null; ad_id: string | null; active: number; updated_at: string }

function useWrite(reload: () => void) {
  const mutation = useMutation(), [notice, setNotice] = useState<string | null>(null);
  const write = async <T,>(method: string, url: string, payload: unknown, ok: string): Promise<T | null> => {
    setNotice(null);
    const r = await mutation.run(signal => api<T>(method, url, payload, signal));
    if (r.status === 'success') { setNotice(ok); reload(); return r.data; }
    if (r.status === 'error' && r.code === 'conflict') reload();
    return null;
  };
  const busy = mutation.pending || mutation.uncertain;
  const Feedback = () => <>
    {notice && <p role="status" className="note">{notice}</p>}
    {mutation.message && <p role="alert" className="error">{mutation.message}</p>}
    {mutation.uncertain && <ResumeAfterReview kind="retry" onResume={() => { mutation.resetAfterReview(); setNotice(null); reload(); }}/>}
  </>;
  return { write, busy, Feedback };
}

export function PreapprovedMessages() {
  const { resource, reload } = useResource<{ messages: Preapproved[] }>('preapproved-messages', s => api('GET', '/preapproved-messages', undefined, s));
  const { write, busy, Feedback } = useWrite(reload);
  const [msg, setMsg] = useState(''), [campaign, setCampaign] = useState(''), [ad, setAd] = useState('');
  // 8 ديسمبر 2026: محرر الصف بيدخل الهيستوري، فالرجوع بيقفله بدل ما يطلّع الموظف من الشاشة.
  const edit = usePanelHistory<string>();
  const [eMsg, setEMsg] = useState(''), [eCampaign, setECampaign] = useState(''), [eAd, setEAd] = useState('');
  const list = resource.status === 'ready' && Array.isArray(resource.data.messages) ? resource.data.messages : [];
  async function create(e: FormEvent) {
    e.preventDefault();
    if (await write('POST', '/preapproved-messages', { message_text: msg.trim(), campaign_id: campaign.trim(), ad_id: ad.trim() }, 'اتضافت الرسالة المعتمدة.')) { setMsg(''); setCampaign(''); setAd(''); }
  }
  function openEdit(m: Preapproved) { edit.openPanel(m.id); setEMsg(m.message_text); setECampaign(m.campaign_id ?? ''); setEAd(m.ad_id ?? ''); }
  async function saveEdit(e: FormEvent, m: Preapproved) {
    e.preventDefault();
    const done = await write('PATCH', '/preapproved-messages/' + encodeURIComponent(m.id),
      { message_text: eMsg.trim(), campaign_id: eCampaign.trim(), ad_id: eAd.trim(), expected_updated_at: m.updated_at }, 'اتحفظت الرسالة المعتمدة.');
    if (done) edit.closePanel();
  }
  return <Panel aria-labelledby="pre-h"><h3 id="pre-h">الرسايل المعتمدة مسبقًا</h3>
    <p className="hint">النص اللي بيتطابق مع رسالة الإعلان قبل إنشاء الأسرة. المطابقة على النص نفسه، فلازم يبقى مطابق للإعلان بالحرف.</p>
    {resource.status === 'loading' && <LoadingState />}{resource.status === 'error' && <ErrorState message={resource.message} retry={reload} />}
    {resource.status === 'ready' && (list.length === 0 ? <EmptyState message="مفيش رسايل معتمدة لسه." /> :
      <ul className="convo-list">{list.map(m => <li key={m.id}>
        <bdi dir="auto">{m.message_text}</bdi>{!m.active && ' · مقفولة'}
        <div className="hint">الحملة: {m.campaign_id ? <bdi dir="ltr">{m.campaign_id}</bdi> : 'بدون'} · الإعلان: {m.ad_id ? <bdi dir="ltr">{m.ad_id}</bdi> : 'بدون'}</div>
        <LinkButton type="button" disabled={busy} onClick={() => (edit.open === m.id ? edit.closePanel() : openEdit(m))}>{edit.open === m.id ? 'إلغاء التعديل' : 'تعديل'}</LinkButton>
        <LinkButton type="button" disabled={busy} onClick={() => void write('PATCH', '/preapproved-messages/' + encodeURIComponent(m.id), { active: !m.active, expected_updated_at: m.updated_at }, 'اتحفظت الحالة.')}>{m.active ? 'قفل' : 'تفعيل'}</LinkButton>
        {edit.open === m.id && <form noValidate className="convo-send" onSubmit={e => void saveEdit(e, m)}>
          <TextArea label="النص" rows={2} maxLength={500} value={eMsg} required disabled={busy} onChange={setEMsg} />
          <TextField label="معرّف الحملة" dir="ltr" value={eCampaign} maxLength={64} disabled={busy} onChange={setECampaign} />
          <TextField label="معرّف الإعلان" dir="ltr" value={eAd} maxLength={64} disabled={busy} onChange={setEAd} />
          <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} type="submit" label={<>حفظ التعديل</>} />
        </form>}
      </li>)}</ul>)}
    <form noValidate className="convo-send" onSubmit={create}>
      <TextArea label="النص" rows={2} maxLength={500} value={msg} required disabled={busy} onChange={setMsg} />
      <TextField label="معرّف الحملة" dir="ltr" value={campaign} maxLength={64} disabled={busy} onChange={setCampaign} />
      <TextField label="معرّف الإعلان" dir="ltr" value={ad} maxLength={64} disabled={busy} onChange={setAd} />
      <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} type="submit" label={<>إضافة رسالة معتمدة</>} />
    </form>
    <Feedback />
  </Panel>;
}
