// عمود الشاتر على شاشات السجل (طلب أحمد 3 ديسمبر، تصميم أودو): 360px جانب المحتوى على الديسكتوب،
// وبلوك بعرض الشاشة تحت المحتوى على الموبايل — مطوي افتراضيًا لأن الفورم أهم من السجل على شاشة صغيرة.
import { useEffect, useState } from 'react';
import type { Me } from '../../../web/api';
import { can } from '../../../web/access';
import { Chatter, type ChatterExtra } from './Chatter';

const WIDE = '(min-width: 1024px)';

export function ChatterAside({ me, entityType, entityId, extra, title }: {
  me: Me; entityType: string; entityId: string; extra?: ChatterExtra[]; title?: string;
}) {
  // QA 5 ديسمبر 2026: المبيعات مالهاش chatter.read، فالسجل كان بيتبعت وياخد 403 ويطلع برسالة
  // «حسابك ملوش صلاحية يعمل العملية دي» — اللي بتتقري كأنها محاولة تنفيذ فاشلة. السطح ده بيتخفي بالكامل.
  if (!can(me, 'chatter.read')) return null;
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(WIDE).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(WIDE);
    if (!mq) return;
    const on = () => setWide(mq.matches);
    on(); mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  const [open, setOpen] = useState(wide);
  useEffect(() => { setOpen(wide); }, [wide]);
  return <aside className="record-aside" aria-label={title ?? 'سجل التغييرات والملاحظات'}>
    {!wide && <button type="button" className="record-aside-toggle" aria-expanded={open} onClick={() => setOpen(o => !o)}>
      {open ? 'إخفاء سجل التغييرات والملاحظات' : 'سجل التغييرات والملاحظات'}
    </button>}
    {open && <Chatter me={me} entityType={entityType} entityId={entityId} extra={extra} {...(title ? { title } : {})} />}
  </aside>;
}
