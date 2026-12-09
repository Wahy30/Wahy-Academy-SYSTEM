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
import { REASON_TEXT } from '../../shared/reason-text';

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
  // م14: سعر الساعة — الصفر مقبول (مدرس متطوع)، فالنص مش بيقول «أكبر من صفر» زي moneyAmount.
  rateAmount: ({ label }: FormMessageContext) => `اكتب ${label} بالأرقام، بالفاصلة العشرية زي 120.00. الصفر مقبول للمدرس المتطوع.`,
  moneyAmount: ({ label }: FormMessageContext) => `اكتب ${label} بالأرقام، بالفاصلة العشرية زي 120.00، وأكبر من صفر.`,
  /** مبلغ أكبر من المتبقي المسموح. `params.max` جاهز بالتنسيق (مثلاً «500.00 EGP»). */
  moneyOverMax: ({ label, params }: FormMessageContext) => `${label} أكبر من المتبقي (${params?.max ?? ''}). اكتب مبلغ أقل.`,
  /** تاريخ قبل النهارده في خانة لازم تكون النهارده أو بعده. */
  dateTooEarly: ({ label }: FormMessageContext) => `${label} لازم يكون النهارده أو بعده.`,
  /**
   * حالات خانة المبلغ — نصوصها منقولة بالحرف من `billing/ui/money.ts` (٩ ديسمبر ٢٠٢٦)، نقل مش تحسين.
   * ازدواج مسجّل ومقصود مؤقتًا: `moneyNotNumber` و`moneyAmount` بيقولوا نفس الحاجة بصياغتين،
   * و`moneyNegative` و`moneyZero` كمان. توحيدهم بند منفصل بقرار من أحمد.
   */
  moneyRequired: 'اكتب المبلغ. الخانة مطلوبة.',
  moneySpaces: 'المبلغ من غير مسافات — اكتبه زي 120.00.',
  moneyComma: 'المبلغ بالفاصلة العشرية (.) مش بالفواصل — اكتبه زي 120.00.',
  moneyNegative: 'المبلغ لازم يكون أكبر من صفر — المبلغ السالب مش مسموح.',
  moneyZero: 'المبلغ لازم يكون أكبر من صفر.',
  moneyDecimals: 'المبلغ بأقصى خانتين عشريتين — اكتبه زي 120.00 أو 120.50.',
  /** السقف: `params.max` هو أكبر مبلغ مسموح، جاهز من `MONEY_MAX_TEXT`. */
  moneyCap: ({ params }: FormMessageContext) => `أكبر مبلغ مسموح ${params?.max ?? ''}.`,
  moneyNotNumber: 'المبلغ لازم يكون رقم، زي 120.00.',
  /**
   * حالات توزيع الدفعة على الفواتير — نصوصها منقولة بالحرف من `billing/ui/money.ts` (٩ ديسمبر ٢٠٢٦)،
   * نقل مش تحسين. `params.diff` هو الفرق جاهز بالتنسيق والعملة.
   */
  splitEmpty: 'مفيش توزيع. ضيف سطر توزيع على فاتورة قبل ما تكمل.',
  splitDuplicate: 'نفس الفاتورة متكررة في التخصيص. اجمع المبلغين في سطر واحد وجرّب تاني.',
  splitShort: ({ params }: FormMessageContext) => `مجموع التخصيصات أقل من مبلغ الدفعة بـ ${params?.diff ?? ''}. وزّع الباقي على فاتورة أو قلّل مبلغ الدفعة.`,
  splitOver: ({ params }: FormMessageContext) => `مجموع التخصيصات أكبر من مبلغ الدفعة بـ ${params?.diff ?? ''}. قلّل التخصيص أو زوّد مبلغ الدفعة.`,
  /**
   * شاشة تسجيل الدفعة — نصوصها منقولة بالحرف من `billing/ui/PaymentForm.tsx` (٩ ديسمبر ٢٠٢٦)،
   * نقل مش تحسين. `payOverRemaining` بياخد `reference` و`left`، و`payLineNoInvoice` بياخد `line`.
   */
  payFamilyFromCard: 'اختار الأسرة من بطاقة الأسرة الخاص بيها.',
  payFamilyFirst: 'اختار الأسرة من القايمة الأول.',
  payCurrencyFirst: 'اختار العملة (جنيه أو دولار).',
  payAmountNumber: 'المبلغ لازم يكون رقم أكبر من صفر.',
  payDateInvalid: 'تاريخ الدفع مش يوم موجود في التقويم. اختار تاريخ صحيح من التقويم.',
  payLineNoInvoice: ({ params }: FormMessageContext) => `سطر التوزيع ${params?.line ?? ''} من غير رقم فاتورة. اكتب رقم الفاتورة أو شيل السطر.`,
  payOverRemaining: ({ params }: FormMessageContext) => `المبلغ المخصص أكبر من المتبقي على الفاتورة ${params?.reference ?? ''} — المتبقي ${params?.left ?? ''}.`,
  payMarkSeparateFirst: 'علّم إن دي دفعة منفصلة الأول.',
  payReviewRetryFirst: 'راجع العملية وعلّم إنك عايز تعيد بنفس البيانات.',
  payAllocMax: 'أقصى ٥٠ سطر تخصيص في الدفعة الواحدة. قسّم الدفعة على دفعتين لو محتاج أكتر.',
  payAllocMin: 'لازم تفضل جهة واحدة على الأقل للدفعة. ضيف تخصيص تاني لو عايز تحذف ده.',
  payFamilyPlaceholder: 'اكتب جزء من اسم الأسرة',
  payRefPlaceholder: 'مثال: TRX-88213',
  payRefHelp: 'نفس المرجع على نفس الحساب والعملة بيترفض، عشان محدش يسجّل نفس العملية مرتين.',
  payAllocHint: 'ادخل مبلغ كل تخصيص. النظام بيتحقق من الرصيد والعملة والحالة قبل الحفظ.',
  payInvoiceHint: 'اكتب معرّف الفاتورة اللي مع الأسرة في خانة «الفاتورة». الأسعار والأرصدة مش معروضة لحسابك.',
  payFamilyEmpty: 'اختار الأسرة',
  /** نص أقصر من الحد المطلوب. `params.min` عدد الحروف (من المتغير، مش مكتوب في الرسالة). */
  minLength: ({ label, params }: FormMessageContext) => `${label}: لازم ${arabicDigits(params?.min ?? 0)} حروف على الأقل.`,
  /** إقرار لازم يتعلّم قبل الحفظ. `label` اسم قصير للحقل، مش نص الإقرار كله. */
  mustConfirm: ({ label }: FormMessageContext) => `علّم على «${label}» عشان تكمل.`,
  /** الأسرة مش متاحة للحجز: محذوفة أو مدموجة أو مجهولة أو مرحلتها «غير مؤهل». */
  family_not_eligible: 'الأسرة دي مش متاحة للحجز — محذوفة أو مدموجة في أسرة تانية أو مرحلتها «غير مؤهل». راجع صفحة الأسرة.',
  /** التواصل مع الأسرة متوقف. */
  family_contact_stopped: 'التواصل مع الأسرة دي متوقف. راجع حالة الأسرة قبل ما تحجز.',
  /** عدد المواعيد مش مطابق للي الباقة بتطلبه: `params.need` المطلوب و`params.have` المضاف. */
  scheduleSlotCount: ({ params }: FormMessageContext) => `الباقة دي محتاجة ${arabicDigits(params?.need ?? 0)} مواعيد في الأسبوع، وضفت ${arabicDigits(params?.have ?? 0)}.`,
  /** خانة بحث لازم تتملى قبل ما نجيب البيانات. */
  lookupRequired: ({ label }: FormMessageContext) => `اكتب ${label} الأول.`,
  /** تاريخ في الماضي لميعاد المفروض يكون في المستقبل. */
  dateInPast: 'اختار موعد متابعة بعد دلوقتي.',
  /** تاريخ مش موجود في التقويم. */
  dateInvalid: ({ label }: FormMessageContext) => `${label} لازم يكون يوم موجود في التقويم. اكتب تاريخ صح.`,
  /** تاريخ بعد النهارده في خانة لازم تكون النهارده أو قبله. */
  dateInFuture: ({ label }: FormMessageContext) => `${label} ميكونش بعد النهارده. اكتب تاريخ النهارده أو قبله.`,
  /**
   * تلميح خانة النص الحر: تحذير الأرقام + عدّاد الحروف. `params.len` اللي اتكتب، و`params.max` الحد الأقصى.
   * العدّاد بيتحرك مع الكتابة، فالنص دالة مش ثابت — والعقد هو اللي بيبعته للشاشة (`field().help`)،
   * عشان الشاشات ما تكتبش عدّادها بنفسها (كانوا مكتوبين بنصين مختلفين في مكانين).
   */
  noteHelp: ({ params }: FormMessageContext) => `ممنوع كتابة أسماء أو أرقام تليفونات · ${arabicDigits(params?.len ?? 0)} / ${arabicDigits(params?.max ?? 0)}`,
  /** رقم تليفون في نص حر: نفس نص السيرفر بالحرف (E-7) — التحذير اللي فوق بيتحوّل لمنع فعلًا. */
  notePhone: REASON_TEXT.phone_in_note,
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
  /**
   * عدّاد الخانات الناقصة اللي بيقف جنب الزرار (قرار أحمد، ٩ ديسمبر ٢٠٢٦): «ناقص ٣ حقول» بيتحدّث مع كل خانة،
   * وبيختفي لما العدد يبقى صفر — مفيش «كل الحقول تمام»، لأن الموظف مش محتاج يتقاله حاجة وهو جاهز يحفظ.
   * `params.n` عدد الخانات الإجبارية الفاضية، والصياغة على قواعد العربي: حقل واحد / حقلين / ٣ حقول / ١١ حقل.
   */
  remainingFields: ({ params }: FormMessageContext) => {
    const n = Number(params?.n ?? 0);
    if (n === 1) return 'ناقص حقل واحد';
    if (n === 2) return 'ناقص حقلين';
    return n <= 10 ? `ناقص ${arabicDigits(n)} حقول` : `ناقص ${arabicDigits(n)} حقل`;
  },
  /** مبلغ الصرف أكبر من المتبقي على الاستحقاق — نص أحمد (٩ ديسمبر ٢٠٢٦): الرقم لازم يبان في الرسالة. */
  payrollAmountOverRemaining: ({ params }: FormMessageContext) =>
    `المبلغ أكبر من المتبقي على الاستحقاق. المتبقي ${params?.amount ?? ''} ${params?.currency ?? ''} — قلّل المبلغ، أو سجّل الفرق في استحقاق تاني.`,
  /** ترتيب فترة الاستحقاق — نفس نص `PAYROLL_PERIOD_ERROR` المنقول للكتالوج بالحرف. */
  payrollPeriodOrder: 'تاريخ نهاية الفترة لازم يكون بعد تاريخ البداية، ولا يجوز تساوي التاريخين.',
  /** الخانات عدّت التحقق بس البيانات نفسها مرفوضة من قاعدة العمل. */
  formRejected: 'فيه بيانات مش مقبولة. راجع الخانات وجرّب تاني.',
} as const satisfies Record<string, FormMessage>;

/** كل مفتاح رسالة في السيستم. أي قاعدة تحقق بترجّع واحد من دول، مش نص. */
export type FormMessageKey = keyof typeof FORM_MESSAGES;

/** نص الرسالة النهائي لمفتاح مع سياق الخانة. */
export function formMessage(key: FormMessageKey, context: FormMessageContext): string {
  const entry: FormMessage = FORM_MESSAGES[key];
  return typeof entry === 'function' ? entry(context) : entry;
}

/** عدّاد الخانات الناقصة. صفر = `null` (العدّاد بيختفي)، والعدد بيتصرّف على قواعد العربي جوه الكتالوج. */
export const remainingFieldsText = (remaining: number): string | null =>
  remaining > 0 ? formMessage('remainingFields', { label: '', value: '', params: { n: remaining } }) : null;
/**
 * تلميح خانة النص الحر لأي شاشة لسه ما دخلتش العقد (زي `LessonNote`): نفس النص بالحرف، مصدر واحد.
 * الشاشة اللي على العقد مابتحتاجش دي — `form.field('x').help` بيرجّعها.
 */
export const noteHelpText = (length: number, maxLength: number): string =>
  formMessage('noteHelp', { label: '', value: '', params: { len: length, max: maxLength } });
