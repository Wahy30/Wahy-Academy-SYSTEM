// قوالب الرسايل (الإدارة/المالك): الفئة بتحدد الحارس — التسويقي ممنوع لأرقام أمريكا برّا نافذة الـ24 ساعة.
import { useState, type FormEvent } from 'react';
import { api } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { EmptyState, ErrorState, LoadingState } from '../../../web/components';
import { CATEGORY_LABELS, templateLabel, useAct, type Template, items } from './shared';
import { loadLabels, type Label } from '../../../web/labels';

export function Templates() {
  const { resource, reload } = useResource<{ items: Template[] }>('templates-all', s => api('GET', '/conversations/templates?all=1', undefined, s));
  const stages = useResource<Label[]>('labels:stages', s => loadLabels('stages', s));
  const stageLabels = stages.resource.status === 'ready' ? stages.resource.data : null;
  const { act, busy, Feedback } = useAct(reload);
  const [step, setStep] = useState(''), [category, setCategory] = useState('utility'), [provider, setProvider] = useState(''), [language, setLanguage] = useState('ar'), [body, setBody] = useState('');
  async function create(e: FormEvent) {
    e.preventDefault();
    if (await act('POST', '/conversations/templates', { step_key: step.trim(), category, provider_name: provider.trim() || null, language: language.trim(), body: body.trim() }, 'اتضاف القالب.')) { setStep(''); setProvider(''); setBody(''); }
  }
  return <section className="card" aria-labelledby="tpl-h"><h3 id="tpl-h">قوالب الرسايل</h3>
    <p className="hint">«اسم القالب في respond.io» لازم يطابق قالب واتساب المعتمد. القالب من غير اسم مبيتبعتش.</p>
    {resource.status === 'loading' && <LoadingState />}{resource.status === 'error' && <ErrorState message={resource.message} retry={reload} />}
    {resource.status === 'ready' && (items(resource.data).length === 0 ? <EmptyState message="مفيش قوالب لسه." /> :
      <ul className="convo-list">{items(resource.data).map(t => <li key={t.id}>{templateLabel(t, stageLabels)} · {t.provider_name ? <bdi dir="ltr">{t.provider_name}</bdi> : 'مش مربوط'}{!t.active && ' · مقفول'}
        <div className="hint"><bdi dir="auto">{t.body}</bdi></div>
        <button type="button" className="link" disabled={busy} onClick={() => void act('PATCH', '/conversations/templates/' + encodeURIComponent(t.id), { active: !t.active, expected_updated_at: t.updated_at }, 'اتحفظ.')}>{t.active ? 'قفل' : 'تفعيل'}</button></li>)}</ul>)}
    <form noValidate className="convo-send" onSubmit={create}>
      <label>مفتاح الخطوة<input dir="ltr" value={step} pattern="[a-z][a-z0-9_]{0,59}" required disabled={busy} onChange={e => setStep(e.target.value)} /></label>
      <label>الفئة<select value={category} disabled={busy} onChange={e => setCategory(e.target.value)}>{Object.entries(CATEGORY_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label>اسم القالب في respond.io<input dir="ltr" value={provider} pattern="[a-z0-9_]{1,120}" disabled={busy} onChange={e => setProvider(e.target.value)} /></label>
      <label>اللغة<input dir="ltr" value={language} pattern="[a-z]{2}(_[A-Z]{2})?" required disabled={busy} onChange={e => setLanguage(e.target.value)} /></label>
      <label>النص (للعرض والمعاينة)<textarea rows={3} maxLength={1024} value={body} required disabled={busy} onChange={e => setBody(e.target.value)} /></label>
      <button type="submit" disabled={busy}>إضافة قالب</button>
    </form>
    <Feedback />
  </section>;
}
