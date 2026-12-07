/**
 * قرار المنسق 7 ديسمبر 2026: حالة الفاتورة **بتتشتق** من أرقامها، مش من العمود المخزّن.
 *
 * العيب اللي الدالة دي بتقفله: `invoices.status` كان بيتحسب في أربع مسارات فلوس، كل واحد بشرطه
 * (`service.ts:120`، `credit-notes.ts:101`، `credit-applications.ts:41`، `payment-reversals.ts:85`)،
 * وكلهم كانوا بيقارنوا `allocated` بالإجمالي. و`allocated` (INVOICE_ALLOCATED_SQL) مش «مدفوع»:
 * نقد صافي بعد العكوس + إشعارات دائنة + أرصدة مطبّقة. فالفاتورة اللي اتقفلت بإشعار دائن
 * كانت بتطلع «مسددة» من غير أي فلوس مدفوعة.
 *
 * القاعدة الواحدة: `paid` = فلوس حقيقية بس، `credited` = خصم من الرصيد المدين.
 * الإقفال بالإشعار بيتشال في علم منفصل (`closedByCredit`) عشان العمود يفضل على نفس الـenum
 * الموجود (open/partial/paid/void) من غير حالة جديدة ولا ميجريشن ولا ترحيل بيانات.
 */
export type InvoiceStatus = 'open' | 'partial' | 'paid' | 'void';
export type DerivedInvoiceState = { status: InvoiceStatus; closedByCredit: boolean };
export type InvoiceStateInput = { total: number; paid: number; credited: number; void: boolean };

/**
 * `paid` و`credited` بيتقرأوا منفصلين من نفس استعلام `queries.ts:173` (`cash` و`creditNote + creditApplied`).
 * الترتيب هنا مهم: الفلوس الحقيقية بتتحكم الأول، عشان فاتورة مدفوعة كاملة وبعدين اتخصم منها إشعار جزئي
 * تفضل «مسددة» — الفلوس كفّت، والإشعار بقى رصيد للأسرة مش سبب لفتح الدين تاني.
 */
export function invoiceState(input: InvoiceStateInput): DerivedInvoiceState {
  if (input.void) return { status: 'void', closedByCredit: false };
  const { total, paid, credited } = input;
  if (paid >= total) return { status: 'paid', closedByCredit: false };
  // `<= 0` مش `=== 0`: داتا قديمة ممكن يكون فيها خصم أكبر من المتبقي، والإقفال هو التفسير الصح ليها.
  if (total - paid - credited <= 0 && credited > 0) return { status: paid > 0 ? 'partial' : 'open', closedByCredit: true };
  return { status: paid > 0 ? 'partial' : 'open', closedByCredit: false };
}
