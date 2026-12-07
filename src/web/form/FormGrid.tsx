import type { CSSProperties, ReactNode } from 'react';
import './form.css';

export type FormGridItem = { key: string; content: ReactNode; span?: number };

/** Omit span for a full-width group. Positive integer spans are clamped to the CSS grid's track count. */
export function FormGrid({ items }: { items: readonly FormGridItem[] }) {
  return <div className="wahy-form-grid"><div className="wahy-form-grid-tracks">{items.map(({ key, content, span }) => {
    const validSpan = typeof span === 'number' && Number.isSafeInteger(span) && span > 0;
    return <div key={key} className="wahy-form-grid-item" data-span={validSpan} style={validSpan ? { '--wahy-form-span': span } as CSSProperties : undefined}>{content}</div>;
  })}</div></div>;
}
