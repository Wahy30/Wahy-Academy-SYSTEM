/**
 * قاموس رسايل الفورم — المكان الوحيد اللي فيه كلام الرسايل في السيستم كله.
 *
 * القاعدة (أحمد، ٨ ديسمبر ٢٠٢٦): مفيش نص رسالة جوه أي شاشة. الشاشة بتسمّي مفتاح القاعدة،
 * والنص بيتقرا من هنا. الرسالة بتتحرك **باسم القاعدة** مش باسم الشاشة: `required` على خانة نص
 * ليها صياغة، وعلى قايمة منسدلة صياغة تانية، وعلى تاريخ صياغة تالتة — والنصوص كلها هنا.
 *
 * الصياغة النهائية (قرار المنسق، ٨ ديسمبر ٢٠٢٦): الليبل بيتحقن زي ما هو مكتوب على الشاشة،
 * الأرقام بأرقام عربية زي باقي الواجهة، والجملة بتنتهي بنقطة.
 */
import { arabicDigits } from '../../shared/digits';

/** صيغة العدد مع المعدود: ١ حرف واحد، ٢ حرفين، ٣ حروف، ١١ حرف. */
function arabicCount(n: number, one: string, two: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  return n <= 10 ? `${arabicDigits(n)} ${few}` : `${arabicDigits(n)} ${many}`;
}
/** عدد الحروف بصيغة عربية سليمة، عشان «١ حروف» ما تظهرش. */
const letters = (n: number) => arabicCount(n, 'حرف واحد', 'حرفين', 'حروف', 'حرف');

export type FormMessageContext = {
  /** ليبل الخانة زي ما الشاشة بترسمه: نفس النص، مش نسخة تانية. */
  label: string;
  /** القيمة الحالية للخانة (نص فاضي لو مش متحددة أو مش نص). */
  value: string;
  /** قيم إضافية القاعدة بتحتاجها (حد أقصى للطول، أقل/أكبر رقم…). */
  params?: Readonly<Record<string, string | number>>;
};

export type FormMessage = string | ((context: FormMessageContext) => string);

