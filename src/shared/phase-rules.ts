/**
 * قواعد أطوار أي إرسال (٨ ديسمبر ٢٠٢٦): منطق خالص، مفيش react ولا state ولا شبكة.
 *
 * العيب اللي الملف ده بيصلحه: الهوكات كانت بتعرّف `locked = phase !== 'idle'`، فأي محاولة
 * فاشلة أو ناجحة بتقفل الفورم نهائيًا والزرار بيتعطّل من غير سبب ظاهر.
 * القاعدة هنا: القفل مش عقوبة على المحاولة — القفل معناه «فيه طلب في الطير» أو «إحنا مش عارفين».
 */
export type MutationPhase = 'idle' | 'pending' | 'reviewing' | 'rejected' | 'stale' | 'uncertain' | 'complete';

export type PhaseRules = {
  /** الزرار بيتعطّل امتى. */
  submitDisabled: boolean;
  /** فيه طلب شغال دلوقتي (للسبينر). ده اللي بيمنع الضغط المكرر — مش القفل. */
  busy: boolean;
  /** السبب اللي رجع من السيرفر يتعرض في مكانه. */
  showReason: boolean;
  /** مخرج «مراجعة» — للحالة الوحيدة اللي إحنا مش عارفين فيها حصل إيه. */
  showReview: boolean;
};

const RULES: Record<MutationPhase, PhaseRules> = {
  idle: { submitDisabled: false, busy: false, showReason: false, showReview: false },
  // الطلب في الطير: مفيش ضغط تاني (ده حارس التكرار) — والسبينر ظاهر.
  pending: { submitDisabled: true, busy: true, showReason: false, showReview: false },
  // المراجعة نفسها شغالة: نفس معاملة pending.
  reviewing: { submitDisabled: true, busy: true, showReason: false, showReview: false },
  // رفض معروف: الفورم محتاج تصحيح، مش ميت. الزرار شغّال والسبب لازم يظهر معاه.
  rejected: { submitDisabled: false, busy: false, showReason: true, showReview: false },
  // البيانات اتغيّرت (تعارض معروف): مفيش كتابة حصلت، والصف اللي في إيد الموظف بايت —
  // فالإرسال مقفول مش لأننا مش عارفين، لكن لأن الكتابة فوق صف بايت هترجع نفس التعارض.
  // الطريق الوحيد: مراجعة تقرا الصف الجديد، وبعدها يبعت. السبب مختلف عن uncertain.
  stale: { submitDisabled: true, busy: false, showReason: true, showReview: true },
  // مش عارفين حصل إيه: القفل الوحيد المسموح، ومخرج المراجعة.
  uncertain: { submitDisabled: true, busy: false, showReason: true, showReview: true },
  // خلص بنجاح: مفيش حاجة تتعمل تاني، ومفيش مشكلة تتعرض.
  complete: { submitDisabled: true, busy: false, showReason: false, showReview: false },
};

/** الطور المجهول بيتصرف زي `uncertain`: مش عارفين → قفل + مراجعة، ومفيش سبب معروف نعرضه. */
const UNKNOWN: PhaseRules = { submitDisabled: true, busy: false, showReason: false, showReview: true };

export function phaseRules(phase: MutationPhase | string | null | undefined): PhaseRules {
  if (phase === null || phase === undefined) return UNKNOWN;
  return Object.prototype.hasOwnProperty.call(RULES, phase) ? RULES[phase as MutationPhase] : UNKNOWN;
}
