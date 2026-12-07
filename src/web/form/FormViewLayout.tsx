import type { ReactNode } from 'react';
import './form.css';

export type FormViewLayoutProps = { children: ReactNode; statusbar?: ReactNode; aside?: ReactNode; dir?: 'rtl' | 'ltr' };

/** Layout only: the caller supplies authorized content and owns record state. */
export function FormViewLayout({ children, statusbar, aside, dir = 'rtl' }: FormViewLayoutProps) {
  const hasAside = aside != null && typeof aside !== 'boolean';
  const hasStatusbar = statusbar != null && typeof statusbar !== 'boolean';
  // شاشة سجل كاملة (فيها شريط حالة أو شاتر) بتاخد شكل أودو: لازقة في شريط التحكم وبعرض المساحة كلها وبطولها.
  const record = hasStatusbar || hasAside;
  return <div className="wahy-form-view" dir={dir} data-record={record || undefined}><div className="wahy-form-layout" data-has-aside={hasAside}>
    <div className="wahy-form-main" dir={dir}>
      {hasStatusbar && <div className="wahy-form-statusbar-slot">{statusbar}</div>}
      <div className="wahy-form-sheet-background">{children}</div>
    </div>
    {hasAside && <div className="wahy-form-aside" dir={dir}>{aside}</div>}
  </div></div>;
}
