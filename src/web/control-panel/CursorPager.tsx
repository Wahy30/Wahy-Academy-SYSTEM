import type { ReactNode } from 'react';
import { Pager } from './Pager';

/** بيانات الترقيم بالـcursor: الشاشة بتعرف صفحتها الحالية والـcursor الجاي، ومش بتعرف إجمالي. */
export type CursorPagerProps = { count: number; next: string | null; onBack: () => void; onNext: (cursor: string) => void; label?: ReactNode };
/** خصائص قديمة كانت بتتحكم في شكل الزرار — بتتقبل وتتجاهل: الشكل بقى واحد من `Pager`. */
type LegacyPresentation = { className?: string; previousClassName?: string; nextClassName?: string; reasonPrefix?: string; combinedReason?: boolean };

/**
 * غلاف رفيع على `Pager` الواحد: بيحوّل حالة الـcursor لـ«السابق/التالي/النص» وبس.
 * مفيش ترقيم تاني في السيستم — أي شاشة عندها cursor بتستخدم ده أو `Pager` مباشرة.
 */
export function CursorPager({ count, next, onBack, onNext, label, className }: CursorPagerProps & LegacyPresentation) {
  const pager = <Pager label={label ?? <>صفحة {(count + 1).toLocaleString('ar-EG-u-nu-latn')}</>} canPrev={count > 0} canNext={!!next} onPrev={onBack} onNext={() => { if (next) onNext(next); }} />;
  return className ? <div className={className}>{pager}</div> : pager;
}
/** توافق للأسماء القديمة في شاشات الفلوس: نفس الكومبوننت، مش نسخة تانية. */
export function BillingCursorPager(props: CursorPagerProps & LegacyPresentation) { return <CursorPager {...props} />; }
