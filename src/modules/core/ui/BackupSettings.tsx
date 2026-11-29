// Ahmed 29 Nov 2026: automatic encrypted backup copy to Google Drive, controlled from settings.
import { useState } from 'react';
import { api, errorText, type Me } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { formatInstant } from '../../../web/format';
import { ConfigGroup } from '../../billing/ui/FinanceSettings';

type Status = { enabled: boolean; every_days: number; keep_count: number; configured: boolean; missing: string[]; last: { status: string; date: string | null; finished_at: string | null; files: number; rows: number; error: string | null } | null };
const STATE: Record<string, string> = { not_configured: 'مستني ربط Google Drive', queued: 'في الطابور', running: 'شغالة دلوقتي', done: 'تمت', failed: 'فشلت' };

export function BackupSettings({ me }: { me: Me }) {
  const { resource, reload } = useResource('backup:' + me.user.id, (s) => api<Status>('GET', '/settings/backup', undefined, s));
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null), [busy, setBusy] = useState(false);
  const run = async () => { setBusy(true); setNotice(null); try { await api('POST', '/settings/backup/run', {}); setNotice({ ok: true, text: 'النسخة بدأت، وبتخلص على دفعات خلال الساعة الجاية.' }); reload(); } catch (e) { setNotice({ ok: false, text: errorText(e) }); } finally { setBusy(false); } };
  const d = resource.status === 'ready' ? resource.data : null;
  return <section className="billing-panel" aria-labelledby="backup-h">
    <header className="billing-panel-heading"><div><h3 id="backup-h">النسخ الاحتياطي</h3>
      <p className="hint">النسخ الأساسي تلقائي عند Cloudflare (D1 Time Travel): تقدر ترجّع القاعدة لأي لحظة في آخر ٣٠ يوم. وفوقه نسخة مشفرة بتتبعت لـ Google Drive بتاعك.</p></div>
      {d && <button type="button" className="billing-secondary" disabled={busy || !d.configured} onClick={() => void run()}>اعمل نسخة دلوقتي</button>}</header>
    {resource.status === 'error' && <p role="alert">{resource.message}</p>}
    {d && <dl className="backup-status">
      <dt>ربط Google Drive</dt><dd>{d.configured ? 'مربوط' : 'لسه مش مربوط (محتاج إعداد مرة واحدة)'}</dd>
      <dt>آخر نسخة</dt><dd>{d.last ? `${STATE[d.last.status] ?? d.last.status}${d.last.date ? ' · ' + d.last.date : ''}${d.last.finished_at ? ' · خلصت ' + formatInstant(d.last.finished_at) : ''}${d.last.files ? ` · ${d.last.files} ملف` : ''}` : 'مفيش نسخة لسه'}</dd>
      {d.last?.error && <><dt>سبب الفشل</dt><dd>{d.last.error}</dd></>}
    </dl>}
    {notice && <p role={notice.ok ? 'status' : 'alert'} className="billing-notice">{notice.text}</p>}
    <ConfigGroup me={me} group="general" />
  </section>;
}
