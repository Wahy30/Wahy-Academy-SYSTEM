import { createElement, type ReactNode } from 'react';
import './form-section.css';

/**
 * عنوان سكشن/بانل جوّه فورم: نفس كاريير عنوان القسم بتاع `FormSection` (`.wahy-section-title` =
 * `.wahy-form-section-legend` في `form-section.css`)، فالسكيل بيتحدد من التوكنز في الكومبوننت.
 *
 * السبب: قاعدة عامة زي `[data-form-density] :where(h3)` (0,1,0) بتخسر قدام أي قاعدة أخص
 * (`.config-panel h3` 0,1,1) — يعني الـattribute على جذر الشاشة مش ضمان. أي عنوان محتاج سكيل
 * لازم يتحمّل على الكومبوننت، مش على سيليكتور.
 */
export function SectionTitle({ children, id, className, headingLevel = 3, size }: {
  children: ReactNode;
  id?: string;
  className?: string;
  /** مستوى العنوان — الافتراضي 3 (نفس `<h3>` النهاردة). 2/4 للساشات اللي كانت بتكتب الوسم بإيدها. */
  headingLevel?: 2 | 3 | 4;
  /** مقاس العنوان. من غيرها مفيش `data-size` خالص، فالماركب القديم زي ما هو. */
  size?: 'md' | 'sm';
}) {
  return createElement('h' + headingLevel, { id, className: className ? `wahy-section-title ${className}` : 'wahy-section-title', 'data-size': size }, children);
}
