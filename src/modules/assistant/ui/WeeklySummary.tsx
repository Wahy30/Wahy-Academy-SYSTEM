// ملخص الأسبوع من المساعد الذكي: أرقام مجمعة بس، بيتعمل لوحده كل سبت الصبح لو المساعد مفعّل.
import { api } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { formatInstant } from '../../../web/format';

interface Summary { id: string; body: string | null; status: string; created_at: string }

export function WeeklySummary() {
  const { resource } = useResource<{ summary: Summary | null }>('assistant-weekly', s => api('GET', '/assistant/weekly-summary', undefined, s));
  if (resource.status !== 'ready') return null;
  const s = resource.data.summary;
  return <section className="card" aria-label="ملخص الأسبوع من المساعد"><h3>ملخص الأسبوع من المساعد</h3>
    {!s ? <p className="hint">لسه مفيش ملخص. المساعد بيكتبه لوحده كل سبت الصبح لو مفعّل من الإعدادات.</p>
      : s.status === 'pending' ? <p className="hint">بيتكتب…</p>
      : s.status === 'ready' && s.body ? <><p style={{ whiteSpace: 'pre-line' }}><bdi dir="auto">{s.body}</bdi></p><p className="hint">{formatInstant(s.created_at)} · من أرقام مجمعة بس.</p></>
      : <p className="hint">آخر ملخص ماتكتبش (الحد اليومي خلص أو المساعد مقفول).</p>}
  </section>;
}
