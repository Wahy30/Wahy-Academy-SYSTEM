import { useCallback, useMemo, useState } from 'react';
import { focusField } from './focus';
import { noteHelpText, remainingFieldsText } from './messages';
import { emptyValidation, errorFor, fieldId, generalMessageAllowed, isBlank, validateFields, type FieldName, type FieldProblems, type FieldSpec, type FieldValues, type ValidationResult } from './validation';

/**
 * اللي الشاشة بتحطه على الخانة. حقن واحد (`{...form.field('name')}`) بيدي الحقل:
 * النجمة (`required`)، حالة الخطأ لقارئ الشاشة (`invalid`)، والرسالة تحت الخانة.
 */
export type FieldBinding = {
  id: string;
  name: string;
  required: boolean;
  invalid: true | undefined;
  /** الرسالة بالاسم اللي `TextField`/`TextArea`/`RadioField`/`CheckField` بياخدوه. */
  error: string | undefined;
  /** نفس الرسالة بالاسم القديم اللي `LabelSelect`/`DateField` بياخدوه — نشيلها لما الاسم يتوحّد. */
  message: string | undefined;
  /** الحد الأقصى للحروف — خانة نص حر بس (`note` في الوصف)، ونفس الرقم اللي القاعدة بتستخدمه. */
  maxLength?: number;
  /** تلميح الخانة: عدّاد الحروف وتحذير الأرقام. العقد هو اللي بيكتبه، مش الشاشة. */
  help?: string;
};

/** اللي بيتحط على `<FormErrorSummary {...form.summary} />`. */
/** اللي بيتحط على `<FormErrorSummary {...form.summary} />`. */
export type ValidatedFormSummary = { result: ValidationResult };

export type ValidatedForm<V extends FieldValues> = {
  /** نتيجة التحقق بعد أول محاولة حفظ (قبلها فاضية، عشان الشاشة ما تفتحش مليانة أخطاء). */
  result: ValidationResult;
  /** الهاندلر اللي `<form onSubmit>` بياخده: بيمنع الإرسال، بيتحقق، وبيبعت للشاشة لو سليم. */
  onSubmit: (event?: { preventDefault?: () => void }) => void;
  /** Same validation/focus path for an awaitable controller save. */
  validateSubmit: () => boolean;
  summary: ValidatedFormSummary;
  /** الرسالة العامة مسموحة؟ بتتحط على التنبيه العام في الشاشة (`rejected` وأخواته) — قاعدة D9. */
  general: boolean;
  field: (name: FieldName<V>) => FieldBinding;
  /** كام خانة إجبارية لسه فاضية — العدّاد اللي بيقف جنب الزرار. */
  remaining: number;
  /** نص العدّاد من الكتالوج، أو `null` لما مفيش ناقص (العدّاد بيختفي). */
  remainingText: string | null;
  /** يرجع الفورم لحالة «لسه ما اتحققتش» (بعد حفظ ناجح أو لما الشاشة تفتح سجل تاني). */
  reset: () => void;
};

/**
 * ربط الشاشة بالعقد في سطر واحد. الشاشة بتوصف خاناتها مرة واحدة، وبعد كده:
 * - `<form onSubmit={form.onSubmit}>`
 * - `<FormErrorSummary {...form.summary} />` فوق الخانات
 * - `{...form.field('name')}` على كل حقل
 *
 * ومابتعملش حاجة تانية: مفيش تحقق مكتوب في الشاشة، مفيش نص رسالة، مفيش فوكس يدوي.
 * شاشة جديدة بتاخد كل ده بمجرد ما توصف خاناتها.
 */
export function useValidatedForm<V extends FieldValues>(specs: readonly FieldSpec<V>[], values: V, onValid: (values: V) => void, problems: FieldProblems = {}): ValidatedForm<V> {
  const [attempts, setAttempts] = useState(0);
  const specsByName = useMemo(() => new Map<string, FieldSpec<V>>(specs.map(spec => [spec.name, spec])), [specs]);
  // القواعد اللي بتشتغل قبل أول حفظ: نفس القواعد بس من غير شرط الإجبار، عشان الفورم مايفتحش
  // مليان «مطلوب» وهو لسه فاضي.
  // خانات النص الحر بتشتغل قبل أول حفظ برضه (`note`): العدّاد بيتحرك وهو بيكتب، والتحذير من الأرقام
  // مش حاجة تستنى الضغط على حفظ.
  const liveSpecs = useMemo(() => specs.filter(spec => spec.live || spec.note).map(spec => ({ ...spec, required: false })), [specs]);
  // قبل أول محاولة حفظ مفيش أخطاء إلا اللي قواعده `live`؛ بعدها النتيجة بتتحسب من القيم الحالية كل مرة،
  // فالرسالة بتختفي أول ما الخانة تتصلّح.
  // مشاكل الحقل المحددة (نطاق تاريخ مثلًا) بتحل محل رسالة العقد لنفس الخانة — والملخص يقول السبب الحقيقي.
  const result = useMemo(() => attempts === 0
    ? (liveSpecs.length === 0 ? emptyValidation : validateFields(liveSpecs, values, problems))
    : validateFields(specs, values, problems), [attempts, liveSpecs, problems, specs, values]);
  const validateSubmit = useCallback(() => {
    const next = validateFields(specs, values, problems);
    setAttempts(count => count + 1);
    if (next.valid) return true;
    // أول خانة غلط بتاخد الفوكس وتنزل في الشاشة وتتبرز — والملخص فوق بيفضل تنبيه بيتقري،
    // مابيسحبش الفوكس من مكانه.
    const first = next.errors[0];
    if (first) focusField(first.id);
    return false;
  }, [problems, specs, values]);
  const onSubmit = useCallback((event?: { preventDefault?: () => void }) => {
    event?.preventDefault?.();
    if (validateSubmit()) onValid(values);
  }, [validateSubmit, values, onValid]);
  const field = useCallback((name: FieldName<V>): FieldBinding => {
    const spec = specsByName.get(name);
    const error = result.valid ? undefined : errorFor(result, name)?.message;
    const note = spec?.note;
    const current = values[name];
    const length = typeof current === 'string' ? current.length : 0;
    return { id: spec ? fieldId(spec) : name, name, required: spec?.required ?? false, invalid: error ? true : undefined, error, message: error,
      ...(note ? { maxLength: note.maxLength, help: noteHelpText(length, note.maxLength) } : {}) };
  }, [specsByName, result, values]);
  // العدّاد بيتحسب من الخانات نفسها مش من نتيجة التحقق، عشان يشتغل قبل أول ضغط على الزرار كمان.
  const remaining = useMemo(() => specs.filter(spec => spec.required && isBlank(spec.value ? spec.value(values) : values[spec.name])).length, [specs, values]);
  const reset = useCallback(() => setAttempts(0), []);
  return { result, onSubmit, validateSubmit, summary: { result }, general: generalMessageAllowed(result), field, remaining, remainingText: remainingFieldsText(remaining), reset };
}
