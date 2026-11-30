import { useEffect, useState } from 'react';
import { api, errorText } from '../../../web/api';
import { MetaConnection } from '../../meta/ui/MetaConnection';
import { RespondioConnection } from '../../conversations/ui/RespondioConnection';
import { MetaCapi } from '../../meta/ui/MetaCapi';
import { Templates } from '../../conversations/ui/Templates';
import { OldChats } from '../../imports/ui/OldChats';
import type { Me } from '../../../web/api';
import { ConfigGroup } from '../../billing/ui/FinanceSettings';
import { canEditFinanceSettings } from '../../billing/ui/finance-settings-client';
import { BackupSettings } from './BackupSettings';
import { PayPalConnection } from '../../paylinks/ui/PayPalConnection';
import { GmailConnection } from '../../email/ui/GmailConnection';
import { EmailTemplates } from '../../email/ui/EmailTemplates';

interface Label {
  key: string;
  label: string;
  default_label: string;
  customized: boolean;
}

/** الأسماء المعروضة للمراحل. المفتاح ثابت (بيظهر للعلم بس) — اللي بيتغير الاسم بس. */
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export function Settings({ canEdit, canManageMeta=false, canImportOldChats=false, onOpenFamily, me }: { canEdit: boolean; canManageMeta?: boolean; canImportOldChats?: boolean; onOpenFamily?: (id:string)=>void; me?: Me }) {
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
      <div className="screen-table-scroll"><table>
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
      </table></div>
      {/* proposed by engineer, ChatGPT and Gemini; owners have NOT seen it */}
      {me && canEditFinanceSettings(me) && <><BackupSettings me={me} /><section className="billing-panel" aria-labelledby="sub-settings-h"><h3 id="sub-settings-h">إعدادات الاشتراكات</h3><ConfigGroup me={me} group="subscription" /></section></>}
      {me && canEditFinanceSettings(me) && <section className="billing-panel" aria-labelledby="p2-settings-h"><h3 id="p2-settings-h">المحادثات والمتابعة والمساعد الذكي</h3><ConfigGroup me={me} group="crm_sales" /><ConfigGroup me={me} group="academic" /><ConfigGroup me={me} group="integrations" /></section>}
      {me && canEditFinanceSettings(me) && <Templates />}
      {canManageMeta && <MetaConnection />}
      {canManageMeta && <MetaCapi />}
      {canManageMeta && <RespondioConnection />}
      {canManageMeta && <PayPalConnection />}
      {canManageMeta && <GmailConnection />}
      {me && canEditFinanceSettings(me) && <EmailTemplates />}
      {canImportOldChats && <OldChats onOpenFamily={onOpenFamily} />}
    </section>
  );
}
