import type { ReactNode } from 'react';
import './ViewContainer.css';

/** Presentation only. List mode preserves the feature's existing layout; form mode removes its outer width cap. */
export function ViewContainer({ view, className, dir = 'rtl', children }: { view: 'form' | 'list'; className?: string; dir?: 'rtl' | 'ltr'; children: ReactNode }) {
  return <section className={'wahy-view-container' + (className ? ' ' + className : '')} data-view={view} dir={dir}>{children}</section>;
}
