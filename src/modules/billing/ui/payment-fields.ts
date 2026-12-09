// خانات شاشة الدفعة — الوصف هنا، والشاشة بتربط بس.
//
// الرسايل اللي مش من كتالوج الفورم (مبلغ مش رقم، مجموع التخصيصات، مرجع خارجي مكرر) بتيجي من
// `money.ts` و`shared/external-ref.ts` — نفس الملفات اللي السيرفر بيستخدمها — وبتوصل للعقد عن طريق
// خريطة `problems` (رسالة الخانة المحددة)، فمفيش نص رسالة في الشاشة.
import type { FieldSpec } from '../../../web/form';

export type PaymentLine = { id: string; invoice: string; amount: string };
export type PaymentDraft = { family: string; currency: string; amount: string; date: string; external_ref: string; lines: readonly PaymentLine[] };

export type PaymentFieldsOptions = {
  /** الأسرة جاية من بطاقتها (وضع «دفعة من بطاقة الأسرة») — مفيش خانة اختيار. */
  fixedFamily: boolean;
  /** الفاتورة بتتختار من قايمة (محاسب/إدارة أو خيارات السيلز) — وإلا نص حر. */
  invoiceSelect: boolean;
};

/** الخانات بترتيب ظهورها: نفس ترتيب الملخص والفوكس. */
export function paymentFields(options: PaymentFieldsOptions): readonly FieldSpec<PaymentDraft>[] {
  const fields: FieldSpec<PaymentDraft>[] = [];
  if (!options.fixedFamily) fields.push({ name: 'family', id: 'payment-family', label: 'الأسرة', required: true, kind: 'select' });
  fields.push(
    { name: 'currency', id: 'payment-currency', label: 'العملة', required: true, kind: 'select' },
    { name: 'amount', id: 'payment-amount', label: 'المبلغ المستلم', required: true },
    { name: 'date', id: 'payment-date', label: 'تاريخ الدفع', required: true, kind: 'date' },
    { name: 'external_ref', id: 'payment-external_ref', label: 'مرجع العملية الخارجي' },
    // التوزيع كله: «المجموع مش مطابق» و«نفس الفاتورة متكررة» مشاكل مجموعة، مش سطر.
    { name: 'lines', id: 'payment-alloc-0', label: 'توزيع الدفعة على الفواتير', kind: 'group' },
  );
  options.invoiceSelect; // الشكل (قايمة أو نص) بيتحدد في الشاشة؛ العقد شايف نفس الخانة في الحالتين.
  return fields;
}

/** خانات سطر توزيع واحد: الفاتورة ومبلغها. */
export function paymentLineFields(index: number, invoiceSelect: boolean): readonly FieldSpec<PaymentDraft>[] {
  const number = index + 1;
  return [
    { name: 'lines', id: `payment-alloc-invoice-${index}`, label: `الفاتورة ${number}`, required: true, kind: invoiceSelect ? 'select' : 'text', value: values => values.lines[index]?.invoice ?? '' },
    { name: 'lines', id: `payment-alloc-amount-${index}`, label: `مبلغ التخصيص ${number}`, required: true, value: values => values.lines[index]?.amount ?? '' },
  ];
}

/** كل خانات الشاشة: الرأس + سطر لكل توزيع. */
export function paymentFormFields(options: PaymentFieldsOptions, lineCount: number): readonly FieldSpec<PaymentDraft>[] {
  const fields = [...paymentFields(options)];
  for (let index = 0; index < lineCount; index++) fields.push(...paymentLineFields(index, options.invoiceSelect));
  return fields;
}
