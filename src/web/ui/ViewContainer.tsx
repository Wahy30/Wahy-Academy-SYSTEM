import { useContext, type HTMLAttributes, type ReactNode } from 'react';
import { ListLayoutCtx } from '../page-description';
import './ViewContainer.css';

/** مفتاح form/list بس — مش بيعلن عرض ولا بيشيل كلاس شاشة (قرار أحمد 8 ديسمبر 2026).
 *  الغلاف الخارجي دايمًا ScreenContainer: ScreenContainer (width + class) → ViewContainer (view) → المحتوى. */
export function ViewContainer({ view, dir = 'rtl', children }: { view: 'form' | 'list'; dir?: 'rtl' | 'ltr'; children: ReactNode }) {
  return <section className="wahy-view-container" data-view={view} dir={dir}>{children}</section>;
}

/**
 * حاوية الشاشة: الشاشة بتعلن كلاسها وهي في صفحة ليست ولا لأ من نفسها (ListLayoutCtx)،
 * بدل ما CSS يمسك أي عنصر اسمه فيه "-screen" من برّه.
 * بترندر نفس العنصر بنفس الكلاس بالحرف — الشكل ما بيتغيّرش.
 */
export function ScreenContainer({ className, dir, label, as: Tag = 'section', width, maxWidth, children, style, ...rest }: {
  className: string; dir?: 'rtl' | 'ltr'; label?: string; as?: 'section' | 'div';
  /** نوع عرض الشاشة (قرار أحمد 8 ديسمبر 2026): ثلاثة أنواع بس، ومفيش max-width في ملف شاشة بعد كده.
   *  bleed = ليست بعرض الشاشة · wide = شاشات بعرض الشاشة (جداول عريضة) · reading = عرض القراية ٨٦rem. */
  width?: 'bleed' | 'wide' | 'reading';
  /** استثناء معلَن هنا (مش في الشاشة) لشاشة عرضها مختلف — زي decisionMetrics بـ٨٠rem. */
  maxWidth?: string;
  children: ReactNode;
} & Omit<HTMLAttributes<HTMLElement>, 'className' | 'dir' | 'children'>) {
  const list = useContext(ListLayoutCtx);
  // أي attribute زيادة (زي data-form-density) بيوصل للعنصر زي ما الشاشة كتبته —
  // من غير ما الشاشة تفتح API جديد في الحاوية. الشكل الافتراضي ما بيتغيّرش لو مفيش attributes.
  return <Tag {...rest} className={className} dir={dir} aria-label={label} data-density={list ? 'list' : undefined} data-width={width} style={maxWidth ? { maxWidth, ...style } : style}>{children}</Tag>;
}
