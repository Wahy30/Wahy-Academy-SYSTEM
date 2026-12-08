// المرحلة 4: نصوص الإيميلات (المالك والإدارة). الإيميل التسويقي لازم يفضل فيه {unsubscribe_link}.
import { Panel } from '../../../web/ui/Panel';
import { ActionButton, LOCAL_ACTION } from '../../../web/ui/actions/ActionButton';
import '../../../shared/ui/config.css'; // عناصر الإعدادات المشتركة (G): من غير اعتماد على ستايل الفواتير
import { useState } from 'react';
import { api, errorText } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { TextArea, TextField } from '../../../web/form';
import { usePanelHistory } from '../../../web/use-panel-history';

type T = { template_key: string; category: string; subject: string; body: string };
const NAMES: Record<string, string> = { followup_1: 'متابعة أولى', followup_2: 'متابعة تانية', payment_link: 'رابط الدفع', overdue_reminder: 'تذكير فاتورة متأخرة', portal_login: 'دخول بوابة ولي الأمر' };

export function EmailTemplates() {
  const { resource, reload } = useResource('email-templates', (s) => api<{ templates: T[] }>('GET', '/email/templates', undefined, s));
  // 8 ديسمبر 2026: محرر النص بيدخل الهيستوري، فالرجوع بيقفله بدل ما يطلّع الموظف من الشاشة.
  const edit = usePanelHistory<string>();
  const [draft, setDraft] = useState<{ subject: string; body: string }>({ subject: '', body: '' });
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState<string | null>(null);
  const list = resource.status === 'ready' && Array.isArray(resource.data?.templates) ? resource.data.templates : [];
  const save = async (key: string) => { setBusy(true); setNotice(null); try { await api('PATCH', '/email/templates/' + key, draft); edit.closePanel(); setNotice('اتحفظ.'); reload(); } catch (e) { setNotice(errorText(e)); } finally { setBusy(false); } };
  return <Panel variant="config-card" aria-labelledby="email-tpl-h">
    <h3 id="email-tpl-h">نصوص الإيميلات</h3>
    <p className="hint">المتغيرات: {'{parent_first_name}'} {'{amount}'} {'{link}'} {'{due_date}'} {'{unsubscribe_link}'}. أهالي أمريكا بيتكلموا إنجليزي غالبًا، فالنصوص الافتراضية إنجليزي.</p>
    <ul className="plain-list">{list.map((t) => <li key={t.template_key}>
      <strong>{NAMES[t.template_key] ?? 'قالب بدون اسم'}</strong> {t.category === 'marketing' ? '(تسويقي)' : '(خدمي)'} · <span dir="ltr">{t.subject}</span>{' '}
      {edit.open !== t.template_key && <ActionButton shape="legacy" reasonVisible={false} className="config-secondary" label={<>تعديل</>} onClick={() => { edit.openPanel(t.template_key); setDraft({ subject: t.subject, body: t.body }); }} />}
      {edit.open === t.template_key && <div className="drive-fields">
        <TextField label="العنوان" dir="ltr" value={draft.subject} maxLength={150} onChange={(v) => setDraft({ ...draft, subject: v })} />
        <TextArea label="النص" dir="ltr" rows={8} maxLength={4000} value={draft.body} onChange={(v) => setDraft({ ...draft, body: v })} />
        <ActionButton shape="legacy" reasonVisible={false} label="احفظ" action={{ visible: true, allowed: !(busy) }} onClick={() => void save(t.template_key)} />
        <ActionButton shape="legacy" reasonVisible={false} className="config-secondary" label={<>إلغاء</>} onClick={() => edit.closePanel()} />
      </div>}
    </li>)}</ul>
    {notice && <p role="status" className="config-callout">{notice}</p>}
  </Panel>;
}
