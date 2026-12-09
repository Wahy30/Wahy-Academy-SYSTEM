// حقول تسجيل صرف استحقاق العامل — كل الوصف هنا، والشاشة بتربط بس.
import type { FieldSpec } from '../../../web/form';
import { moneyText } from '../../../shared/ui/money';
import { parseMinor } from './money';
import type { StaffPayrollDetail } from './staff-payroll-client';

export type StaffPayrollPayDraft = { amount: string; payment_date: string };

/** المبلغ وتاريخ الصرف. السيرفر بيرفض أي مبلغ أكبر من المتبقي، فالقاعدة هنا بتقولها قبل الإرسال. */
export const staffPayrollPayFields = (detail: StaffPayrollDetail): FieldSpec<StaffPayrollPayDraft>[] => [
  {
    name: 'amount', label: 'المبلغ', id: 'staff-payroll-amount', required: true,
    rule: (value) => {
      const minor = parseMinor(value);
      if (minor === null) return 'moneyAmount';
      return minor > detail.outstanding ? { key: 'moneyOverMax', params: { max: moneyText(detail.outstanding, detail.currency) } } : null;
    },
  },
  { name: 'payment_date', label: 'تاريخ الصرف', id: 'staff-payroll-date', required: true, kind: 'date' },
];
