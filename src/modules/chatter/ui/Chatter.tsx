// الشاتر الموحد (طلب أحمد 3 ديسمبر 2026، تصميم أودو): عمود واحد فيه سجل التغييرات + الملاحظات،
// ومعه composer بيتكلم في نفس المسار (/api/chatter/:entityType/:entityId). التعليق العام (message)
// والملاحظة الداخلية (note) نفس الجدول وفرقهم `kind` زي mail.mt_comment / mail.mt_note في أودو.
import { useEffect, useRef, useState } from 'react';
import { api, errorText, type Me } from '../../../web/api';
import { formatInstant } from '../../../web/format';

export type ChatterRow = {
  id: string; kind: 'message' | 'note' | 'system'; body: string;
  author: string; author_name: string | null; created_at: string;
  meta: { field: string; label: string; from: string | null; to: string | null }[] | null;
};
/** بند جاهز من مصدر تاني (سجل المراجعة أو ملاحظات قديمة) بيتدمج في نفس الخط الزمني. */
export type ChatterExtra = { id: string; at: string; text: string; note: boolean };

const KIND_LABEL: Record<ChatterRow['kind'], string | null> = { message: null, note: 'ملاحظة داخلية', system: 'تغيير في النظام' };
const RTL = { dir: 'rtl' as const };

type ChatterProps = { me: Me; entityType: string; entityId: string; extra?: ChatterExtra[]; title?: string; emptyHint?: string };

export function Chatter(props: ChatterProps) {
  // Same record stays mounted across layout changes; switching actor/record starts fresh.
  return <RecordChatter key={JSON.stringify([props.me.user.id,props.entityType,props.entityId])} {...props} />;
}
function RecordChatter({ me, entityType, entityId, extra, title = 'سجل التغييرات والملاحظات', emptyHint = 'مفيش تعليقات أو ملاحظات لسه.' }: ChatterProps) {
  const [rows, setRows] = useState<ChatterRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<'message' | 'note'>('message');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const live = useRef(false);
  useEffect(() => {
    live.current = true;
    const controller = new AbortController();
    setRows(null); setError(null);
    api<{ rows: ChatterRow[]; next: string | null }>('GET', '/chatter/' + entityType + '/' + entityId, undefined, controller.signal)
      .then(r => { if (live.current && !controller.signal.aborted) setRows(r.rows ?? []); })
      .catch((e: unknown) => { if (live.current && !controller.signal.aborted) { setRows([]); setError(errorText(e)); } });
    return () => { live.current = false; controller.abort(); };
  }, [entityType, entityId]);

  const send = async () => {
    const body = text.trim();
    if (!body) { setFlash(kind === 'note' ? 'اكتب الملاحظة الأول.' : 'اكتب التعليق الأول.'); return; }
    setBusy(true); setFlash(null);
    try {
      const r = await api<ChatterRow>('POST', '/chatter/' + entityType + '/' + entityId, { kind, body });
      if (!live.current) return;
      setRows(prev => [{ ...r, author_name: r.author_name ?? me.user.name }, ...(prev ?? [])]);
      setText('');
      setFlash(kind === 'note' ? 'الملاحظة اتضافت.' : 'التعليق اتحفظ.');
    } catch (e) { if (live.current) setFlash(errorText(e)); } finally { if (live.current) setBusy(false); }
  };

  // الخط الزمني: صفوف الشاتر + البنود الجاهزة من بره. لو فيه بنود من بره، صفوف النظام بتتخطى
  // لأنها بتوصف نفس الحدث اللي سجل المراجعة بيوصفه (وإلا كل تغيير كان بيظهر مرتين).
  const myHandle = 'user:' + me.user.id;
  const mayDelete = (r: ChatterRow) => r.kind !== 'system' && (r.author === myHandle || me.user.role === 'owner' || me.user.role === 'admin');
  const del = async (id: string) => {
    setBusy(true); setFlash(null);
    try {
      await api('DELETE', '/chatter/' + entityType + '/' + entityId + '/' + id);
      if (!live.current) return;
      setRows(prev => (prev ?? []).filter(r => r.id !== id));
      setFlash('التعليق اتشال من السجل.');
    } catch (e) { if (live.current) setFlash(errorText(e)); } finally { if (live.current) setBusy(false); }
  };
  const hasExtra = !!extra?.length;
  const timeline = [
    ...(rows ?? []).filter(r => !(hasExtra && r.kind === 'system')).map(r => ({ key: r.kind + r.id, id: r.id as string | null, canDelete: mayDelete(r), at: r.created_at, kind: r.kind, text: r.body, author: r.author_name ?? (r.kind === 'system' ? 'النظام' : 'مستخدم مش معروف') })),
    ...(extra ?? []).map(x => ({ key: 'x' + x.id, id: null as string | null, canDelete: false, at: x.at, kind: (x.note ? 'note' : 'event') as 'note' | 'event', text: x.text, author: null })),
  ].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));

  return <section className="chatter" {...RTL} aria-label={title}>
    <h4>{title}</h4>
    <div className="chatter-composer">
      <div className="chatter-tabs" role="group" aria-label="نوع المدخل">
        <button type="button" aria-pressed={kind === 'message'} className={kind === 'message' ? 'primary-action' : 'billing-secondary'} disabled={busy} onClick={() => setKind('message')}>تعليق عام</button>
        <button type="button" aria-pressed={kind === 'note'} className={kind === 'note' ? 'primary-action' : 'billing-secondary'} disabled={busy} onClick={() => setKind('note')}>ملاحظة داخلية</button>
      </div>
      <label className="chatter-field">
        {kind === 'note' ? 'ملاحظة داخلية' : 'تعليق عام'}
        <textarea value={text} maxLength={4000} disabled={busy} placeholder={kind === 'note' ? 'ملاحظة للفريق، مش بتظهر للأسرة.' : 'تعليق مسجل على المستند.'} onChange={e => setText(e.target.value)} />
      </label>
      <div className="chatter-actions">
        <button type="button" className="primary-action" disabled={busy || !text.trim()} onClick={() => void send()}>{kind === 'note' ? 'إضافة الملاحظة' : 'إرسال التعليق'}</button>
        {text && !busy && <button type="button" className="link" onClick={() => { setText(''); setFlash(null); }}>مسح</button>}
      </div>
      {flash && <p role="status" className="hint">{flash}</p>}
    </div>
    {error ? <p role="alert" className="billing-notice">{error}</p>
      : rows === null ? <p className="hint" role="status">جارٍ تحميل السجل…</p>
        : timeline.length === 0 ? <p className="hint">{emptyHint}</p>
          : <ol className="chatter-list">{timeline.map(item => <li key={item.key} className={'chatter-item chatter-' + item.kind}>
              <time dateTime={item.at}>{formatInstant(item.at, undefined, 'مش متاح')}</time>
              {KIND_LABEL[item.kind as ChatterRow['kind']] && <span className="chatter-kind">{KIND_LABEL[item.kind as ChatterRow['kind']]}</span>}
              <span className="chatter-body">{item.author ? <><b>{item.author}</b> — </> : null}{item.text}</span>
              {item.canDelete && item.id && <button type="button" className="link chatter-delete" disabled={busy} onClick={() => void del(item.id!)}>حذف</button>}
            </li>)}</ol>}
  </section>;
}
