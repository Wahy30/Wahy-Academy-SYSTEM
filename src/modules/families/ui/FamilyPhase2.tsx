// على كارت الأسرة: موافقات آراء الأهالي وطلبات الترشيح (المرحلة 2).
import { Panel, ActionButton, LOCAL_ACTION, useConfirm, DateField, EmptyState, ErrorState, LoadingState, StatusBadge, LabelSelect, LinkButton } from '../../../web/ui';
import { useState, type FormEvent } from 'react';
import { api, type Me } from '../../../web/api';
import { can, permissionScope } from '../../../web/access';
import { useResource } from '../../../web/useResource';
import { cairoInputToUtc, formatInstant } from '../../../web/format';
import { consentFields } from './consent-fields';
import { useAct, items } from '../../conversations/ui/shared';
import { ThreadView } from '../../conversations/ui/Conversations';
import { CheckField, FormErrorSummary, TextField, useValidatedForm } from '../../../web/form';
import { TextArea } from '../../../web/form';
import { usePanelHistory } from '../../../web/use-panel-history';

// مقياس 7 ديسمبر: مستني أصفر · رشّح حد أخضر · رفض أحمر.
const OUTCOME_TONES: Record<string, 'warning' | 'success' | 'danger'> = { pending: 'warning', referred: 'success', declined: 'danger' };

interface Consent { id: string; scope: string; includes_child_media: number; consent_given_at: string; method: string; evidence_ref: string | null; content_ref: string | null; withdrawn_at: string | null }
interface Ask { id: string; trigger: string; asked_at: string; outcome: 'pending' | 'referred' | 'declined'; updated_at: string }
const SCOPE: Record<string, string> = { ads: 'الإعلانات', website: 'الموقع', social: 'السوشيال' };
const METHOD: Record<string, string> = { whatsapp: 'رسالة واتساب', call: 'مكالمة', form: 'فورم' };
const OUTCOME: Record<Ask['outcome'], string> = { pending: 'مستني', referred: 'رشّح حد', declined: 'رفض' };
const TRIGGER: Record<string, string> = { good_progress: 'تقرير تقدم كويس', surah_completed: 'ختم سورة', manual: 'يدوي' };

export function FamilyPhase2({ me, familyId, closed }: { me: Me; familyId: string; closed: boolean }) {
  return <>{can(me, 'families.read') && !closed && <FamilyConversation me={me} familyId={familyId} />}{can(me, 'consents.read') && <Consents me={me} familyId={familyId} closed={closed} />}{can(me, 'families.read') && <ReferralAsks me={me} familyId={familyId} closed={closed} />}</>;
}

function FamilyConversation({ me, familyId }: { me: Me; familyId: string }) {
  // 8 ديسمبر 2026: المحادثة بتحل محل الكارت — بقت مدخل هيستوري، والرجوع بيرجّع للكارت.
  const thread = usePanelHistory<string>();
  return <Panel><h3>المحادثة والمساعد الذكي</h3>
    {thread.open ? <ThreadView me={me} familyId={familyId} onClose={() => thread.closePanel()} />
      : <><p className="hint">الرسايل، والإرسال، ومسودات المساعد واقتراح الأولوية.</p><LinkButton type="button" onClick={() => thread.openPanel('thread')}>فتح المحادثة</LinkButton></>}
  </Panel>;
}