export const FORM_MESSAGES = {
  /** خانة نص إجبارية فاضية. */
  requiredText: ({ label }: FormMessageContext) => `اكتب ${label}.`,
  /** قايمة منسدلة إجبارية من غير اختيار. */
  requiredSelect: ({ label }: FormMessageContext) => `اختار ${label}.`,
  /** تاريخ إجباري فاضي. */
  requiredDate: ({ label }: FormMessageContext) => `اختار ${label} من التقويم.`,
  /** نص أطول من الحد المسموح. */
  maxLength: ({ label, params }: FormMessageContext) => `قصّر ${label} لـ${letters(params?.max ?? 0)}.`,
  /** قيمة مش من خيارات القايمة (اختيار واحد). */
  choiceSingle: ({ label }: FormMessageContext) => `اختار ${label} من القايمة.`,
  /** لازم اختيار واحد على الأقل من مجموعة. */
  choiceMulti: ({ label }: FormMessageContext) => `اختار على الأقل واحد من ${label}.`,
  /** رقم مش صحيح (كسور أو نص). */
  wholeNumber: ({ label }: FormMessageContext) => `اكتب ${label} برقم صحيح من غير كسور.`,
  /** رقم برّه النطاق المسموح. */
  numberRange: ({ label, params }: FormMessageContext) => `اكتب ${label} من ${arabicDigits(params?.min ?? 0)} إلى ${arabicDigits(params?.max ?? 0)}.`,
  /** مجموعة فاضية: لازم عنصر واحد على الأقل. `params.item` مفرد العنصر (رقم/يوم)، والليبل هو اسم المجموعة. */
  groupAtLeastOne: ({ label, params }: FormMessageContext) => `ضيف ${params?.item ?? ''} واحد على الأقل في ${label}.`,
  /** مجموعة فاضية وفيها عنصر لازم يتعلّم كأساسي كمان (أرقام التواصل مثلًا). */
  groupAtLeastOnePrimary: ({ label, params }: FormMessageContext) => `${label}: ضيف ${params?.item ?? ''} واحد على الأقل، وحدد ${params?.item ?? ''} الأساسي.`,
  /** مجموعة أعدت الحد الأقصى. `params.items` جمع العنصر. */
  groupTooMany: ({ label, params }: FormMessageContext) => `${label}: ${arabicDigits(params?.max ?? 0)} ${params?.items ?? ''} كحد أقصى. احذف الزيادة.`,
  /** الملخص: عنصر مكرر جوه المجموعة. */
  groupDuplicate: ({ label, params }: FormMessageContext) => `${label}: فيه ${params?.item ?? ''} مكرر. احذفه.`,
  /** الصف نفسه: تكرار. `params.row` رقم الصف (أرقام عربية). */
  groupDuplicateRow: ({ params }: FormMessageContext) => `${params?.item ?? ''} ده مكرر في الصف ${arabicDigits(params?.row ?? 0)}. غيّره أو احذف الصف.`,
  /** الملخص: عنصر قيمته مش مقبولة. */
  groupItemInvalid: ({ label, params }: FormMessageContext) => `صحّح ${params?.item ?? ''} الغلط في ${label}.`,
  /** الصف نفسه: قيمة مش مقبولة. */
  groupItemInvalidRow: ({ params }: FormMessageContext) => `${params?.item ?? ''} ده مش صحيح. اكتبه بالأرقام بس، من غير مسافات أو رموز.`,
  /** مبلغ فلوس: أرقام بالفاصلة العشرية وأكبر من صفر — نص ومسافة وفاصلة وسالب وصفر كلهم بيقفوا هنا. */
  moneyAmount: ({ label }: FormMessageContext) => `اكتب ${label} بالأرقام، بالفاصلة العشرية زي 120.00.`,
  /** مبلغ صفر أو سالب. مفتاح لوحده عشان الموظف ما يصلّحش حاجة ويقع في التانية. */
  moneyNotPositive: ({ label }: FormMessageContext) => `${label} لازم يكون أكبر من صفر.`,
  /** قيمة مش بالشكل المطلوب ومش رقم (رقم تليفون، كود). */
  invalidFormat: ({ label }: FormMessageContext) => `${label} مش بالشكل الصح. اكتبه تاني.`,
  /** مبلغ أكبر من المتبقي المسموح. `params.max` جاهز بالتنسيق (مثلاً «500.00 EGP»). */
  moneyOverMax: ({ label, params }: FormMessageContext) => `${label} أكبر من المتبقي (${params?.max ?? ''}). اكتب مبلغ أقل.`,
  /** نص أقصر من الحد المطلوب. `params.min` عدد الحروف (من المتغير، مش مكتوب في الرسالة). */
  minLength: ({ label, params }: FormMessageContext) => `اكتب ${label} ${letters(params?.min ?? 0)} على الأقل.`,
  /** إقرار لازم يتعلّم قبل الحفظ. `label` اسم قصير للحقل، مش نص الإقرار كله. */
  mustConfirm: ({ label }: FormMessageContext) => `علّم على «${label}» عشان تكمل.`,
  /** خانة بحث لازم تتملى قبل ما نجيب البيانات. */
  lookupRequired: ({ label }: FormMessageContext) => `اكتب ${label} الأول.`,
  /** تاريخ في الماضي لميعاد المفروض يكون في المستقبل. */
  dateInPast: ({ label }: FormMessageContext) => `${label} لازم يكون بعد دلوقتي. اختار وقت جاي.`,
  /** منطقة زمنية مش معروفة للنظام. */
  timezoneInvalid: 'اكتب المنطقة الزمنية بالشكل ده: Africa/Cairo.',
  /** عنوان ملخص الأخطاء فوق الفورم. */
  /** عنوان الملخص: عنوان بيتبعه سطر أسماء الخانات، فبيفضل من غير نقطة. */
  summaryTitle: 'فيه خانات لازم تتملى قبل الحفظ',
  /** سطر تحت العنوان بيقول إن أسماء الخانات روابط. */
  summaryHint: 'اضغط على اسم الخانة عشان تروح لها.',
  /** الخانات عدّت التحقق بس البيانات نفسها مرفوضة من قاعدة العمل. */
  formRejected: 'فيه بيانات مش مقبولة. راجع الخانات المعلّمة وجرّب تاني.',
} as const satisfies Record<string, FormMessage>;

/** كل مفتاح رسالة في السيستم. أي قاعدة تحقق بترجّع واحد من دول، مش نص. */
export type FormMessageKey = keyof typeof FORM_MESSAGES;

/** نص الرسالة النهائي لمفتاح مع سياق الخانة. */
export function formMessage(key: FormMessageKey, context: FormMessageContext): string {
  const entry: FormMessage = FORM_MESSAGES[key];
  return typeof entry === 'function' ? entry(context) : entry;
}
