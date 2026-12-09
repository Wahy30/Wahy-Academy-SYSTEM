import { createContext, useContext, useId, type ReactNode } from 'react';
import './form.css';

/**
 * علامة الحقل الإجباري (النجمة) — المكان الوحيد اللي بيرسمها.
 *
 * المشكلة اللي بتحلها: `FormField` بيرسم النجمة لما ياخد `required`، وحقل زي `DateField` بياخد
 * `required` ويرسمها كمان. لو الحقل ده اتحط جوّه `FormField` تبقى نجمتين على خانة واحدة.
 * الحل مش شرط في كل حقل يعرف هو فين: `FormField` بيعلن جوّه إنه هو صاحب العلامة، والعلامة اللي
 * بتلاقي نفسها جوّه بتسيب الرسم له. فمهما كان التركيب، النجمة تطلع مرة واحدة.
 *
 * مكانها هنا مش في ملف لوحده: العلامة جزء من بدائية الحقل نفسها، و`FormField` مسجّل في حارس الطبقات
 * كطبقة ١ — فـ`components.tsx` (طبقة ١) بيستوردها من هنا من غير أي توسيع للحارس.
 *
 * `aria-hidden`: النجمة علامة بصرية بحتة؛ الحقل نفسه بيعلن `required` للمتصفح وقارئ الشاشة.
 */
export const RequiredMarkContext = createContext(false);

export function RequiredMark() {
  const ownedByField = useContext(RequiredMarkContext);
  if (ownedByField) return null;
  return <span className="wahy-form-field-required" aria-hidden="true">{'\u00a0*'}</span>;
}

export type FormFieldProps = {
  /** الليبل الظاهر. اختياري **بس** لما الحقل نفسه عنده `aria-label` (زي حقل جوه خلية جدول ليبلها بره). */
  label?: ReactNode;
  /** كلاس إضافي على غلاف الحقل — لتخطيط الشاشة (زي خلية عريضة في شبكة فورم). */
  className?: string;
  children: ReactNode;
  htmlFor?: string;
  required?: boolean;
  help?: ReactNode;
  error?: ReactNode;
  /** الليبل يفضل في شجرة الوصول وميتقراش بالعين — للحقل اللي عنوان العمود هو ليبلّه الحقيقي (خلية جدول). */
  labelHidden?: boolean;
  /** 'inline' = الليبل بيلف الحقل في سطر واحد (شريط فلتر أو حوار) — نفس الـmarkup اللي الشاشات كانت بتكتبه بإيدها. */
  layout?: 'stacked' | 'inline';
  /** كلاس على نص الليبل نفسه (زي `.cp-search-label` اللي بيخفيه بصريًا). */
  labelClassName?: string;
};

/**
 * Layout and messages only; native validation, value and aria-invalid remain on the supplied control.
 * ٨ ديسمبر ٢٠٢٦: الليبل بقى اختياري — لما يغيب بنشيل عنصر الليبل بالكامل (مش ليبل فاضي)
 * والعمود بيتحوّل لعمود واحد بـ`data-no-label`، عشان الحقل ما يقعش في عمود الليبل الغايب.
 */
export function FormField({ label, children, htmlFor, required, help, error, labelHidden, className, layout = 'stacked', labelClassName }: FormFieldProps) {
  const labelId = useId(), helpId = (htmlFor || labelId) + '-help', errorId = (htmlFor || labelId) + '-error';
  const description = [help != null ? helpId : null, error != null ? errorId : null].filter(Boolean).join(' ') || undefined;
  const hasLabel = label != null && label !== '';
  // النجمة من `RequiredMark`: المكان الوحيد اللي بيرسمها. الحقل اللي بيرسمها بنفسه (زي DateField)
  // وبيتحط جوّه FormField بيسيب الرسم هنا، فمستحيل تطلع نجمتين على خانة واحدة.
  const caption = <>{label}{hasLabel && required && <RequiredMark />}</>;
  // الليبل المخفي بصريًا بيفضل في DOM وبيفضل بيسمّي الحقل؛ الإخفاء بصري بس — مش `display:none`.
  const labelClass = labelHidden ? 'wahy-form-field-label wahy-form-field-label-hidden' : 'wahy-form-field-label';
  const group = hasLabel && !htmlFor;
  // الليبل بيلف الحقل: نفس اللي شاشات الفلاتر والحوارات كانت بتكتبه بإيدها — مفيش صندوق جديد حوالين الحقل،
  // ومفيش نجمة «مطلوب» (الشاشة كانت بتكتب اللابل نص عادي، ونجمة زيادة = تغيير شكل).
  if (layout === 'inline') return <label className={className} htmlFor={htmlFor}>
    {hasLabel ? <span className={labelClassName} id={htmlFor ? undefined : labelId}>{label}</span> : null}
    {children}
    {help != null && <span className="wahy-form-field-help" id={helpId}>{help}</span>}
    {error != null && <span className="wahy-form-field-error" id={errorId}>{error}</span>}
  </label>;
  return <div className={className ? `wahy-form-field ${className}` : 'wahy-form-field'} data-no-label={hasLabel ? undefined : ''} role={group ? 'group' : undefined} aria-labelledby={group ? labelId : undefined} aria-describedby={group ? description : undefined}>
    {hasLabel ? (htmlFor ? <label className={labelClass} htmlFor={htmlFor}>{caption}</label> : <span className={labelClass} id={labelId}>{caption}</span>) : null}
    <div className="wahy-form-field-value"><RequiredMarkContext.Provider value={true}>{children}</RequiredMarkContext.Provider>
      {help != null && <div className="wahy-form-field-help" id={helpId}>{help}</div>}
      {error != null && <div className="wahy-form-field-error" id={errorId}>{error}</div>}
    </div>
  </div>;
}
