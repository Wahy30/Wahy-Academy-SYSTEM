import { Pager, cursorPagerProps, type CursorPagerInput } from './Pager';

/**
 * بيانات الترقيم بالـcursor: الشاشة بتعرف صفحتها الحالية والـcursor الجاي.
 * ولو معاها إجمالي السيرفر (from/to/total) بتعتّه، فيبقى النص «١-٨٠ من ٢٣١» زي الفواتير بالظبط.
 */
export type CursorPagerProps = CursorPagerInput;
/** خصائص قديمة كانت بتتحكم في شكل الزرار — بتتقبل وتتجاهل: الشكل بقى واحد من `Pager`. */
type LegacyPresentation = { className?: string; previousClassName?: string; nextClassName?: string; reasonPrefix?: string; combinedReason?: boolean };

/**
 * غلاف رفيع على `Pager` الواحد: بيحوّل حالة الـcursor لـ«السابق/التالي/النص» وبس.
 * مفيش ترقيم تاني في السيستم — أي شاشة عندها cursor بتستخدم ده أو `Pager` مباشرة.
 */
export function CursorPager({ className, ...props }: CursorPagerProps & LegacyPresentation) {
  const pager = <Pager {...cursorPagerProps(props)} />;
  return className ? <div className={className}>{pager}</div> : pager;
}
/** توافق للأسماء القديمة في شاشات الفلوس: نفس الكومبوننت، مش نسخة تانية. */
export function BillingCursorPager(props: CursorPagerProps & LegacyPresentation) { return <CursorPager {...props} />; }
