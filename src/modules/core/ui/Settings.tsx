import { useEffect, useState } from 'react';
import { api, errorText } from '../../../web/api';
import { MetaConnection } from '../../meta/ui/MetaConnection';

interface Label {
  key: string;
  label: string;
  default_label: string;
  customized: boolean;
}

/** الأسماء المعروضة للمراحل. المفتاح ثابت (بيظهر للعلم بس) — اللي بيتغير الاسم بس. */
export function Settings({ canEdit, canManageMeta=false }: { canEdit: boolean; canManageMeta?: boolean }) {
  const [labels, setLabels] = useState<Label[]>([]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);

  const load = () =>
    api<{ labels: Label[] }>('GET', '/settings/labels/stages').then(
      (r) => {
        setLabels(r.labels);
        setDraft(Object.fromEntries(r.labels.map((l) => [l.key, l.label])));
      },
      (e) => setMsg(errorText(e)),
    );
  useEffect(() => void load(), []);

  const save = async (key: string) => {
    setMsg(null);
    try {
      await api('PATCH', `/settings/labels/stages/${key}`, { label: draft[key] });
      setMsg('اتحفظ.');
      await load();
    } catch (e) {
      setMsg(errorText(e));
    }
  };

  return (
    <section>
      <h2>الإعدادات — أسماء المراحل</h2>
      <p className="hint">تغيير الاسم المعروض مبيغيرش المفتاح ولا أي منطق. التقارير والربط مع respond.io بالمفتاح.</p>
      {msg && <p className="note">{msg}</p>}
      <table>
        <thead>
          <tr>
            <th>المفتاح (ثابت)</th>
            <th>الاسم المعروض</th>
            <th>الافتراضي</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {labels.map((l) => (
            <tr key={l.key}>
              <td dir="ltr">
                <code>{l.key}</code>
              </td>
              <td>
                <input value={draft[l.key] ?? ''} maxLength={60} disabled={!canEdit} onChange={(e) => setDraft({ ...draft, [l.key]: e.target.value })} />
              </td>
              <td className="hint">{l.default_label}</td>
              <td>
                {canEdit && draft[l.key] !== l.label && (
                  <button type="button" onClick={() => void save(l.key)}>
                    حفظ
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {/* proposed by engineer, ChatGPT and Gemini; owners have NOT seen it */}
      {canManageMeta && <MetaConnection />}
    </section>
  );
}
