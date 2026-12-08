// 0092 — الرابط الافتراضي لحصص المدرس (قرار أحمد): المدرس بيحطه لنفسه، والحصة اللي مفيش عليها رابط خاص بتستخدمه.
import { Panel } from '../../../web/ui/Panel';
import { ActionButton, LOCAL_ACTION } from '../../../web/ui/actions/ActionButton';
import { useState, type FormEvent } from 'react';
import { api, errorText } from '../../../web/api';
import { validJoinUrl } from '../../subscriptions/keys';
import { FilterInput } from '../../../web/control-panel/FilterControls';

export function TeacherLinkForm({ teacherId, initial, locked }: { teacherId: string; initial: string | null; locked: boolean }) {
  const [saved, setSaved] = useState(initial), [value, setValue] = useState(initial ?? ''), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const trimmed = value.trim(), valid = trimmed === '' || validJoinUrl(trimmed), changed = trimmed !== (saved ?? '');
  const save = async (url: string | null) => {
    setBusy(true); setMsg(null);
    try {
      const r = await api<{ default_join_url?: unknown }>('POST', `/teachers/${encodeURIComponent(teacherId)}/default-join-url`, { default_join_url: url });
      const next = r?.default_join_url;
      if (!(next === null || validJoinUrl(next))) throw new Error('malformed');
      setSaved(next); setValue(next ?? ''); setMsg({ ok: true, text: url ? 'اتحفظ الرابط.' : 'اتشال الرابط.' });
    } catch (e) { setMsg({ ok: false, text: errorText(e) }); } finally { setBusy(false); }
  };
  const submit = (e: FormEvent) => { e.preventDefault(); if (!valid || !changed || busy || locked) return; void save(trimmed || null); };
  return <Panel aria-labelledby={`tlink-h-${teacherId}`}>
    <h3 id={`tlink-h-${teacherId}`}>رابط الحصص الافتراضي</h3>
    <p className="hint">بيتستخدم لأي حصة مفيش عليها رابط خاص بيها. لازم يبدأ بـ https://. المبيعات مبتشوفوش.</p>
    <form noValidate className="screen-filters" onSubmit={submit}>
      <FilterInput label="الرابط" dir="ltr" type="url" inputMode="url" value={value} maxLength={500} disabled={busy || locked} invalid={!valid} placeholder="https://meet.google.com/..." onChange={(v) => setValue(v)} />
      <ActionButton shape="legacy" reasonVisible={false} action={{ visible: true, allowed: !(busy || locked || !valid || !changed) }} type="submit" label={<>{busy ? 'جارٍ الحفظ…' : 'حفظ الرابط'}</>} />
      {saved && <ActionButton shape="legacy" reasonVisible={false} className="billing-secondary" label="شيل الرابط" action={{ visible: true, allowed: !(busy || locked) }} onClick={() => void save(null)} />}
    </form>
    {!valid && <p role="alert" className="hint">الرابط لازم يبدأ بـ https:// ومن غير مسافات.</p>}
    {msg && <p role={msg.ok ? 'status' : 'alert'} className="note">{msg.text}</p>}
  </Panel>;
}
