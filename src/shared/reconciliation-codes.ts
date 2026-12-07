/** قرار المنسق ٧ ديسمبر ٢٠٢٦: `amount_mismatch` اتقسّم لستة أكواد (ميجريشن 0192) — كل شرط من شروط
 *  المطابقة في 0032 بقى يطلع كوده بدل ما الستة يتلمّوا في كود واحد يخلّي «القيد مش مطابق» تهمة عامة.
 *  الملف ده مشترك بين الـworker (الـstore) والشاشة، عشان العيلة تبقى تعريف واحد — مفيش نسخة تانية.
 *  الكود القديم `amount_mismatch` باقي جوه العيلة: صفوف القبول المسجّلة قبل التقسيم (0184) بتفضل سارية. */
/** أكواد بنود المطابقة المعروفة — مصدر واحد للـworker والشاشة. أي كود بيطلع من view ومش هنا = الشاشة مش هتعرفه. */
export const ISSUE_CODES=['invalid_source','missing','duplicate','orphan','amount_mismatch','unposted_draft','unsupported_source','cancellation_without_receipt','receipt_without_restore','restore_without_receipt','posting_kind_mismatch','journal_currency_mismatch','reversal_entry_mismatch','posting_date_mismatch','line_count_mismatch','line_amount_mismatch'] as const;
export const AMOUNT_MISMATCH_CODES = ['amount_mismatch','posting_kind_mismatch','journal_currency_mismatch','reversal_entry_mismatch','posting_date_mismatch','line_count_mismatch','line_amount_mismatch'] as const;
export const isAmountMismatch = (code: string): boolean => (AMOUNT_MISMATCH_CODES as readonly string[]).includes(code);
/**
 * سبب قبول بند مطابقة — **قاعدة واحدة للـworker والشاشة** (قرار أحمد 7 ديسمبر 2026، 8:41 م):
 * إلزامي، ١٥ حرف على الأقل، لازم فيه حرف عربي، وممنوع كود نظام خام (snake_case / underscore) يظهر للمستخدم.
 * بيرجّع نص السبب للمستخدم (السبب + الحد + اللي يتعمله)، أو `null` لو السبب مقبول.
 * ليه: على الستيدج اتسجلت أسباب إنجليزية وكلام اختبار ونفس النص ثلاث مرات — القبول immutable،
 * فالنص الغلط بيفضل للأبد.
 */
export const ACCEPTANCE_REASON_MIN=15, ACCEPTANCE_REASON_MAX=300;
export function acceptanceReasonProblem(reason: string): string | null {
  const v = reason.trim();
  if (v.length < ACCEPTANCE_REASON_MIN) return 'سبب القبول لازم '+ACCEPTANCE_REASON_MIN+' حرف على الأقل (كتبت '+v.length+'). اكتب سبب واضح بالعربي: ليه البند مقبول ومين راجعه.';
  if (v.length > ACCEPTANCE_REASON_MAX) return 'سبب القبول أطول من '+ACCEPTANCE_REASON_MAX+' حرف. اختصره لحد '+ACCEPTANCE_REASON_MAX+' حرف.';
  if (!/[\u0600-\u06FF]/.test(v)) return 'سبب القبول لازم يكون بالعربي — النص الحالي مفيهوش حرف عربي واحد. اكتب السبب بالعربي.';
  if (/[A-Za-z0-9]_[A-Za-z0-9_]/.test(v)) return 'سبب القبول فيه كود نظام خام (زي amount_mismatch). اكتب السبب بكلام عادي من غير أكواد.';
  return null;
}
/** كود التخزين في جدول القبول: العيلة بتتخزن بكودها القديم (قيد CHECK في 0184 عشرة أكواد، وإعادة بناء الجدول بتلمس trigger الحارس). */
export const acceptanceCode = (code: string): string => isAmountMismatch(code) ? 'amount_mismatch' : code;
