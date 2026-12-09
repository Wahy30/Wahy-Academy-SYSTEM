// خانات الإيقاف المؤقت والنهائي — الوصف هنا، والشاشات بتربط بس.
//
// اللي مش خانة ويفضل على الشاشة: سطر الشرح فوق الخانات، ورسالة الـ`DateField` لو اختار تاريخ برّه النطاق.
//
// ٩ ديسمبر ٢٠٢٦ (قرار أحمد): الإيقاف المؤقت والنهائي بقوا نفس شكل فورم الإنشاء والمدرس — نجمة، ورسالة
// عند كل خانة، وملخص فوق، وعدّاد وتحذير على النص الحر، **والزرار شغّال**. الزرار المقفول من غير رسالة
// كان بيسيب الموظف قدام زرار ميت ومش عارف ليه.
import type { FieldSpec } from '../../../web/form';
import { NOTE_MAX } from '../keys';

export type PauseDraft = { return_date: string; hold_until: string; note: string };
export type StopDraft = { stop_reason_key: string; note: string };

export const blankPause = (): PauseDraft => ({ return_date: '', hold_until: '', note: '' });
export const blankStop = (): StopDraft => ({ stop_reason_key: '', note: '' });

/** سبب قفل الزرار الوحيد المسموح: الاشتراك مقفول أو فيه عملية شغالة — ودي مش خانة ناقصة. */
export const LOCKED_REASON = 'الاشتراك مقفول أو فيه عملية لسه شغالة. استنى لحد ما تخلص وبعدها جرّب.';

/** الإيقاف المؤقت: تاريخ الرجوع إجباري، وحجز المكان اختياري، والملاحظة نص حر بحد واحد للسيستم. */
export const pauseFields = (): readonly FieldSpec<PauseDraft>[] => [
  { name: 'return_date', id: 'lifecycle-return-date', label: 'تاريخ الرجوع (القاهرة)', required: true, kind: 'date' },
  { name: 'hold_until', id: 'lifecycle-hold-until', label: 'المكان محجوز لحد (حسب الاتفاق، اختياري)', kind: 'date' },
  { name: 'note', id: 'lifecycle-pause-note', label: 'ملاحظة (اختياري)', note: { maxLength: NOTE_MAX } },
];

/** الإيقاف النهائي: السبب إجباري من القايمة المعتمدة، والملاحظة زي الإيقاف المؤقت بالحرف. */
export const stopFields = (): readonly FieldSpec<StopDraft>[] => [
  { name: 'stop_reason_key', id: 'lifecycle-stop-reason', label: 'سبب الإيقاف', required: true, kind: 'select' },
  { name: 'note', id: 'lifecycle-stop-note', label: 'ملاحظة (اختياري)', note: { maxLength: NOTE_MAX } },
];
