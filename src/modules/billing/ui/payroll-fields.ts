// خانات شاشة المرتبات — الوصف هنا، والشاشة بتربط بس (٩ ديسمبر ٢٠٢٦).
//
// الشاشة فيها ٤ فورمات صغيرة، وكل واحد ليه وصفه:
//   ١. محرر الاستحقاق (٦ خانات): المدرس، التصنيف، بداية الفترة، نهايتها، المبلغ، العملة.
//   ٢. تسجيل الصرف (٢): المبلغ، تاريخ الصرف.
//   ٣. سبب الإلغاء / سبب العكس (١): قايمة.
//   ٤. تقرير الفترة (٣): من، إلى، العملة.
//
// مفيش أي حساب هنا ومفيش أي نص رسالة: المبالغ بتتقرا بنفس `moneyInputError` بتاعة الفواتير،
// والنصوص كلها مفاتيح في الكتالوج. معادلات المرتبات نفسها في `payroll-client.ts` ومش بتتلمس.
import type { FieldSpec } from '../../../web/form';
import { moneyInputError } from './money';
import { moneyText } from '../../../shared/ui/money';
import { parseMinor } from './money';
import { cairoToday } from '../../../shared/time';

export type PayrollDraftForm = {
  teacher_id: string;
  category_code: string;
  period_start: string;
  period_end: string;
  amount: string;
  currency: string;
};

/** محرر الاستحقاق — نفس ترتيب الخانات في الشاشة، فنفس ترتيب الملخص والفوكس. */
export function payrollDraftFields(draft: PayrollDraftForm, today: string = cairoToday(new Date())): readonly FieldSpec<PayrollDraftForm>[] {
  return [
    { name: 'teacher_id', id: 'payroll-teacher', label: 'المدرس', required: true, kind: 'select' },
    { name: 'category_code', id: 'payroll-category', label: 'تصنيف المصروف', required: true, kind: 'select' },
    { name: 'period_start', label: 'بداية الفترة', required: true, kind: 'date' },
    {
      name: 'period_end', label: 'نهاية الفترة / تاريخ الترحيل', required: true, kind: 'date',
      // نهاية الفترة بعد البداية بالضرورة، ومش في المستقبل: تاريخ الترحيل بيتحسب منها.
      rule: (value, values) => value > today ? 'dateInFuture' : values.period_start && value <= values.period_start ? 'payrollPeriodOrder' : null,
    },
    { name: 'amount', id: 'payroll-amount', label: 'المبلغ', required: true, rule: value => moneyInputError(value) },
    { name: 'currency', id: 'payroll-currency', label: 'العملة', required: true, kind: 'select' },
  ];
}

export type PayrollPayForm = { amount: string; paid_on: string };

/**
 * تسجيل الصرف: المبلغ مش أكبر من المتبقي على الاستحقاق، والتاريخ بين تاريخ الترحيل والنهارده.
 * رسالة «أكبر من المتبقي» بتقول الرقم بنفسها — مفيش «أكبر من المتبقي» من غير رقم.
 */
export function payrollPayFields(
  draft: PayrollPayForm,
  row: { outstanding: number | null; currency: string; posting_date: string | null },
  today: string = cairoToday(new Date()),
): readonly FieldSpec<PayrollPayForm>[] {
  const remaining = row.outstanding ?? 0;
  return [
    {
      name: 'amount', label: `المبلغ (${row.currency})`, required: true,
      rule: value => {
        const problem = moneyInputError(value);
        if (problem) return problem;
        const minor = parseMinor(value);
        if (minor === null || minor <= remaining) return null;
        return { key: 'payrollAmountOverRemaining', params: { amount: moneyText(remaining), currency: row.currency } };
      },
    },
    {
      name: 'paid_on', label: 'تاريخ الصرف', required: true, kind: 'date',
      rule: value => value > today ? 'dateInFuture' : row.posting_date && value < row.posting_date ? 'dateTooEarly' : null,
    },
  ];
}

/** سبب الإلغاء أو سبب العكس — قايمة واحدة إجبارية، والليبل بيقول السبب. */
export function payrollReasonField(kind: 'cancel' | 'void'): FieldSpec<{ reason: string }> {
  return { name: 'reason', label: kind === 'cancel' ? 'سبب الإلغاء' : 'سبب العكس', required: true, kind: 'select' };
}

export type PayrollReportForm = { period_start: string; period_end: string; currency: string };

/** تقرير الفترة — قراءة بس، بس الخانات بتتحقق بنفس العقد. */
export function payrollReportFields(draft: PayrollReportForm, today: string = cairoToday(new Date())): readonly FieldSpec<PayrollReportForm>[] {
  return [
    { name: 'period_start', label: 'من', required: true, kind: 'date' },
    {
      name: 'period_end', label: 'إلى', required: true, kind: 'date',
      rule: (value, values) => value > today ? 'dateInFuture' : values.period_start && value <= values.period_start ? 'payrollPeriodOrder' : null,
    },
    { name: 'currency', label: 'العملة', required: true, kind: 'select' },
  ];
}
