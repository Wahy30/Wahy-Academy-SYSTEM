/** قرار المنسق ٧ ديسمبر ٢٠٢٦: `amount_mismatch` اتقسّم لستة أكواد (ميجريشن 0192) — كل شرط من شروط
 *  المطابقة في 0032 بقى يطلع كوده بدل ما الستة يتلمّوا في كود واحد يخلّي «القيد مش مطابق» تهمة عامة.
 *  الملف ده مشترك بين الـworker (الـstore) والشاشة، عشان العيلة تبقى تعريف واحد — مفيش نسخة تانية.
 *  الكود القديم `amount_mismatch` باقي جوه العيلة: صفوف القبول المسجّلة قبل التقسيم (0184) بتفضل سارية. */
/** أكواد بنود المطابقة المعروفة — مصدر واحد للـworker والشاشة. أي كود بيطلع من view ومش هنا = الشاشة مش هتعرفه. */
export const ISSUE_CODES=['invalid_source','missing','duplicate','orphan','amount_mismatch','unposted_draft','unsupported_source','cancellation_without_receipt','receipt_without_restore','restore_without_receipt','posting_kind_mismatch','journal_currency_mismatch','reversal_entry_mismatch','posting_date_mismatch','line_count_mismatch','line_amount_mismatch'] as const;
export const AMOUNT_MISMATCH_CODES = ['amount_mismatch','posting_kind_mismatch','journal_currency_mismatch','reversal_entry_mismatch','posting_date_mismatch','line_count_mismatch','line_amount_mismatch'] as const;
export const isAmountMismatch = (code: string): boolean => (AMOUNT_MISMATCH_CODES as readonly string[]).includes(code);
/** كود التخزين في جدول القبول: العيلة بتتخزن بكودها القديم (قيد CHECK في 0184 عشرة أكواد، وإعادة بناء الجدول بتلمس trigger الحارس). */
export const acceptanceCode = (code: string): string => isAmountMismatch(code) ? 'amount_mismatch' : code;