function Consents({ me, familyId, closed }: { me: Me; familyId: string; closed: boolean }) {
  const base = '/families/' + encodeURIComponent(familyId) + '/consents';
  const { resource, reload } = useResource<{ items: Consent[] }>('consents:' + familyId, s => api('GET', base, undefined, s));
  const { act, busy, Feedback } = useAct(reload);
  const recorder = can(me, 'consents.record') && !closed, full = permissionScope(me, 'consents.read') === 'all';
  const { ask, node: confirmNode } = useConfirm();
  const [scope, setScope] = useState('ads'), [method, setMethod] = useState('whatsapp'), [given, setGiven] = useState(''), [evidence, setEvidence] = useState(''), [content, setContent] = useState(''), [media, setMedia] = useState(false);
  // الخانات موصوفة في `consent-fields.ts`؛ الشاشة بتربط وبتبعت بس.
  const consentForm = useValidatedForm(consentFields(Object.keys(SCOPE), Object.keys(METHOD)), { scope, method, given, evidence, content }, async (v) => {
    const at = cairoInputToUtc(v.given); if (!at) return;
    if (await act('POST', base, { scope: v.scope, method: v.method, consent_given_at: at, evidence_ref: v.evidence.trim(), content_ref: v.content.trim() || null, includes_child_media: media }, 'اتسجلت الموافقة.')) { setEvidence(''); setContent(''); setGiven(''); setMedia(false); consentForm.reset(); }
  });
  return <Panel><h3>موافقات آراء الأهالي</h3>{confirmNode}
    <p className="hint">الرأي ممنوع يتعلم «متاح» لنطاق من غير موافقة سارية عليه. السحب بيوقف الاستخدام من تاريخه. صور أو صوت الطفل محتاجين موافقة صريحة لوحدهم.</p>
    {resource.status === 'loading' && <LoadingState />}{resource.status === 'error' && <ErrorState message={resource.message} retry={reload} />}
    {resource.status === 'ready' && (items(resource.data).length === 0 ? <EmptyState message="مفيش موافقات مسجلة." /> :
      <ul className="convo-list">{items(resource.data).map(c => <li key={c.id}><b>{SCOPE[c.scope] ?? 'مش معروف'}</b> · {METHOD[c.method] ?? 'مش معروف'} · {formatInstant(c.consent_given_at)} {c.withdrawn_at ? <StatusBadge tone="danger">اتسحبت {formatInstant(c.withdrawn_at)}</StatusBadge> : <StatusBadge tone="success">سارية</StatusBadge>}{c.includes_child_media ? ' · تشمل صور/صوت الطفل' : ''}
        {full && c.evidence_ref && <div className="hint">الدليل: <bdi dir="auto">{c.evidence_ref}</bdi></div>}{c.content_ref && <div><bdi dir="auto">{c.content_ref}</bdi></div>}
        {recorder && !c.withdrawn_at && <ActionButton shape="legacy" reasonVisible={false} className="link" label="سحب الموافقة" action={{ visible: true, allowed: !(busy) }} onClick={async () => { if (await ask({ title: 'تسجيل سحب الموافقة؟', confirmLabel: 'تسجيل السحب' })) void act('POST', base + '/' + encodeURIComponent(c.id) + '/withdraw', {}, 'اتسجل السحب.'); }} />}</li>)}</ul>)}
    {recorder && <form noValidate className="convo-send" onSubmit={consentForm.onSubmit}>
      <FormErrorSummary {...consentForm.summary} />
      <LabelSelect label="النطاق" allowEmpty={false} value={scope} disabled={busy} onChange={setScope} options={Object.entries(SCOPE).map(([k, l]) => ({key:k,label:l}))} id={consentForm.field('scope').id} message={consentForm.field('scope').message} invalid={consentForm.field('scope').invalid}/>
      <LabelSelect label="طريقة الموافقة" allowEmpty={false} value={method} disabled={busy} onChange={setMethod} options={Object.entries(METHOD).map(([k, l]) => ({key:k,label:l}))} id={consentForm.field('method').id} message={consentForm.field('method').message} invalid={consentForm.field('method').invalid}/>
      <label>تاريخ الموافقة (القاهرة)<DateField bare withTime label="تاريخ الموافقة (القاهرة)" value={given} required disabled={busy} onChange={setGiven} id={consentForm.field('given').id} error={consentForm.field('given').error} invalid={consentForm.field('given').invalid} /></label>
      <TextField label="الدليل (رابط الرسالة أو ملاحظة)" value={evidence} maxLength={500} disabled={busy} reason={busy ? 'جاري الحفظ — استنى لحد ما يخلص.' : null} onChange={setEvidence} {...consentForm.field('evidence')} />
      <TextArea label="الرأي نفسه (نص أو رابط)" rows={2} maxLength={2000} value={content} disabled={busy} reason={busy ? 'جاري الحفظ — استنى لحد ما يخلص.' : null} onChange={setContent} {...consentForm.field('content')} />
      <CheckField ariaLabel="ولي الأمر وافق صراحةً على صور/صوت الطفل" label="ولي الأمر وافق صراحةً على صور/صوت الطفل" checked={media} disabled={busy} reason={busy ? 'جاري الحفظ — استنى لحد ما يخلص.' : null} onChange={setMedia} />
      <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} type="submit" label={<>تسجيل موافقة</>} />
    </form>}
    <Feedback />
  </Panel>;
}

function ReferralAsks({ me, familyId, closed }: { me: Me; familyId: string; closed: boolean }) {
  const base = '/families/' + encodeURIComponent(familyId) + '/referral-asks';
  const { resource, reload } = useResource<{ items: Ask[]; allowed_now: boolean }>('referral-asks:' + familyId, s => api('GET', base, undefined, s));
  const { act, busy, Feedback } = useAct(reload);
  const writable = can(me, 'families.write') && !closed;
  return <Panel><h3>طلبات الترشيح</h3>
    {resource.status === 'loading' && <LoadingState />}{resource.status === 'error' && <ErrorState message={resource.message} retry={reload} />}
    {resource.status === 'ready' && <>
      {items(resource.data).length === 0 ? <EmptyState message="ماطلبناش ترشيح من الأسرة دي." /> :
        <ul className="convo-list">{items(resource.data).map(a => <li key={a.id}>{formatInstant(a.asked_at)} · {TRIGGER[a.trigger] ?? 'مش معروف'} · <StatusBadge tone={OUTCOME_TONES[a.outcome]}>{OUTCOME[a.outcome]}</StatusBadge>
          {writable && a.outcome === 'pending' && <><ActionButton shape="legacy" reasonVisible={false} className="link" label="رشّح" action={{ visible: true, allowed: !(busy) }} onClick={() => void act('PATCH', base + '/' + encodeURIComponent(a.id), { outcome: 'referred', expected_updated_at: a.updated_at }, 'اتسجل.')} />
            <ActionButton shape="legacy" reasonVisible={false} className="link" label="رفض" action={{ visible: true, allowed: !(busy) }} onClick={() => void act('PATCH', base + '/' + encodeURIComponent(a.id), { outcome: 'declined', expected_updated_at: a.updated_at }, 'اتسجل.')} /></>}</li>)}</ul>}
      {writable && (resource.data.allowed_now
        ? <ActionButton shape="legacy" reasonVisible={false} className="link" label="سجّل إننا طلبنا ترشيح" action={{ visible: true, allowed: !(busy) }} onClick={() => void act('POST', base, {}, 'اتسجل طلب الترشيح.')} />
        : <p className="hint">مينفعش نطلب ترشيح دلوقتي (طلبنا قريب، أو الأسرة طالبة عدم التواصل).</p>)}
    </>}
    <Feedback />
  </Panel>;
}
