/**
 * عقد التحقق الواحد للفورم كله (أحمد، ٨ ديسمبر ٢٠٢٦).
 *
 * الشاشة بتوصف خاناتها مرة واحدة (`FieldSpec`)، والعقد بيرجّع نتيجة واحدة موحّدة
 * (`{ valid, errors: [{ name, label, id, message }] }`) بنفس الترتيب اللي الخانات اتكتبت بيه،
 * ونفس صياغة الرسالة في كل شاشة. مفيش نص رسالة جوه أي شاشة: النصوص كلها في `messages.ts`.
 *
 * الملف ده نقي: مفيش React ولا DOM. الفوكس والسكرول في `focus.ts`، والربط بالشاشة في
 * `useValidatedForm.ts`، والعرض في `FormErrorSummary.tsx`.
 */
import { hasPhoneLike } from '../../shared/note';
import { formMessage, type FormMessageKey } from './messages';

/** قيم الفورم: كل خانة بمفتاحها. اللي مش نص بيتحول لنص فاضي في التحقق، والقاعدة بتشوف الأصل في `values`. */
export type FieldValues = object;

/** اسم الخانة: مفتاح في `values` — غلطة إملائية هنا بتطلع خطأ في الـtsc، مش تحقق ساكت. */
export type FieldName<V extends FieldValues> = Extract<keyof V, string>;

/** مفتاح رسالة، أو مفتاح مع قيم القاعدة بتحطها في نص الرسالة. */
export type FieldProblem = FormMessageKey | { key: FormMessageKey; params?: Readonly<Record<string, string | number>> };

/**
 * وصف خانة واحدة.
 * `label` هو نفس النص اللي الشاشة بترسمه فوق الخانة — مصدر واحد للاسم في الشاشة والملخص،
 * فالملخص بيعرض اسم الخانة من غير ما الشاشة تكتبه تاني.
 */
export interface FieldSpec<V extends FieldValues = Record<string, unknown>> {
  /** مفتاح القيمة في `values`، ومعرّف DOM الافتراضي للخانة. */
  name: FieldName<V>;
  /** ليبل الخانة الظاهر. */
  label: string;
  /**
   * إجباري: النص الفاضي بيمنع الحفظ، ورسالته من الكتالوج حسب نوع الخانة:
   * `requiredText` للنص، `requiredSelect` للقايمة، `requiredDate` للتاريخ.
   */
  required?: boolean;
  /**
   * نوع الخانة — بيحدد صياغة رسالة الإجبار. الافتراضي `text`.
   * `group` لمجموعة خانات (زي صفوف أرقام التواصل): مالوش إجبار على قيمة واحدة، وقاعدته بتشوف
   * كل القيم، و`id` بتشاور على أول صف أو حاوية المجموعة عشان اللينك ينطّ ويبرزها.
   */
  kind?: 'text' | 'select' | 'date' | 'group';
  /**
   * قاعدة بتشتغل قبل أول محاولة حفظ كمان (زي الحد الأقصى للطول): الموظف بيشوف المشكلة
   * وهو بيكتب، مش بعد ما يضغط حفظ. الإجبار مابيتحققش هنا — الفورم مايفتحش مليان «مطلوب».
   */
  live?: boolean;
  /**
   * خانة نص حر (ملاحظة): `maxLength` الحد الأقصى. العقد بيطبّق عليها قاعدتين من الكتالوج —
   * الطول (`maxLength`) ومنع أرقام التليفونات (`notePhone`) — وبيبعت للشاشة العدّاد والتحذير في `help`.
   * الشاشة بتوصف الرقم بس. التحذير اللي بيقول «ممنوع أرقام تليفونات» مستحيل يظهر من غير المنع،
   * عشان كده المنع جوه العقد مش اختياري في الشاشة. وبتشتغل قبل أول حفظ زي `live`: العدّاد بيتحرك وهو بيكتب.
   */
  note?: { maxLength: number };
  /** معرّف DOM لو مختلف عن الاسم — خانة جوه مجموعة أو الشاشة بتبني المعرّف بنفسها. */
  id?: string;
  /** قاعدة إضافية: مفتاح رسالة لو القيمة مرفوضة، و`null` لو مقبولة. مابتشتغلش لو الخانة إجبارية وفاضية. */
  rule?: (value: string, values: V) => FieldProblem | null | undefined;
  /**
   * من فين تتقرا قيمة الخانة لو مش على المستوى الأول من `values` — زي صف جوه مجموعة صفوف
   * (`values.contacts[2].phone`). الخانة اللي مالهاش `value` بتتقرا من `values[name]`.
   */
  value?: (values: V) => unknown;
}

/** خطأ واحد جاهز للعرض: الاسم والليبل ومعرّف الفوكس والرسالة النهائية. */
export interface FieldError {
  name: string;
  label: string;
  /** معرّف DOM للخانة — الملخص بيعمل لينك عليه من غير خريطة في الشاشة. */
  id: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: readonly FieldError[];
}

/** نتيجة فاضية ثابتة — الشاشة اللي لسه ما اتحققتش مابتبنيش كائن جديد كل رندر. */
export const emptyValidation: ValidationResult = { valid: true, errors: [] };

