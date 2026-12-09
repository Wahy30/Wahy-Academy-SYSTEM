// Keep existing record-layout breakpoint and initial lazy mobile fetch. Once opened,
// keep the same composer mounted, but refresh the timeline on every actual reopen.
import { ActionButton } from '../../../web/ui';
import { useEffect, useId, useState } from 'react';
import type { Me } from '../../../web/api';
import { accessKey } from '../../../web/access';
import { Chatter,canReadChatter,type ChatterExtra } from './Chatter';

const WIDE = '(min-width: 1024px)';
export { canReadChatter, type ChatterExtra } from './Chatter';
type Props = { me: Me; entityType: string; entityId: string; extra?: ChatterExtra[]; title?: string; emptyHint?: string; presentation?: 'collapsible' | 'always'; refreshVersion?: number };

export function ChatterAside(props: Props) {
  // The permission boundary owns no hooks; losing read access unmounts all record data.
  if(!canReadChatter(props.me,props.entityType))return null;
  if(props.presentation==='always')return <aside><Chatter {...props}/></aside>;
  return <ReadableAside key={JSON.stringify([props.me.user.id,accessKey(props.me),props.entityType,props.entityId])} {...props} />;
}
function ReadableAside({ me, entityType, entityId, extra, title, emptyHint, refreshVersion: externalVersion = 0 }: Props) {
  const panelId = useId();
  const [{ wide, open, visited, refreshVersion }, setView] = useState(() => {
    const wide = typeof window !== 'undefined' && !!window.matchMedia?.(WIDE).matches;
    return { wide, open: wide, visited: wide, refreshVersion: 0 };
  });
  useEffect(() => {
    const mq = window.matchMedia?.(WIDE);
    if (!mq) return;
    const on = () => {
      const nextWide = mq.matches;
      setView(v => v.wide === nextWide ? v : { wide: nextWide, open: nextWide, visited: v.visited || nextWide, refreshVersion: v.refreshVersion + (!v.open && nextWide ? 1 : 0) });
    };
    on(); mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  const show = open;
  return <aside className="record-aside" aria-label={title ?? 'سجل التغييرات والملاحظات'}>
    {!wide && <ActionButton shape="legacy" reasonVisible={false} className="record-aside-toggle" aria-expanded={show} aria-controls={panelId} onClick={() => setView(v => ({ ...v, open: !v.open, visited: true, refreshVersion: v.refreshVersion + (v.open ? 0 : 1) }))} label={<>
      {show ? 'إخفاء سجل التغييرات والملاحظات' : 'سجل التغييرات والملاحظات'}
    </>} />}
    <div id={panelId} hidden={!show} style={show ? undefined : { display: 'none' }}>
      {(visited || show) && <Chatter me={me} entityType={entityType} entityId={entityId} extra={extra} visible={show} refreshVersion={refreshVersion + externalVersion} emptyHint={emptyHint} {...(title ? { title } : {})} />}
    </div>
  </aside>;
}
