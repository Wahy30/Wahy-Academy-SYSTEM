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
  // فلتر الفئة + تعديل قالب موجود (النص/الفئة/اللغة/اسم القالب) — الـPATCH بياخد expected_updated_at إجباري.
  const [filter, setFilter] = useState<'all' | string>('all');
  const [editId, setEditId] = useState<string | null>(null);
  const [eBody, setEBody] = useState(''), [eCategory, setECategory] = useState('utility'), [eProvider, setEProvider] = useState(''), [eLanguage, setELanguage] = useState('ar');
  async function create(e: FormEvent) {
    e.preventDefault();
    if (await act('POST', '/conversations/templates', { step_key: step.trim(), category, provider_name: provider.trim() || null, language: language.trim(), body: body.trim() }, 'اتضاف القالب.')) { setStep(''); setProvider(''); setBody(''); }
  }
  function openEdit(t: Template) {
    setEditId(t.id); setEBody(t.body); setECategory(t.category); setEProvider(t.provider_name ?? ''); setELanguage(t.language);
  }
  async function saveEdit(e: FormEvent, t: Template) {
    e.preventDefault();
    const done = await act('PATCH', '/conversations/templates/' + encodeURIComponent(t.id),
      { body: eBody.trim(), category: eCategory, provider_name: eProvider.trim() || null, language: eLanguage.trim(), expected_updated_at: t.updated_at }, 'اتحفظ التعديل.');
    if (done) setEditId(null);
  }
  const all = resource.status === 'ready' ? items(resource.data) : [];
  const shown = filter === 'all' ? all : all.filter(t => t.category === filter);
  return <section className="card" aria-labelledby="tpl-h"><h3 id="tpl-h">قوالب الرسايل</h3>
    <p className="hint">«اسم القالب في respond.io» لازم يطابق قالب واتساب المعتمد. القالب من غير اسم مبيتبعتش.</p>
    <label>اعرض فئة<select value={filter} disabled={busy} onChange={e => setFilter(e.target.value)}>
      <option value="all">كل الفئات</option>
      {Object.entries(CATEGORY_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
    </select></label>
    {resource.status === 'loading' && <LoadingState />}{resource.status === 'error' && <ErrorState message={resource.message} retry={reload} />}
    {resource.status === 'ready' && (shown.length === 0 ? <EmptyState message={filter === 'all' ? 'مفيش قوالب لسه.' : 'مفيش قوالب في الفئة دي.'} /> :
      <ul className="convo-list">{shown.map(t => <li key={t.id}>{templateLabel(t, stageLabels)} · {t.provider_name ? <bdi dir="ltr">{t.provider_name}</bdi> : 'مش مربوط'}{!t.active && ' · مقفول'}
        <div className="hint">مفتاح الخطوة: <bdi dir="ltr">{t.step_key}</bdi> · الفئة: {CATEGORY_LABELS[t.category] ?? t.category} · اللغة: <bdi dir="ltr">{t.language}</bdi></div>
        <div className="hint"><bdi dir="auto">{t.body}</bdi></div>
        <button type="button" className="link" disabled={busy} onClick={() => (editId === t.id ? setEditId(null) : openEdit(t))}>{editId === t.id ? 'إلغاء التعديل' : 'تعديل'}</button>
        <button type="button" className="link" disabled={busy} onClick={() => void act('PATCH', '/conversations/templates/' + encodeURIComponent(t.id), { active: !t.active, expected_updated_at: t.updated_at }, 'اتحفظ.')}>{t.active ? 'قفل' : 'تفعيل'}</button>
        {editId === t.id && <form noValidate className="convo-send" onSubmit={e => void saveEdit(e, t)}>
          <label>الفئة<select value={eCategory} disabled={busy} onChange={e => setECategory(e.target.value)}>{Object.entries(CATEGORY_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>اسم القالب في respond.io<input dir="ltr" value={eProvider} pattern="[a-z0-9_]{1,120}" disabled={busy} onChange={e => setEProvider(e.target.value)} /></label>
          <label>اللغة<input dir="ltr" value={eLanguage} pattern="[a-z]{2}(_[A-Z]{2})?" required disabled={busy} onChange={e => setELanguage(e.target.value)} /></label>
          <label>النص (للعرض والمعاينة)<textarea rows={3} maxLength={1024} value={eBody} required disabled={busy} onChange={e => setEBody(e.target.value)} /></label>
          <button type="submit" disabled={busy}>حفظ التعديل</button>
        </form>}</li>)}</ul>)}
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