/** مفتاح رسالة الإجبار حسب نوع الخانة — نفس القاعدة، صياغة على قد اللي الموظف بيعمله. */
const requiredKey = (kind: FieldSpec['kind']): FormMessageKey =>
  kind === 'select' ? 'requiredSelect' : kind === 'date' ? 'requiredDate' : 'requiredText';

/** معرّف DOM للخانة: `id` لو الشاشة حددته، وإلا الاسم. */
export const fieldId = (spec: { name: string; id?: string }): string => spec.id ?? spec.name;

const asText = (value: unknown): string =>
  typeof value === 'string' ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : '';

/** فاضي = مسافات بس، أو مفيش قيمة، أو قيمة مش نص (مش رقم). */
export const isBlank = (value: unknown): boolean => asText(value).trim() === '';

/**
 * مشاكل الخانات اللي مش من قواعد العقد: الحقل نفسه بيرفض القيمة ويقول السبب (نطاق تاريخ، حد أقصى
 * من الكومبوننت…). المفتاح معرّف الخانة (`id`) أو اسمها، والقيمة نص الرسالة اللي الحقل بيعرضها.
 * الرسالة دي بتحل محل رسالة العقد لنفس الخانة — فمفيش «إجباري» على خانة مليانة بتاريخ مرفوض.
 */
export type FieldProblems = Readonly<Record<string, string | undefined>>;

/**
 * التحقق كله: بالترتيب اللي الخانات مكتوبة بيه، خطأ واحد كحد أقصى لكل خانة،
 * والخانة الإجبارية الفاضية بتاخد رسالة `required` وبس (قاعدتها مابتشتغلش، عشان مايبقاش
 * فيه رسالتين على خانة واحدة).
 */
export function validateFields<V extends FieldValues>(specs: readonly FieldSpec<V>[], values: V, problems: FieldProblems = {}): ValidationResult {
  const errors: FieldError[] = [];
  for (const spec of specs) {
    const value = asText(spec.value ? spec.value(values) : values[spec.name]);
    const base = { name: spec.name, label: spec.label, id: fieldId(spec) };
    // مشكلة الخانة المحددة (نطاق تاريخ رفضه الحقل مثلًا) بتحل محل أي رسالة تانية لنفس الخانة:
    // الموظف يشوف السبب الحقيقي، و«إجباري» تظهر بس لما الخانة فاضية فعلًا ومفيش سبب أحدث.
    const specific = problems[base.id] ?? problems[base.name];
    if (specific) { errors.push({ ...base, message: specific }); continue; }
    if (spec.kind === 'group') {
      // المجموعة مالهاش قيمة واحدة: مفيش إجبار على نص فاضي، القاعدة بتشوف `values` كلها.
      const problem = spec.rule?.(value, values);
      if (!problem) continue;
      const key = typeof problem === 'string' ? problem : problem.key;
      const params = typeof problem === 'string' ? undefined : problem.params;
      errors.push({ ...base, message: formMessage(key, { label: spec.label, value, params }) });
      continue;
    }
    if (spec.required && isBlank(value)) {
      errors.push({ ...base, message: formMessage(requiredKey(spec.kind), { label: spec.label, value }) });
      continue;
    }
    if (spec.note) {
      // الطول الأول: الموظف بيكتب كتير، والرسالة بتقول الحد. بعدها الأرقام: القاعدة اللي التحذير بيوعد بيها.
      if (value.length > spec.note.maxLength) {
        errors.push({ ...base, message: formMessage('maxLength', { label: spec.label, value, params: { max: spec.note.maxLength } }) });
        continue;
      }
      if (hasPhoneLike(value)) {
        errors.push({ ...base, message: formMessage('notePhone', { label: spec.label, value }) });
        continue;
      }
    }
    const problem = spec.rule?.(value, values);
    if (!problem) continue;
    const key = typeof problem === 'string' ? problem : problem.key;
    const params = typeof problem === 'string' ? undefined : problem.params;
    errors.push({ ...base, message: formMessage(key, { label: spec.label, value, params }) });
  }
  return { valid: errors.length === 0, errors };
}

/** خطأ خانة واحدة من نتيجة التحقق. */
export const errorFor = (result: ValidationResult, name: string): FieldError | undefined =>
  result.errors.find(error => error.name === name);

/** خطأ خانة واحدة بمعرّف الـDOM بتاعها — للصفوف المتكررة اللي بتشارك نفس الاسم. */
export const errorForId = (result: ValidationResult, id: string): FieldError | undefined =>
  result.errors.find(error => error.id === id);

/** رسالة خانة واحدة — اللي بتتعرض تحت الخانة. */
export const errorMessage = (result: ValidationResult, name: string): string | undefined =>
  errorFor(result, name)?.message;

/**
 * هل الرسالة العامة (رفض السيرفر مثلاً) مسموحة؟ قاعدة D9 (٩ ديسمبر ٢٠٢٦): لو فيه خطأ محدد
 * مربوط بخانة أو كيان، العامة ما تظهرش — الموظف مايشوفش رسالتين على نفس المشكلة.
 */
export const generalMessageAllowed = (result: ValidationResult): boolean => result.errors.length === 0;

/** أسماء الخانات اللي عليها خطأ، بنفس ترتيب التحقق. */
export const errorNames = (result: ValidationResult): string[] => result.errors.map(error => error.name);
