import type { ReactNode } from 'react';

/**
 * مجموعة حقول بتتعطّل مع بعض: `<fieldset disabled>` من غير عنوان.
 *
 * الفرق عن `FormSection`: دي مش قسم فورم ومش بترسم إطار ولا عنوان ولا مسافات — هي غلاف
 * `disabled` بينقل لكل جوّاها (سيمانтика HTML). الشكل والمسافات بيفضلوا زي ما الشاشة كاتبتهم،
 * عشان كده الماركب الناتج مطابق حرفيًا لأي `<fieldset disabled>` مكتوب بإيد: نفس الوسم ونفس
 * الخصائص، ومفيش كلاس ولا ستايل بيتضاف.
 */
export function FieldGroup({ children, disabled, className }: { children: ReactNode; disabled?: boolean; className?: string }) {
  return <fieldset disabled={disabled} className={className}>{children}</fieldset>;
}
