import { useId, type ReactNode, type Ref } from 'react';
import { FormField } from './FormField';
import './form.css';

/**
 * الاسم: `label` ظاهر، أو `ariaLabel` لقارئ الشاشة لما الليبل بيترسم بره الحقل (عمود تاني في الجدول).
 * **واحد منهم على الأقل إلزامي** — حقل من غير اسم خالص مالوش معنى لقارئ الشاشة.
 */
type TextFieldName = { label: ReactNode; ariaLabel?: string } | { label?: undefined; ariaLabel: string };

/** الخصائص المشتركة بين الحقل القابل للكتابة وحقل القراءة. */
type TextFieldBase = {
  value: string;
  id?: string;
  name?: string;
  /** كلاس إضافي على غلاف الحقل — لتخطيط الشاشة، مش لتغيير شكل الحقل. */
  className?: string;
  type?: 'text' | 'number' | 'email' | 'tel' | 'search' | 'password' | 'url';
  inputMode?: 'text' | 'numeric' | 'decimal' | 'tel' | 'email' | 'search' | 'url';
  placeholder?: string;
  dir?: 'ltr' | 'rtl' | 'auto';
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
  maxLength?: number;
  /** أقل عدد حروف يقبله المتصفح (`minLength`) — التحقق الأصلي، مفيش تحقق خاص في الحقل. */
  minLength?: number;
  /** نمط التحقق الأصلي للمتصفح (`pattern`) — الحقل بيمرّره للمتصفح ومش بيعمل تحقق خاص بيه. */
  pattern?: string;
  min?: number | string;
  max?: number | string;
  step?: number | string;
  autoComplete?: string;
  help?: ReactNode;
  error?: ReactNode;
  /** سبب التعطيل: نص ظاهر + موصول بالحقل بـ`aria-describedby`. */
  reason?: string | null;
  /** اسم لقارئ الشاشة لما الليبل الظاهر مش كفاية (حقل جوه خلية جدول). */
  ariaLabel?: string;
  /** الليبل يفضل مقروء لقارئ الشاشة وميتعرضش — للحقل اللي عنوان عمود الجدول هو ليبلّه. */
  labelHidden?: boolean;
  onBlur?: () => void;
  /** مرجع مباشر على `<input>` نفسه — للفوكس على الحقل الغلط عند الخطأ. */
  inputRef?: Ref<HTMLInputElement>;
  /** 'inline' = الليبل بيلف الحقل (شريط فلتر/حوار) — نفس ماركب الشاشة القديم بالحرف. */
  layout?: 'stacked' | 'inline';
  /** كلاس على نص الليبل نفسه. */
  labelClassName?: string;
  /** معرّف عنصر شرح برّه الحقل (زي سبب تعطيل مربوط بخانة) — بيتضاف لـ`aria-describedby` بتاع الحقل. */
  describedBy?: string;
  /** نص التلميح اللي بيظهر عند الوقوف بالماوس — للسبب اللي الشاشة بتشرحه برّه الحقل. */
  title?: string;
  /** سمات إضافية على عنصر `<input>` نفسه — للسمات اللي التستات أو المتصفح بيدوروا عليها (`data-*`). */
  inputAttrs?: Record<string, string | undefined>;
  /** عنصر جوّه الحقل في آخره (زرار «إظهار» في حقل كلمة السر) — الكومبوننت بيملك مكانه، الشاشة بتملك شكله. */
  trailing?: ReactNode;
};

/**
 * حقل قراءة (`readOnly`): مفيش `onChange` خالص. تمرير `onChange` مع `readOnly` **مرفوض في الـtypes** —
 * حقل «قراءة» بيستقبل كتابة ده تناقض، والسماح بيه بيفتح باب إن حد يكتب على قيمة مش ملكه.
 */
type ReadOnlyTextFieldProps = TextFieldBase & TextFieldName & { readOnly: true; onChange?: never };

/** الحقل العادي: `onChange` إلزامي — حقل قابل للكتابة من غير هاندلر = حقل ميت. */
type EditableTextFieldProps = TextFieldBase & TextFieldName & { readOnly?: boolean; onChange: (value: string) => void };

export type TextFieldProps = ReadOnlyTextFieldProps | EditableTextFieldProps;

/**
 * حقل نص مشترك (Layer 2). **غلاف حوالى `FormField`** — الليبل و`htmlFor` والتلميح والخطأ ملكه،
 * والحقل هنا بيملك `<input>` والوصف بتاعه بس. مفيش منطق تحقق مكرر: `invalid` جاي من الشاشة.
 *
 * ٨ ديسمبر ٢٠٢٦: `onChange` بقى اختياري في حالة `readOnly` بس (كان إلزامي فما كانش فيه حقل قراءة)،
 * و`inputRef` بتنقل المرجع لـ`<input>`، و`label` بقى اختياري لما فيه `ariaLabel`،
 * و`type` قبل `url`، و`pattern`/`minLength` بيتنقلوا زي `maxLength`.
 */
export function TextField({ label, value, onChange, id, name, type = 'text', inputMode, placeholder, dir, required, disabled, readOnly, invalid, autoFocus, maxLength, minLength, pattern, min, max, step, autoComplete, help, error, describedBy: extraDescribedBy, title, reason, ariaLabel, labelHidden, onBlur , inputRef, layout, labelClassName, inputAttrs, trailing }: TextFieldProps) {
  const auto = useId();
  const fieldId = id ?? auto;
  const reasonId = fieldId + '-reason';
  // نفس معرّفات `FormField` (بيبنيها من htmlFor) — الحقل بيعيد استخدامها بدل ما يعمل وصف تاني.
  // ٩ ديسمبر ٢٠٢٦: `describedBy` بتربط الحقل بعنصر شرح برّه (زي سبب تعطيل)، و`title` بيدي نفس السبب بالماوس.
  const describedBy = [reason ? reasonId : null, help != null ? fieldId + '-help' : null, error != null ? fieldId + '-error' : null, extraDescribedBy ?? null].filter(Boolean).join(' ') || undefined;
  const control = <input {...inputAttrs} id={fieldId} name={name} type={type} inputMode={inputMode} value={value} placeholder={placeholder} dir={dir}
      required={required} disabled={disabled} readOnly={readOnly} autoFocus={autoFocus} maxLength={maxLength} minLength={minLength} pattern={pattern}
      min={min} max={max} step={step} autoComplete={autoComplete} aria-label={ariaLabel} ref={inputRef}
      aria-invalid={invalid || error != null ? true : undefined} aria-describedby={describedBy} title={title}
      onChange={(e) => onChange?.(e.target.value)} onBlur={onBlur} />;
  return <FormField label={label} htmlFor={fieldId} required={required} help={help} error={error} labelHidden={labelHidden} layout={layout} labelClassName={labelClassName}>
    {trailing ? <span className="wahy-field-with-trailing">{control}<span className="wahy-field-trailing">{trailing}</span></span> : control}
    {reason && <span className="hint" id={reasonId}>{reason}</span>}
  </FormField>;
}
