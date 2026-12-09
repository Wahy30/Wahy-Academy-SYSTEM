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
  maxLength: ({ label, params }: FormMessageContext) => `قصّر ${label} لـ${arabicDigits(params?.max ?? 0)} حرف.`,
  /** قيمة مش من خيارات القايمة (اختيار واحد). */
  choiceSingle: ({ label }: FormMessageContext) => `اختار ${label} من القائمة.`,
  /** لازم اختيار واحد على الأقل من مجموعة. */
  choiceMulti: ({ label }: FormMessageContext) => `اختار على الأقل واحد من ${label}.`,
  /** رقم مش صحيح (كسور أو نص). */
  wholeNumber: ({ label }: FormMessageContext) => `اكتب ${label} برقم صحيح.`,
  /** رقم برّه النطاق المسموح. */
  numberRange: ({ label, params }: FormMessageContext) => `اكتب ${label} من ${arabicDigits(params?.min ?? 0)} إلى ${arabicDigits(params?.max ?? 0)}.`,
  /** مجموعة فاضية: لازم عنصر واحد على الأقل. `params.item` مفرد العنصر (رقم/يوم)، والليبل هو اسم المجموعة. */
  groupAtLeastOne: ({ label, params }: FormMessageContext) => `ضيف ${params?.item ?? ''} واحد على الأقل في ${label}.`,
  /** مجموعة أعدت الحد الأقصى. `params.items` جمع العنصر. */
  groupTooMany: ({ label, params }: FormMessageContext) => `${label}: ${arabicDigits(params?.max ?? 0)} ${params?.items ?? ''} كحد أقصى. امسح الزيادة.`,
  /** الملخص: عنصر مكرر جوه المجموعة. */
  groupDuplicate: ({ label, params }: FormMessageContext) => `شيل ${params?.item ?? ''} المكرر من ${label}.`,
  /** الصف نفسه: تكرار. `params.row` رقم الصف (أرقام عربية). */
  groupDuplicateRow: ({ params }: FormMessageContext) => `${params?.item ?? ''} ده مكرر في الصف ${arabicDigits(params?.row ?? 0)}. غيّره أو امسح الصف.`,
  /** الملخص: عنصر قيمته مش مقبولة. */
  groupItemInvalid: ({ label, params }: FormMessageContext) => `صحّح ${params?.item ?? ''} الغلط في ${label}.`,
  /** الصف نفسه: قيمة مش مقبولة. */
  groupItemInvalidRow: ({ params }: FormMessageContext) => `${params?.item ?? ''} ده مش صحيح. اكتبه بالأرقام بس، من غير مسافات أو رموز.`,
  /** مبلغ فلوس: أرقام بالفاصلة العشرية وأكبر من صفر — نص ومسافة وفاصلة وسالب وصفر كلهم بيقفوا هنا. */
  moneyAmount: ({ label }: FormMessageContext) => `اكتب ${label} بالأرقام، بالفاصلة العشرية زي 120.00، وأكبر من صفر.`,
  /** مبلغ أكبر من المتبقي المسموح. `params.max` جاهز بالتنسيق (مثلاً «500.00 EGP»). */
  moneyOverMax: ({ label, params }: FormMessageContext) => `${label} أكبر من المتبقي (${params?.max ?? ''}). اكتب مبلغ أقل.`,
  /** نص أقصر من الحد المطلوب. `params.min` عدد الحروف (من المتغير، مش مكتوب في الرسالة). */
  minLength: ({ label, params }: FormMessageContext) => `${label}: ${arabicDigits(params?.min ?? 0)} حروف على الأقل.`,
  /** إقرار لازم يتعلّم قبل الحفظ. `label` اسم قصير للحقل، مش نص الإقرار كله. */
  mustConfirm: ({ label }: FormMessageContext) => `علّم على «${label}» عشان تكمل.`,
  /** خانة بحث لازم تتملى قبل ما نجيب البيانات. */
  lookupRequired: ({ label }: FormMessageContext) => `اكتب ${label} الأول.`,
  /** تاريخ في الماضي لميعاد المفروض يكون في المستقبل. */
  dateInPast: 'اختار موعد متابعة بعد دلوقتي.',
  /** تاريخ مش موجود في التقويم. */
  dateInvalid: ({ label }: FormMessageContext) => `${label} لازم يكون يوم موجود في التقويم. اكتب تاريخ صح.`,
  /** تاريخ بعد النهارده في خانة لازم تكون النهارده أو قبله. */
  dateInFuture: ({ label }: FormMessageContext) => `${label} ميكونش بعد النهارده. اكتب تاريخ النهارده أو قبله.`,
  /** مبلغ مصروف: أرقام بالفاصلة العشرية (الصفر مسموح للإجمالي الأساسي). */
  spendAmount: ({ label }: FormMessageContext) => `اكتب ${label} بالأرقام، بالفاصلة العشرية زي 120.00.`,
  /** إجمالي أساسي يدوي بعد بدء مزامنة الحساب الإعلاني: ممنوع، والبديل تسوية. */
  adBaseAfterSync: 'بعد ما المزامنة تبدأ مينفعش تسجّل إجمالي أساسي بإيدك. سجّله كتسوية واختار سببها.',
  /** مبلغ لازم يكون غير صفر (تسوية صرف إعلاني). */
  amountZero: ({ label }: FormMessageContext) => `${label} لازم يكون أكبر من صفر.`,
  /** منطقة زمنية مش معروفة للنظام. */
  timezoneInvalid: 'اكتب المنطقة الزمنية بالشكل ده: Africa/Cairo.',
  /** عنوان ملخص الأخطاء فوق الفورم. */
  summaryTitle: 'فيه خانات لازم تتملى قبل الحفظ',
  /** سطر تحت العنوان بيقول إن أسماء الخانات روابط. */
  summaryHint: 'اضغط على اسم الخانة عشان تروح لها.',
  /** الخانات عدّت التحقق بس البيانات نفسها مرفوضة من قاعدة العمل. */
  formRejected: 'فيه بيانات مش مقبولة. راجع الخانات وجرّب تاني.',
  /** تاريخ الرجوع لازم يكون بعد النهارده (إيقاف مؤقت). */
  pauseReturnAfterToday: 'تاريخ الرجوع لازم يكون بعد النهارده.',
  /** تاريخ أبعد من الحد الأقصى للفترة المسموحة. `params.max` عدد الأيام. */
  pauseBeyondMax: ({ label, params }: FormMessageContext) => `${label} أبعد من الحد المسموح (${arabicDigits(params?.max ?? 0)} يوم). قرّب التاريخ.`,
  /** تاريخ حجز المكان في الإيقاف المؤقت لازم يكون بعد يومين على الأقل. */
  pauseSeatTooSoon: 'تاريخ حجز المكان لازم يكون بعد يومين على الأقل.',
  /** ملاحظة الإيقاف فيها رقم تليفون (ممنوع في الملاحظات). */
  pauseNoteHasPhone: 'الملاحظة فيها رقم تليفون. احذفه.',
  /** صيغة وقت (ساعة:دقيقة). */
  timeFormat: 'اكتب الوقت بالساعة والدقيقة، زي 09:30.',
  /** نهاية فترة قبل بدايتها. */
  periodEndBeforeStart: 'نهاية الفترة لازم تكون بعد بدايتها.',
  /** فترة أوقات تدريس بتتداخل مع فترة تانية. */
  periodOverlap: 'الفترة دي بتتداخل مع فترة تانية. عدّلها أو احذفها.',
  /** فترة أطول من الحد المسموح. `params.max` عدد الأيام. */
  periodTooLong: ({ params }: FormMessageContext) => `الفترة أطول من الحد المسموح (${arabicDigits(params?.max ?? 0)} يوم). قلّل المدة.`,
  /** تاريخ ووقت مش صالح بتوقيت القاهرة. */
  datetimeInvalid: ({ label }: FormMessageContext) => `${label} مش وقت صالح بتوقيت القاهرة. اكتب تاريخ ووقت صح.`,
  /** قاعدة بين خانتين: نوع «متابعة» محتاج نطاق أسرة. */
  followUpNeedsFamily: 'نوع «متابعة» للأسرة بس. غيّر النوع، أو اختار أسرة في النطاق.',
} as const satisfies Record<string, FormMessage>;

/** كل مفتاح رسالة في السيستم. أي قاعدة تحقق بترجّع واحد من دول، مش نص. */
export type FormMessageKey = keyof typeof FORM_MESSAGES;

/** نص الرسالة النهائي لمفتاح مع سياق الخانة. */
export function formMessage(key: FormMessageKey, context: FormMessageContext): string {
  const entry: FormMessage = FORM_MESSAGES[key];
  return typeof entry === 'function' ? entry(context) : entry;
}
