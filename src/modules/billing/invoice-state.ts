/**
 * قرار المنسق 7 ديسمبر 2026 (اللجنة، أغلبية ٢ ضد ١): **حالة المستند وحالة التسوية حاجتين منفصلتين.**
 *
 * «حالة المستند بتحدد دورة حياة الفاتورة، وحالة التسوية بتوصف المتبقي وطريقة تغطيته. حالة التسوية مشتقة
 * حصريًا من صافي الدفعات والإشعارات الدائنة الفعّالة المخصصة للفاتورة، وpaid_amount = صافي الدفعات
 * المخصصة فقط. انعدام المتبقي مش دليل على السداد النقدي، وممنوع تعديل حالة التسوية يدويًا.»
 *
 * اللي اترفض بالإجماع ومتعملوش: `paid` بمعنى «المتبقي صفر» · حالة لتطبيق إشعار دائن بس · `void` لمجرد
 * إشعار دائن كامل · `closed` بديل لحالة السداد · `refunded` لمجرد إشعار · `overpaid` كحالة للفاتورة
 * (الزيادة رصيد للأسرة) · `overdue` كحالة تسوية (مؤشر مستقل).
 *
 * العيب اللي الدالة دي بتقفله: `invoices.status` كان بيتحسب في أربع مسارات فلوس، وكلهم بيقارنوا
 * `allocated` بالإجمالي. و`allocated` (INVOICE_ALLOCATED_SQL) مش «مدفوع»: نقد صافي بعد العكوس +
 * إشعارات دائنة + أرصدة مطبّقة. فالفاتورة اللي اتقفلت بإشعار دائن كانت بتطلع «مسددة» بلا أي فلوس.
 */
export type DocumentState = 'draft' | 'issued' | 'void';
export type SettlementState =
  | 'unsettled'
  | 'partially_settled'
  | 'settled_in_full'
  | 'settled_by_credit'
  | 'mixed_settlement'
  | 'no_amount_due';
export type InvoiceStatus = 'open' | 'partial' | 'paid' | 'void';
export interface InvoiceStateInput { total: number; paid: number; credited: number; void: boolean; draft?: boolean }
export interface DerivedInvoiceState {
  document: DocumentState;
  /** null على المسودة والملغاة — حالة التسوية للصادرة غير الملغاة بس. */
  settlement: SettlementState | null;
  /** صافي الدفعات المخصصة بس — الإشعارات الدائنة مش داخلة هنا أبدًا. */
  paidAmount: number;
  /** صافي الإشعارات الدائنة + الأرصدة المطبّقة. */
  creditedAmount: number;
  remaining: number;
}

/**
 * `paid` و`credited` بيتقرأوا منفصلين من نفس استعلام `queries.ts:173` (`cash` و`creditNote + creditApplied`).
 * الترتيب مهم: الفلوس الحقيقية بتحكم الأول، عشان فاتورة مدفوعة كاملة وبعدين اتخصم منها إشعار جزئي تفضل
 * «مسددة بالكامل» — الفلوس كفّت، والإشعار بقى رصيد للأسرة مش سبب لفتح الدين تاني (قرار 7 ديسمبر 2026).
 * عشان كده شرط `C=0` في قاعدة `settled_in_full` مش بيطبق على `P >= T`.
 */
export function invoiceState(input: InvoiceStateInput): DerivedInvoiceState {
  const { total, paid, credited } = input;
  const base = { paidAmount: paid, creditedAmount: credited, remaining: total - paid - credited };
  if (input.draft) return { document: 'draft', settlement: null, ...base };
  if (input.void) return { document: 'void', settlement: null, ...base };
  if (total === 0 && paid === 0 && credited === 0) return { document: 'issued', settlement: 'no_amount_due', ...base };
  if (paid >= total) return { document: 'issued', settlement: 'settled_in_full', ...base };
  if (paid === 0 && credited === 0) return { document: 'issued', settlement: 'unsettled', ...base };
  if (paid === 0 && base.remaining === 0) return { document: 'issued', settlement: 'settled_by_credit', ...base };
  if (paid > 0 && credited > 0 && base.remaining <= 0) return { document: 'issued', settlement: 'mixed_settlement', ...base };
  return { document: 'issued', settlement: 'partially_settled', ...base };
}

/**
 * المرآة القديمة للعمود المخزّن (`invoices.status`) — **للتوافق بس، مش للعرض.**
 *
 * العرض كله بيقرأ `invoiceState`. العمود بيفضل بيتكتب لأن تسعة استعلامات أهلية لسه بتقراه وبتفترض إن
 * `IN ('open','partial')` = «لسه عليه فلوس»:
 * `aging.ts:52` · `overdue-service.ts:11` · `paylinks/service.ts:178,189` · `email/service.ts:143` ·
 * `invoice-mismatch.ts:25` · `portal/service.ts:113` · `duplicates.ts:15` · `queries.ts:165` ·
 * `early-warnings.ts:88`.
 *
 * دين تقني (قرار المنسق 7 ديسمبر 2026): تحويل التسعة لـ`remaining > 0` بند لوحده، وبعده العمود يتشال.
 * لحد ما ده يحصل: **`paid` هنا معناها «مفيش متبقي» مش «فلوس اتدفعت»** — عشان كده الفاتورة المقفولة
 * بإشعار دائن بتتكتب `paid` في العمود وبتتعرض «مسوّاة بإشعار دائن» من `invoiceState`.
 */
export function invoiceStateOf(row: { total: number; cash: number; allocated: number; status: string }): DerivedInvoiceState {
  return invoiceState({ total: row.total, paid: row.cash, credited: row.allocated - row.cash, void: row.status === 'void' });
}

export function mirrorInvoiceStatus(state: DerivedInvoiceState, allocated: number): InvoiceStatus {
  if (state.document === 'void') return 'void';
  if (state.remaining <= 0) return 'paid';
  return allocated > 0 ? 'partial' : 'open';
}
