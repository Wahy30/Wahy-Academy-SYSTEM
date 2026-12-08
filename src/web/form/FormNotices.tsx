import type { ReactNode, Ref } from 'react';
import './form.css';

/**
 * شريط التنبيهات تحت شريط الحالة وفوق المستند (شكل أودو: «You have outstanding payments…»).
 * مكوّن عام لأي شاشة سجل: كل تنبيه سطر بلون حسب نوعه، وممكن يكون جنبه زرار إجراء واحد.
 * عرض بس: الشاشة هي اللي بتقرر إيه يظهر ومين مسموحله بالإجراء.
 */
export type FormNoticeTone = 'neutral' | 'reports' | 'config' | 'info' | 'success' | 'warning' | 'danger';
export type FormNotice = {
  key: string;
  content: ReactNode;
  /** `neutral` = نفس شكل `.billing-notice` القديم بالبكسل (قرار المالك ٨ ديسمبر ٢٠٢٦: التعميم مش بيغيّر شكل حاجة). */
  tone?: FormNoticeTone;
  /** الدور اللي قارئ الشاشة بيقراه: status للتحديثات، alert للأخطاء، note للمعلومة الثابتة. */
  role?: 'status' | 'alert' | 'note';
  action?: ReactNode;
  /** خصائص `data-*` على عنصر التنبيه — للشاشات اللي بتتست أو بتتقاس بالـselector (زي `data-zero-spend`). */
  data?: Record<string, string | number | undefined>;
};

export function FormNotices({ items, label = 'تنبيهات السجل', focusRef, tabIndex }: {
  items: (FormNotice | null | false | undefined)[];
  label?: string;
  /** مرجع على الحاوية — للشاشات اللي بتعمل فوكس على التنبيه بعد إجراء (نفس سلوك `<p ref>` القديم). */
  focusRef?: Ref<HTMLDivElement>;
  /** ترتيب التاب للحاوية لما تكون هدف فوكس. */
  tabIndex?: number;
}) {
  const list = items.filter((n): n is FormNotice => !!n);
  if (list.length === 0) return null;
  return <div className="wahy-form-notices" aria-label={label} ref={focusRef} tabIndex={tabIndex}>
    {list.map(n => <div key={n.key} className="wahy-form-notice" data-tone={n.tone ?? 'info'} role={n.role ?? 'note'} {...n.data}>
      <div className="wahy-form-notice-text">{n.content}</div>
      {n.action != null && n.action !== false && <div className="wahy-form-notice-action">{n.action}</div>}
    </div>)}
  </div>;
}
