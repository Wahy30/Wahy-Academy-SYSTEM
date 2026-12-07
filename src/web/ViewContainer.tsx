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
export function ScreenContainer({ className, dir, label, as: Tag = 'section', children }: {
  className: string; dir?: 'rtl' | 'ltr'; label?: string; as?: 'section' | 'div'; children: ReactNode;
}) {
  const list = useContext(ListLayoutCtx);
  return <Tag className={className} dir={dir} aria-label={label} data-density={list ? 'list' : undefined}>{children}</Tag>;
}
