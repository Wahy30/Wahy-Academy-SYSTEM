// خانات تسجيل الدفعة وطلب تسجيلها — الوصف هنا، والشاشة بتربط بس.
//
// اللي مش خانة ويفضل على الشاشة: تحقق التوزيع على الفواتير (مجموع التخصيصات = المبلغ، والتخصيص أكبر من
// المتبقي) لأنه بيحتاج الفواتير المحمّلة من السيرفر، مش قيمة خانة. وده بيظهر كرسالة عامة بعد ما الخانات تبقى سليمة.
import type { FieldSpec } from '../../../web/form';
import { moneyInputError } from './money';

export type PaymentLineDraft = { id: string; invoice: string; amount: string };

/** اللي الفورم بيجمعه من الموظف. نفس أسماء الخانات اللي كانت في الشاشة، عشان الحفظ ما يتغيّرش. */
export type PaymentDraft = {
  family_id: string;
  currency: string;
  amount: string;
  paid_at: string;
  external_ref: string;
  account_id: string;
  lines: readonly PaymentLineDraft[];
};

export type PaymentFieldsOptions = {
  /** المحاسب بيسجّل مباشرة: الفاتورة بتتاختار من قايمة. غيره بيكتب رقمها بإيده. */
  privileged: boolean;
};

/**
 * خانات الدفعة بترتيب الشاشة من فوق لتحت — نفس ترتيب الملخص والفوكس.
 * قاعدة المبلغ هي نفسها اللي في `money.ts` (المسافة، الفاصلة، السالب، الصفر، السقف)، فمفيش قاعدة تانية للفلوس.
 */
export function paymentFields(draft: PaymentDraft, options: PaymentFieldsOptions): readonly FieldSpec<PaymentDraft>[] {
  const fields: FieldSpec<PaymentDraft>[] = [
    { name: 'family_id', id: 'pay-family', label: 'الأسرة', required: true, kind: 'select' },
    { name: 'currency', id: 'pay-currency', label: 'العملة', required: true, kind: 'select' },
    { name: 'amount', id: 'pay-amount', label: 'المبلغ المستلم (بالعملة المختارة)', required: true, rule: value => moneyInputError(value) },
    { name: 'paid_at', id: 'pay-date', label: 'تاريخ الدفع (القاهرة)', required: true, kind: 'date' },
  ];
  // صفوف التوزيع: كل صف خانتين، ولكل واحدة معرّفها عشان الملخص يودّي على الصف الغلط مش على أول صف.
  draft.lines.forEach((_, index) => {
    const row = index + 1;
    fields.push({
      name: 'lines', id: `pay-line-${index}-invoice`, label: `الفاتورة ${row}`, required: true,
      kind: options.privileged ? 'select' : 'text', value: values => values.lines[index]?.invoice ?? '',
    });
    fields.push({
      name: 'lines', id: `pay-line-${index}-amount`, label: `مبلغ التخصيص ${draft.currency || ''}`.trim(), required: true,
      value: values => values.lines[index]?.amount ?? '', rule: value => moneyInputError(value),
    });
  });
  return fields;
}
