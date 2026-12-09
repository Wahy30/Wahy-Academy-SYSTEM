// حقول فترة تقرير صرف Meta — الوصف هنا، والشاشة بتربط بس (عقد الحقول الإجبارية).
import type { FieldSpec } from '../../../web/form';
import { META_SPEND_MAX_DAYS, validMetaSpendPeriod } from '../../../contracts/meta-connection';

export type MetaPeriodDraft = { from: string; to: string };

export const metaPeriodFields = (): FieldSpec<MetaPeriodDraft>[] => [
  { name: 'from', label: 'من تاريخ', id: 'meta-period-from', required: true, kind: 'date' },
  {
    name: 'to', label: 'إلى تاريخ', id: 'meta-period-to', required: true, kind: 'date',
    rule: (value, values) => {
      if (!value || !values.from) return null;
      // نهاية قبل البداية سببها غير «الفترة طويلة» — كل واحدة ليها رسالتها.
      if (value < values.from) return 'periodEndBeforeStart';
      return validMetaSpendPeriod(values.from, value) ? null : { key: 'periodTooLong', params: { max: META_SPEND_MAX_DAYS } };
    },
  },
];
