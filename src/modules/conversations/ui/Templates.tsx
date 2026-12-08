// قوالب الرسايل (الإدارة/المالك): الفئة بتحدد الحارس — التسويقي ممنوع لأرقام أمريكا برّا نافذة الـ24 ساعة.
import { Panel } from '../../../web/ui/Panel';
import { ActionButton } from '../../../web/ui/actions/ActionButton';
import { useState, type FormEvent } from 'react';
import { api } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { EmptyState, ErrorState, LabelSelect, LoadingState } from '../../../web/ui/components';
import { TextArea, TextField } from '../../../web/form';
import { CATEGORY_LABELS, templateLabel, useAct, type Template, items } from './shared';
import { loadLabels, type Label } from '../../../web/labels';
import { usePanelHistory } from '../../../web/use-panel-history';
import { LinkButton } from '../../../web/ui/actions';

export function Templates() {
  const { resource, reload } = useResource<{ items: Template[] }>('templates-all', s => api('GET', '/conversations/templates?all=1', undefined, s));
  const stages = useResource<Label[]>('labels:stages', s => loadLabels('stages', s));
  const stageLabels = stages.resource.status === 'ready' ? stages.resource.data : null;
  const { act, busy, Feedback } = useAct(reload);
  const [step, setStep] = useState(''), [category, setCategory] = useState('utility'), [provider, setProvider] = useState(''), [language, setLanguage] = useState('ar'), [body, setBody] = useState('');
  // فلتر الفئة + تعديل قالب موجود (النص/الفئة/اللغة/اسم القالب) — الـPATCH بياخد expected_updated_at إجباري.
  const [filter, setFilter] = useState<'all' | string>('all');
  // 8 ديسمبر 2026: نفس عيب شاشة المستخدمين — محرر الصف بيدخل الهيستوري، والرجوع بيقفله.
  const edit = usePanelHistory<string>();
  const [eBody, setEBody] = useState(''), [eCategory, setECategory] = useState('utility'), [eProvider, setEProvider] = useState(''), [eLanguage, setELanguage] = useState('ar');
  async function create(e: FormEvent) {
    e.preventDefault();
    if (await act('POST', '/conversations/templates', { step_key: step.trim(), category, provider_name: provider.trim() || null, language: language.trim(), body: body.trim() }, 'اتضاف القالب.')) { setStep(''); setProvider(''); setBody(''); }
  }
  function openEdit(t: Template) {
    edit.openPanel(t.id); setEBody(t.body); setECategory(t.category); setEProvider(t.provider_name ?? ''); setELanguage(t.language);
  }
  async function saveEdit(e: FormEvent, t: Template) {
    e.preventDefault();
    const done = await act('PATCH', '/conversations/templates/' + encodeURIComponent(t.id),
      { body: eBody.trim(), category: eCategory, provider_name: eProvider.trim() || null, language: eLanguage.trim(), expected_updated_at: t.updated_at }, 'اتحفظ التعديل.');
    if (done) edit.closePanel();
  }
  const all = resource.status === 'ready' ? items(resource.data) : [];
  const shown = filter === 'all' ? all : all.filter(t => t.category === filter);
  return <Panel aria-labelledby="tpl-h"><h3 id="tpl-h">قوالب الرسايل</h3>
    <p className="hint">«اسم القالب في respond.io» لازم يطابق قالب واتساب المعتمد. القالب من غير اسم مبيتبعتش.</p>
    <LabelSelect label="اعرض فئة" value={filter} disabled={busy} allowEmpty={false} onChange={setFilter} options={[{key:'all',label:'كل الفئات'},...Object.entries(CATEGORY_LABELS).map(([k, l]) => ({key:k,label:l}))]} />
    {resource.status === 'loading' && <LoadingState />}{resource.status === 'error' && <ErrorState message={resource.message} retry={reload} />}
    {resource.status === 'ready' && (shown.length === 0 ? <EmptyState message={filter === 'all' ? 'مفيش قوالب لسه.' : 'مفيش قوالب في الفئة دي.'} /> :
      <ul className="convo-list">{shown.map(t => <li key={t.id}>{templateLabel(t, stageLabels)} · {t.provider_name ? <bdi dir="ltr">{t.provider_name}</bdi> : 'مش مربوط'}{!t.active && ' · مقفول'}
        <div className="hint">مفتاح الخطوة: <bdi dir="ltr">{t.step_key}</bdi> · الفئة: {CATEGORY_LABELS[t.category] ?? t.category} · اللغة: <bdi dir="ltr">{t.language}</bdi></div>
        <div className="hint"><bdi dir="auto">{t.body}</bdi></div>
        <LinkButton type="button" disabled={busy} onClick={() => (edit.open === t.id ? edit.closePanel() : openEdit(t))}>{edit.open === t.id ? 'إلغاء التعديل' : 'تعديل'}</LinkButton>
        <LinkButton type="button" disabled={busy} onClick={() => void act('PATCH', '/conversations/templates/' + encodeURIComponent(t.id), { active: !t.active, expected_updated_at: t.updated_at }, 'اتحفظ.')}>{t.active ? 'قفل' : 'تفعيل'}</LinkButton>
        {edit.open === t.id && <form noValidate className="convo-send" onSubmit={e => void saveEdit(e, t)}>
          <LabelSelect label="الفئة" value={eCategory} disabled={busy} allowEmpty={false} onChange={setECategory} options={Object.entries(CATEGORY_LABELS).map(([k, l]) => ({key:k,label:l}))} />
          <TextField label="اسم القالب في respond.io" dir="ltr" value={eProvider} pattern="[a-z0-9_]{1,120}" disabled={busy} onChange={setEProvider} />
          <TextField label="اللغة" dir="ltr" value={eLanguage} pattern="[a-z]{2}(_[A-Z]{2})?" required disabled={busy} onChange={setELanguage} />
          <TextArea label="النص (للعرض والمعاينة)" rows={3} maxLength={1024} value={eBody} required disabled={busy} onChange={setEBody} />
          <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} type="submit" label={<>حفظ التعديل</>} />
        </form>}</li>)}</ul>)}
    <form noValidate className="convo-send" onSubmit={create}>
      <TextField label="مفتاح الخطوة" dir="ltr" value={step} pattern="[a-z][a-z0-9_]{0,59}" required disabled={busy} onChange={setStep} />
      <LabelSelect label="الفئة" value={category} disabled={busy} allowEmpty={false} onChange={setCategory} options={Object.entries(CATEGORY_LABELS).map(([k, l]) => ({key:k,label:l}))} />
      <TextField label="اسم القالب في respond.io" dir="ltr" value={provider} pattern="[a-z0-9_]{1,120}" disabled={busy} onChange={setProvider} />
      <TextField label="اللغة" dir="ltr" value={language} pattern="[a-z]{2}(_[A-Z]{2})?" required disabled={busy} onChange={setLanguage} />
      <TextArea label="النص (للعرض والمعاينة)" rows={3} maxLength={1024} value={body} required disabled={busy} onChange={setBody} />
      <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy) }} type="submit" label={<>إضافة قالب</>} />
    </form>
    <Feedback />
  </Panel>;
}
