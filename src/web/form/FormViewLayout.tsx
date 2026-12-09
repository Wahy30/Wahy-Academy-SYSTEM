import { useRef, type ReactNode } from 'react';
import './form.css';
import { useDeclareFlushChrome, useMarkFlushFill } from './pageChrome';

export type FormViewLayoutProps = { children: ReactNode; statusbar?: ReactNode; aside?: ReactNode; dir?: 'rtl' | 'ltr';
  /** كثافة الكونترول: comfortable (٤٤px) أو compact (٣٢px على الديسكتوب، ٤٤px على الموبايل). */
  density?: 'comfortable' | 'compact';
  /** الصفحة صفحة سجل — بتاخد شكل أودو حتى لو مفيش شريط حالة ولا شاتر. */ record?: boolean;
  /** شريط التنبيهات (FormNotices) تحت شريط الحالة وفوق الورقة. */ notices?: ReactNode;
  /** إطار الصفحة اللازق (بادينج main = 0). الافتراضي: نفس قرار شكل السجل. شاشة فورم بخطوات بتقوله false. */ flush?: boolean };

/** Layout only: the caller supplies authorized content and owns record state. */
export function FormViewLayout({ children, statusbar, aside, notices, dir = 'rtl', record, flush, density }: FormViewLayoutProps) {
  const hasAside = aside != null && typeof aside !== 'boolean';
  const hasStatusbar = statusbar != null && typeof statusbar !== 'boolean';
  // قرار 7 ديسمبر (فحص بصري على 1440): الشكل مربوط بالسجل نفسه مش بحاجة اختيارية جواه.
  // ربطه بالشريط أو الشاتر كان بيخلي سجل من غير شريط ياخد شكل كارت بهامش رمادي.
  const isRecord = record ?? (hasStatusbar || hasAside);
  // شاشة السجل بتطلب إطار الصفحة اللازق من الشل (بادينج main = 0) — مش form.css هو اللي يستنتجه.
  // عيب 8 ديسمبر: شاشة فورم بخطوات (زي إصدار فاتورة) مش شاشة سجل — الشل كان بيديها معاملة
  // الليست (full-bleed) فالهيدر بيتقص لـ1px والعنوان مايبانش. الشاشة بتقول flush={false}.
  const wantsFlush = flush ?? isRecord;
  useDeclareFlushChrome(wantsFlush);
  const rootRef = useRef<HTMLDivElement>(null);
  useMarkFlushFill(rootRef, wantsFlush);
  return <div ref={rootRef} className="wahy-form-view" dir={dir} data-record={isRecord || undefined} data-form-density={density}><div className="wahy-form-layout" data-has-aside={hasAside}>
    <div className="wahy-form-main" dir={dir}>
      {hasStatusbar && <div className="wahy-form-statusbar-slot">{statusbar}</div>}
      <div className="wahy-form-sheet-background">{notices != null && typeof notices !== 'boolean' && <div className="wahy-form-notices-slot">{notices}</div>}{children}</div>
    </div>
    {hasAside && <div className="wahy-form-aside" dir={dir}>{aside}</div>}
  </div></div>;
}
