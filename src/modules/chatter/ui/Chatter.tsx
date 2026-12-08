// الشاتر الموحد (طلب أحمد 3 ديسمبر 2026، تصميم أودو): عمود واحد فيه سجل التغييرات + الملاحظات،
// ومعه composer بيتكلم في نفس المسار (/api/chatter/:entityType/:entityId). التعليق العام (message)
// والملاحظة الداخلية (note) نفس الجدول وفرقهم `kind` زي mail.mt_comment / mail.mt_note في أودو.
import { FormNotices, TextArea } from '../../../web/form';
import { ActionButton, LOCAL_ACTION } from '../../../web/ui/actions/ActionButton';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, errorText, type Me } from '../../../web/api';
import { formatInstant } from '../../../web/format';
import { accessKey,permissionScope } from '../../../web/access';
import { chatterCapability } from '../../../contracts/chatter-access';
import { LoadingState } from '../../../web/ui/components';
import { LinkButton } from '../../../web/ui/actions';
export const canReadChatter=(me:Me,entity:string)=>chatterCapability(entity,p=>permissionScope(me,p));
export const canWriteChatter=(me:Me,entity:string)=>chatterCapability(entity,p=>permissionScope(me,p),true);

export type ChatterRow = {
  id: string; kind: 'message' | 'note' | 'system'; body: string;
  author: string; author_name: string | null; created_at: string;
  meta: { field: string; label: string; from: string | null; to: string | null }[] | null;
};
/** بند جاهز من مصدر تاني (سجل المراجعة أو ملاحظات قديمة) بيتدمج في نفس الخط الزمني. */
export type ChatterExtra = { id: string; at: string; text: string; note: boolean };

const KIND_LABEL: Record<ChatterRow['kind'], string | null> = { message: null, note: 'ملاحظة داخلية', system: 'تغيير في النظام' };
const RTL = { dir: 'rtl' as const };

type ChatterProps = { me: Me; entityType: string; entityId: string; extra?: ChatterExtra[]; title?: string; emptyHint?: string; visible?: boolean; refreshVersion?: number };

