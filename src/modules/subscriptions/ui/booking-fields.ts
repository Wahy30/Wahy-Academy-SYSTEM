// خانات نموذج الاشتراك (إنشاء أو تغيير) — الوصف هنا، والشاشة بتربط بس.
//
// الشاشة فيها حاجات مش خانات: السعة، تعارض المواعيد، تحذير الاشتراك المكرر، وسبب التعطيل (`blockReason`).
// دي كلها بتفضل على الشاشة زي ما هي، لأنها مش «خانة ناقصة» — دي قرارات بتتحسب من بيانات السيرفر.
// اللي بيتحوّل للعقد هو الخانات اللي الموظف بيملاها وبيتقاله «ناقصة» عليها.
import { formMessage, type FieldProblem, type FieldSpec } from '../../../web/form';
import type { FieldProblems } from '../../../web/form/validation';
import type { BookingDraft, BookingSlot } from './types';

export type BookingFieldsOptions = {
  /** الأسرة مقفولة (شاشة التغيير بتقفل الأسرة والطفل) — مفيش خانتين اختيار. */
  fixedFamily: boolean;
  /** الباقة بتحدد عدد المواعيد المطلوب؛ صفر = لسه ما اتحددتش. */
  slotsNeeded: number;
  /** الإدخال بأثر رجعي متاح وبداية الاشتراك في الماضي ← سبب الإدخال إجباري. */
  needsBackdate: boolean;
  /** الحساب مسموح له يتجاوز السعة ← خانة السبب بتظهر (اختيارية: السيرفر هو اللي بيقرر التجاوز). */
  capacityOverride: boolean;
  /** المدرس واصل الحد ← السبب إجباري (قرار المالك ٩ ديسمبر ٢٠٢٦)، والملاحظة الحرة كمان. */
  overrideAtLimit: boolean;
};

/** المنطقة الزمنية معروفة للنطام؟ نفس الفحص اللي السيرفر بيعمله وقت الحساب.
 * مكتوب هنا عشان الخانة تقول سببها بنفسها، مش بعد ما الموظف يضغط حفظ ويقع على سطر تعطيل عام. */
export const validZone = (zone: string): boolean => { try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true; } catch { return false; } };

/** الخانات بترتيب الشاشة من فوق لتحت — نفس ترتيب الملخص والفوكس. */
export function bookingFields(options: BookingFieldsOptions): readonly FieldSpec<BookingDraft>[] {
  const fields: FieldSpec<BookingDraft>[] = [];
  if (!options.fixedFamily) fields.push(
    { name: 'family_id', id: 'booking-family', label: 'الأسرة', required: true, kind: 'select' },
    { name: 'child_id', id: 'booking-child', label: 'الطفل', required: true, kind: 'select' },
  );
  // المنطقة الزمنية خانة زي أي خانة: القاعدة بترفض الاسم اللي النطام مش عارفه، والرسالة من الكتالوج (`timezoneInvalid`).
  fields.push(
    { name: 'teacher_id', id: 'booking-teacher', label: 'المدرس', required: true, kind: 'select' },
    { name: 'package_id', id: 'booking-package', label: 'الباقة', required: true, kind: 'select' },
  );
  // شاشة التغيير مابتعرضش التاريخ ولا العملة ولا سبب الأثر الرجعي،
  // فماينفعش يبقوا في العقد: خانة إجبارية مش مرسومة بتقفل الحفظ ومفيش حاجة الموظف يعملها.
  if (!options.fixedFamily) fields.push(
    { name: 'start_date', id: 'booking-start', label: 'تاريخ البداية (القاهرة)', required: true, kind: 'date' },
    // النهاية اختيارية (فاضي = مفتوح)، وترتيبها مع البداية بيتقال في سطر سبب التعطيل مش كخطأ خانة.
    { name: 'end_date', id: 'booking-end', label: 'تاريخ النهاية (اختياري)', kind: 'date' },
  );
  if (!options.fixedFamily && options.needsBackdate) fields.push({ name: 'backdate_reason', id: 'booking-backdate', label: 'سبب الإدخال بأثر رجعي', required: true });
  if (!options.fixedFamily) fields.push({ name: 'currency', id: 'booking-currency', label: 'عملة الاشتراك', required: true, kind: 'select' });
  fields.push({ name: 'tz', id: 'booking-tz', label: 'المنطقة الزمنية', required: true, rule: value => (value.trim() !== '' && !validZone(value.trim()) ? 'timezoneInvalid' : null) });
  // المواعيد مجموعة: العدد المطلوب جاي من الباقة، والصفوف لكل واحد معرّف خاص عشان الملخص يودّي على الصف الغلط.
  if (options.slotsNeeded > 0) fields.push({ name: 'schedules', id: 'booking-slot-0', label: 'مواعيد الحصص', kind: 'group' });
  if (options.capacityOverride) fields.push({ name: 'override_reason', id: 'booking-override', label: 'سبب استثناء حد الساعات', required: options.overrideAtLimit });
  // ٩ ديسمبر ٢٠٢٦ (QA SUB/2026/00185): المفتاح تصنيف مش سبب — عند الحد السبب الحقيقي ملاحظة حرة إجبارية.
  if (options.capacityOverride && options.overrideAtLimit) fields.push({ name: 'override_note', id: 'booking-override-note', label: 'اكتب سبب تجاوز حد الساعات', required: true });
  return fields;
}

/** خانات صف ميعاد واحد: اليوم والساعة. */
export function bookingSlotFields(index: number): readonly FieldSpec<BookingDraft>[] {
  const row = index + 1;
  return [
    { name: 'schedules', id: `booking-slot-weekday-${index}`, label: `يوم الحصة ${row}`, required: true, kind: 'select', value: values => String(values.schedules[index]?.weekday ?? '') },
    { name: 'schedules', id: `booking-slot-start-${index}`, label: `ساعة بداية الحصة ${row}`, required: true, value: values => values.schedules[index]?.start_local ?? '' },
  ];
}

/**
 * عدد المواعيد مش مطابق للي الباقة بتطلبه — رسالة المجموعة من الكتالوج (`scheduleSlotCount`).
 * العقد بياخد النص الجاهز مش المفتاح، فبنقراه من الكتالوج هنا بدل ما الشاشة تكتبه.
 */
export function bookingScheduleProblem(values: { schedules: readonly BookingSlot[] }, slotsNeeded: number): FieldProblems {
  if (slotsNeeded <= 0 || values.schedules.length === slotsNeeded) return {};
  const text = formMessage('scheduleSlotCount' as Parameters<typeof formMessage>[0], { label: 'مواعيد الحصص', value: '', params: { need: slotsNeeded, have: values.schedules.length } });
  return { 'booking-slot-0': text };
}
