import type { ReactNode } from 'react';
import './form-section.css';

/**
 * عنوان سكشن/بانل جوّه فورم: نفس كاريير عنوان القسم بتاع `FormSection` (`.wahy-section-title` =
 * `.wahy-form-section-legend` في `form-section.css`)، فالسكيل بيتحدد من التوكنز في الكومبوننت.
 *
 * السبب: قاعدة عامة زي `[data-form-density] :where(h3)` (0,1,0) بتخسر قدام أي قاعدة أخص
 * (`.config-panel h3` 0,1,1) — يعني الـattribute على جذر الشاشة مش ضمان. أي عنوان محتاج سكيل
 * لازم يتحمّل على الكومبوننت، مش على سيليكتور.
 */
export function SectionTitle({ children, id, className }: { children: ReactNode; id?: string; className?: string }) {
  return <h3 id={id} className={className ? `wahy-section-title ${className}` : 'wahy-section-title'}>{children}</h3>;
}
