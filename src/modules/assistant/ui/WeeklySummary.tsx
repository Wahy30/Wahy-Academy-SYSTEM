// ملخص الأسبوع من المساعد الذكي: أرقام مجمعة بس، بيتعمل لوحده كل سبت الصبح لو المساعد مفعّل.
import { EmptyState } from '../../../web/ui/components';
import { Panel } from '../../../web/ui/Panel';
import { api } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { formatInstant } from '../../../web/format';

interface Summary { id: string; body: string | null; status: string; created_at: string }

/** أرقام عربية-هندية (٠-٩) وفارسية (۰-۹) ← لاتينية. السيستم كله بيكتب أرقام لاتينية، والنص ده جاي من المساعد. */
const latinDigits = (s: string) => s.replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x6f0));
/** علامات ماركداون خام (**نقطة**، -، •، #) مكانها التنسيق مش الشاشة — بتتشال واللي بين النجوم بيتقفل. */
function SummaryLine({ text }: { text: string }) {
  const clean = latinDigits(text).replace(/^[\s#>-]*/, '').replace(/^[*•]\s+/, '').replace(/^\d+[.)]\s*/, '');
  const parts = clean.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
  return <li>{parts.map((part, i) => part.startsWith('**') && part.endsWith('**') && part.length > 4
    ? <strong key={i}>{part.slice(2, -2)}</strong>
    : <span key={i}>{part.replace(/\*\*/g, '')}</span>)}</li>;
}

export function WeeklySummary() {
  const { resource } = useResource<{ summary: Summary | null }>('assistant-weekly', s => api('GET', '/assistant/weekly-summary', undefined, s));
  if (resource.status !== 'ready') return null;
  const s = resource.data.summary;
  const lines = (s?.body ?? '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  return <Panel aria-label="ملخص الأسبوع من المساعد"><h3>ملخص الأسبوع من المساعد</h3>
    {!s ? <EmptyState message="لسه مفيش ملخص. المساعد بيكتبه لوحده كل سبت الصبح لو مفعّل من الإعدادات." />
      : s.status === 'pending' ? <p className="hint">بيتكتب…</p>
      : s.status === 'ready' && s.body && lines.length > 0 ? <><ul className="assistant-summary" data-assistant-summary>{lines.map((line, i) => <SummaryLine key={i} text={line} />)}</ul><p className="hint">{formatInstant(s.created_at)} · من أرقام مجمعة بس.</p></>
      : <p className="hint">آخر ملخص ماتكتبش (الحد اليومي خلص أو المساعد مقفول).</p>}
  </Panel>;
}