export function Chatter(props: ChatterProps) {
  // Same record stays mounted across layout changes; switching actor/record starts fresh.
  if(!canReadChatter(props.me,props.entityType))return null;
  return <RecordChatter key={JSON.stringify([props.me.user.id,accessKey(props.me),props.entityType,props.entityId])} {...props} />;
}
function RecordChatter({ me, entityType, entityId, extra, title = 'سجل التغييرات والملاحظات', emptyHint = 'مفيش تعليقات أو ملاحظات لسه.', visible = true, refreshVersion = 0 }: ChatterProps) {
  const writable=canWriteChatter(me,entityType);
  const [rows, setRows] = useState<ChatterRow[] | null>(null);
  const [next, setNext] = useState<string | null>(null), [olderBusy, setOlderBusy] = useState(false), [olderError, setOlderError] = useState<string | null>(null);
  const olderRequest = useRef<AbortController | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<'message' | 'note'>('message');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const live = useRef(false), writing = useRef(false);
  const [readVersion, setReadVersion] = useState<number | null>(null);
  const loading = readVersion !== refreshVersion;
  const listRef = useRef<HTMLOListElement>(null), scrollTop = useRef(0);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  // Older pages belong to one visible snapshot only. A close, reopen or unmount invalidates them.
  useLayoutEffect(() => {
    setOlderBusy(false); setOlderError(null);
    return () => { olderRequest.current?.abort(); olderRequest.current = null; };
  }, [visible, refreshVersion]);
  // A new opening invalidates the prior snapshot synchronously; fetch only when visible
  // and no write is pending. Never let a superseded read overwrite a later mutation.
  useEffect(() => {
    if (!visible || busy || writing.current || !loading) return;
    const controller = new AbortController();
    setError(null);
    api<{ rows: ChatterRow[]; next: string | null }>('GET', '/chatter/' + entityType + '/' + entityId, undefined, controller.signal)
      .then(r => { if (live.current && !controller.signal.aborted) { setRows(r.rows ?? []); setNext(r.next ?? null); setError(null); setReadVersion(refreshVersion); } })
      .catch((e: unknown) => { if (live.current && !controller.signal.aborted) { setRows([]); setNext(null); setError(errorText(e)); setReadVersion(refreshVersion); } });
    return () => controller.abort();
  }, [entityType, entityId, visible, refreshVersion, busy, loading]);
  useLayoutEffect(() => {
    if (visible && !loading && !error && listRef.current) listRef.current.scrollTop = scrollTop.current;
  }, [visible, loading, error]);

  const loadOlder = async () => {
    if (!visible || loading || error || !next || writing.current || olderRequest.current) return;
    const cursor = next, controller = new AbortController();
    olderRequest.current = controller; setOlderBusy(true); setOlderError(null);
    const active = () => live.current && olderRequest.current === controller && !controller.signal.aborted;
    try {
      const r = await api<{rows: ChatterRow[]; next: string | null}>('GET', '/chatter/' + entityType + '/' + entityId + '?before=' + encodeURIComponent(cursor), undefined, controller.signal);
      if (!active()) return;
      if (!Array.isArray(r.rows) || r.next === cursor) { setOlderError('تعذر تحميل الرسائل الأقدم. جرّب تاني.'); return; }
      setRows(prev => { const merged = new Map((prev ?? []).map(row => [row.id, row])); for (const row of r.rows) if (!merged.has(row.id)) merged.set(row.id,row); return [...merged.values()]; });
      setNext(r.next ?? null);
    } catch (e) { if (active()) setOlderError(errorText(e)); }
    finally { if (active()) { olderRequest.current = null; setOlderBusy(false); } }
  };

  const send = async () => {
    if (!writable || !visible || loading || writing.current || olderRequest.current) return;
    const body = text.trim();
    if (!body) { setFlash(kind === 'note' ? 'اكتب الملاحظة الأول.' : 'اكتب التعليق الأول.'); return; }
    writing.current = true; setBusy(true); setFlash(null);
    try {
      const r = await api<ChatterRow>('POST', '/chatter/' + entityType + '/' + entityId, { kind, body });
      if (!live.current) return;
      setRows(prev => [{ ...r, author_name: r.author_name ?? me.user.name }, ...(prev ?? [])]);
      setText('');
      setFlash(kind === 'note' ? 'الملاحظة اتضافت.' : 'التعليق اتحفظ.');
    } catch (e) { if (live.current) setFlash(errorText(e)); } finally { writing.current = false; if (live.current) setBusy(false); }
  };

  // الخط الزمني: صفوف الشاتر + البنود الجاهزة من بره. لو فيه بنود من بره، صفوف النظام بتتخطى
  // لأنها بتوصف نفس الحدث اللي سجل المراجعة بيوصفه (وإلا كل تغيير كان بيظهر مرتين).
  const myHandle = 'user:' + me.user.id;
  const mayDelete = (r: ChatterRow) => writable && r.kind !== 'system' && (r.author === myHandle || me.user.role === 'owner' || me.user.role === 'admin');
  const del = async (id: string) => {
    if (!writable || !visible || loading || writing.current || olderRequest.current) return;
    writing.current = true; setBusy(true); setFlash(null);
    try {
      await api('DELETE', '/chatter/' + entityType + '/' + entityId + '/' + id);
      if (!live.current) return;
      setRows(prev => (prev ?? []).filter(r => r.id !== id));
      setFlash('التعليق اتشال من السجل.');
    } catch (e) { if (live.current) setFlash(errorText(e)); } finally { writing.current = false; if (live.current) setBusy(false); }
  };
  const hasExtra = !!extra?.length;
  /** مدخل `actor` مش تغيير حقل: بيبقى سطر الصاحب، فمش بيتعرض في قايمة الفروق. */
  const diffMeta = (meta: ChatterRow['meta']) => meta?.filter(m => m.field !== 'actor') ?? null;
  const timeline = [
    ...(rows ?? []).filter(r => !(hasExtra && r.kind === 'system')).map(r => ({ key: r.kind + r.id, id: r.id as string | null, canDelete: mayDelete(r), at: r.created_at, kind: r.kind, text: r.body, meta: diffMeta(r.meta), author: r.author_name ?? (r.kind === 'system' ? 'النظام' : 'مستخدم مش معروف') })),
    ...(extra ?? []).map(x => ({ key: 'x' + x.id, id: null as string | null, canDelete: false, at: x.at, kind: (x.note ? 'note' : 'event') as 'note' | 'event', text: x.text, meta: null, author: null })),
  ].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));

  return <section className="chatter" {...RTL} aria-label={title}>
    <h4>{title}</h4>
    {writable&&<div className="chatter-composer">
      <div className="chatter-tabs" role="group" aria-label="نوع المدخل">
        <button type="button" aria-pressed={kind === 'message'} className={kind === 'message' ? 'wahy-selected' : 'billing-secondary'} disabled={busy} onClick={() => setKind('message')}>تعليق عام</button>
        <button type="button" aria-pressed={kind === 'note'} className={kind === 'note' ? 'wahy-selected' : 'billing-secondary'} disabled={busy} onClick={() => setKind('note')}>ملاحظة داخلية</button>
      </div>
      <TextArea className="chatter-field" label={kind === 'note' ? 'ملاحظة داخلية' : 'تعليق عام'} value={text} maxLength={4000} disabled={busy} reason={busy ? 'جاري الإرسال — استنى لحد ما يخلص.' : null} placeholder={kind === 'note' ? 'ملاحظة للفريق، مش بتظهر للأسرة.' : 'تعليق مسجل على المستند.'} onChange={setText} />
      <div className="chatter-actions">
        <ActionButton shape="legacy" reasonVisible={false} className="primary-action" label={kind === 'note' ? 'إضافة الملاحظة' : 'إرسال التعليق'} action={{ visible: true, allowed: !(busy || olderBusy || loading || !text.trim()) }} onClick={() => void send()} />
        {text && !busy && <LinkButton type="button" onClick={() => { setText(''); setFlash(null); }}>مسح</LinkButton>}
      </div>
      {flash && <p role="status" className="hint">{flash}</p>}
    </div>}
    {loading ? <LoadingState variant="text" className="hint" label="جارٍ تحميل السجل…" />
      : error ? <FormNotices items={[{ key: 'error', tone: 'neutral', role: 'alert', content: error }]} />
        : timeline.length === 0 ? <p className="hint">{emptyHint}</p> : null}
    {rows !== null && timeline.length > 0 && <ol ref={listRef} className="chatter-list" hidden={loading || !!error} style={loading || error ? { display: 'none' } : undefined}
      onScroll={e => { if (visible && !loading && !error) scrollTop.current = e.currentTarget.scrollTop; }}>
      {!loading && !error && timeline.map(item => <li key={item.key} className={'chatter-item chatter-' + item.kind}>
              <time dateTime={item.at}>{formatInstant(item.at, undefined, 'مش متاح')}</time>
              {KIND_LABEL[item.kind as ChatterRow['kind']] && <span className="chatter-kind">{KIND_LABEL[item.kind as ChatterRow['kind']]}</span>}
              <span className="chatter-body">{item.author ? <><b>{item.author}</b> — </> : null}{item.text}</span>
              {item.meta && item.meta.length > 0 && <dl className="chatter-meta">{item.meta.map(m => <div key={m.field} className="chatter-meta-row">
                <dt>{m.label}</dt>
                <dd>{m.from !== null && m.from !== undefined && m.from !== '' ? <>من <span className="chatter-value">{m.from}</span> إلى <span className="chatter-value">{m.to ?? 'غير متاح'}</span></> : (m.to ?? 'غير متاح')}</dd>
              </div>)}</dl>}
              {item.canDelete && item.id && <ActionButton shape="legacy" reasonVisible={false} className="link chatter-delete" label="حذف" action={{ visible: true, allowed: !(busy || olderBusy || loading) }} onClick={() => void del(item.id!)} />}
            </li>)}</ol>}
    {!loading && !error && next && <ActionButton shape="legacy" reasonVisible={false} className="link" label={olderBusy ? 'جارٍ تحميل الأقدم…' : 'عرض الرسائل الأقدم'} action={{ visible: true, allowed: !(!visible || busy || olderBusy) }} onClick={() => void loadOlder()} />}
    {!loading && !error && olderError && <FormNotices items={[{ key: 'older-error', tone: 'neutral', role: 'alert', content: olderError }]} />}
  </section>;
}
