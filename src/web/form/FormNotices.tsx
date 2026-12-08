import type { ReactNode } from 'react';
import './form.css';

/**
 * شريط التنبيهات تحت شريط الحالة وفوق المستند (شكل أودو: «You have outstanding payments…»).
 * مكوّن عام لأي شاشة سجل: كل تنبيه سطر بلون حسب نوعه، وممكن يكون جنبه زرار إجراء واحد.
 * عرض بس: الشاشة هي اللي بتقرر إيه يظهر ومين مسموحله بالإجراء.
 */
export type FormNoticeTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';
export type FormNotice = {
  key: string;
  content: ReactNode;
  /** `neutral` = نفس شكل `.billing-notice` القديم بالبكسل (قرار المالك ٨ ديسمبر ٢٠٢٦: التعميم مش بيغيّر شكل حاجة). */
  tone?: FormNoticeTone;
  /** الدور اللي قارئ الشاشة بيقراه: status للتحديثات، alert للأخطاء، note للمعلومة الثابتة. */
  role?: 'status' | 'alert' | 'note';
  action?: ReactNode;
};

export function FormNotices({ items, label = 'تنبيهات السجل' }: { items: (FormNotice | null | false | undefined)[]; label?: string }) {
  const list = items.filter((n): n is FormNotice => !!n);
  if (list.length === 0) return null;
  return <div className="wahy-form-notices" aria-label={label}>
    {list.map(n => <div key={n.key} className="wahy-form-notice" data-tone={n.tone ?? 'info'} role={n.role ?? 'note'}>
      <div className="wahy-form-notice-text">{n.content}</div>
      {n.action != null && n.action !== false && <div className="wahy-form-notice-action">{n.action}</div>}
    </div>)}
  </div>;
}
