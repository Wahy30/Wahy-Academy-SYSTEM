import { useContext, type ReactNode } from 'react';
import { ListLayoutCtx } from './page-description';
import './ViewContainer.css';

/** Presentation only. List mode preserves the feature's existing layout; form mode removes its outer width cap. */
export function ViewContainer({ view, className, dir = 'rtl', children }: { view: 'form' | 'list'; className?: string; dir?: 'rtl' | 'ltr'; children: ReactNode }) {
  return <section className={'wahy-view-container' + (className ? ' ' + className : '')} data-view={view} dir={dir}>{children}</section>;
}

/**
 * حاوية الشاشة: الشاشة بتعلن كلاسها وهي في صفحة ليست ولا لأ من نفسها (ListLayoutCtx)،
 * بدل ما CSS يمسك أي عنصر اسمه فيه "-screen" من برّه.
 * بترندر نفس العنصر بنفس الكلاس بالحرف — الشكل ما بيتغيّرش.
 */
export function ScreenContainer({ className, dir, label, as: Tag = 'section', width, maxWidth, children }: {
  className: string; dir?: 'rtl' | 'ltr'; label?: string; as?: 'section' | 'div';
  /** نوع عرض الشاشة (قرار أحمد 8 ديسمبر 2026): ثلاثة أنواع بس، ومفيش max-width في ملف شاشة بعد كده.
   *  bleed = ليست بعرض الشاشة · wide = شاشات بعرض الشاشة (جداول عريضة) · reading = عرض القراية ٨٦rem. */
  width?: 'bleed' | 'wide' | 'reading';
  /** استثناء معلَن هنا (مش في الشاشة) لشاشة عرضها مختلف — زي decisionMetrics بـ٨٠rem. */
  maxWidth?: string;
  children: ReactNode;
}) {
  const list = useContext(ListLayoutCtx);
  return <Tag className={className} dir={dir} aria-label={label} data-density={list ? 'list' : undefined} data-width={width} style={maxWidth ? { maxWidth } : undefined}>{children}</Tag>;
}
