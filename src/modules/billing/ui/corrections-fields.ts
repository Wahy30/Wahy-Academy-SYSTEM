// حقول قسمي «عكس دفعة» و«إشعار دائن» في شاشة التصحيحات — الوصف هنا، والشاشة بتربط بس.
import type { FieldSpec } from '../../../web/form';
import { moneyText } from '../../../shared/ui/money';
import { parseMinor } from './money';
import { validId, validInvoiceReference, validPaymentReference } from './client';

/** اللي بيتكتب في قسم عكس الدفعة: رقم الدفعة، سبب العكس، والإقرار. */
export type ReversalDraft = { payment_ref: string; written: string; sure: boolean };
/** اللي بيتكتب في قسم الإشعار الدائن: رقم الفاتورة، المبلغ، والسبب. */
export type CreditDraft = { invoice_ref: string; amount: string; reason: string };

/** رقم الدفعة: المعرّف الداخلي أو الرقم المقروء PAY/YYYY/NNNNN. */
export const paymentRefOk = (value: string): boolean => {
  const text = value.trim();
  return validId(text) || validPaymentReference(text);
};

export const reversalFields = (): FieldSpec<ReversalDraft>[] => [
  { name: 'payment_ref', label: 'رقم الدفعة', id: 'reverse-payment-id', required: true, rule: (value) => paymentRefOk(value) ? null : 'lookupRequired' },
  { name: 'written', label: 'سبب العكس', id: 'reverse-written', required: true, rule: (value) => value.trim().length < 8 ? { key: 'minLength', params: { min: 8 } } : null },
  // الإقرار مالهوش نص في الرسالة: «الإقرار» اسم قصير للحقل، والنص الطويل على الشيك بوكس نفسه.
  { name: 'sure', label: 'الإقرار', id: 'reverse-sure', value: (values) => values.sure ? '1' : '', rule: (value) => value === '1' ? null : 'mustConfirm' },
];

/** المبلغ لازم يكون موجب ومش أكبر من الفاضل على الفاتورة (`creditable` بالقروش). */
export const creditNoteFields = (creditable: number, currency: string, reasons: readonly string[] | null): FieldSpec<CreditDraft>[] => [
  { name: 'invoice_ref', label: 'رقم الفاتورة', id: 'credit-invoice-id', required: true, rule: (value) => validId(value.trim()) || validInvoiceReference(value.trim()) ? null : 'lookupRequired' },
  {
    name: 'amount', label: 'المبلغ', id: 'credit-amount', required: true,
    rule: (value) => {
      const minor = parseMinor(value);
      if (minor === null) return 'moneyAmount';
      return minor > creditable ? { key: 'moneyOverMax', params: { max: moneyText(creditable, currency) } } : null;
    },
  },
  { name: 'reason', label: 'السبب', id: 'credit-reason', required: true, kind: 'select', rule: (value) => reasons?.includes(value) ? null : 'choiceSingle' },
];
