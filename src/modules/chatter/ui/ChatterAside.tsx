// Keep existing record-layout breakpoint and initial lazy mobile fetch. Once opened,
// the same record's Chatter stays mounted when collapsed or resized.
import { useEffect, useId, useState } from 'react';
import type { Me } from '../../../web/api';
import { can } from '../../../web/access';
import { Chatter, type ChatterExtra } from './Chatter';

const WIDE = '(min-width: 1024px)';
type Props = { me: Me; entityType: string; entityId: string; extra?: ChatterExtra[]; title?: string };

export function ChatterAside(props: Props) {
  // The permission boundary owns no hooks; losing read access unmounts all record data.
  if (!can(props.me, 'chatter.read')) return null;
  return <ReadableAside key={JSON.stringify([props.me.user.id,props.entityType,props.entityId])} {...props} />;
}
function ReadableAside({ me, entityType, entityId, extra, title }: Props) {
  const panelId = useId();
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(WIDE).matches);
  const [open, setOpen] = useState(wide), [visited, setVisited] = useState(wide);
  useEffect(() => {
    const mq = window.matchMedia?.(WIDE);
    if (!mq) return;
    const on = () => { setWide(mq.matches); if (mq.matches) setVisited(true); setOpen(mq.matches); };
    on(); mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  const show = wide || open;
  return <aside className="record-aside" aria-label={title ?? 'سجل التغييرات والملاحظات'}>
    {!wide && <button type="button" className="record-aside-toggle" aria-expanded={show} aria-controls={panelId} onClick={() => { if (!open) setVisited(true); setOpen(v => !v); }}>
      {show ? 'إخفاء سجل التغييرات والملاحظات' : 'سجل التغييرات والملاحظات'}
    </button>}
    <div id={panelId} hidden={!show} style={show ? undefined : { display: 'none' }}>
      {(visited || show) && <Chatter me={me} entityType={entityType} entityId={entityId} extra={extra} {...(title ? { title } : {})} />}
    </div>
  </aside>;
}
