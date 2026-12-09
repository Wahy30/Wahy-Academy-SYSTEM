// حقول تقرير التجربة — الوصف هنا، والشاشة بتربط بس (عقد الحقول الإجبارية).
import type { FieldSpec } from '../../../web/form';
import type { Label } from '../../../web/labels';

export type TrialReportDraft = { level: string; plan: string; lessons: string };
export const PLAN_MAX = 2000, LESSONS_MIN = 1, LESSONS_MAX = 7;

export const trialReportFields = (labels: readonly Label[]): FieldSpec<TrialReportDraft>[] => [
  { name: 'level', label: 'المستوى', id: 'trial-report-level', required: true, kind: 'select', rule: (value) => labels.some((l) => l.key === value) ? null : 'choiceSingle' },
  // نفس حدود `reportBody`: الخطة مش فاضية، مش أطول من ٢٠٠٠ حرف، والحصص رقم صحيح من ١ لـ٧.
  { name: 'plan', label: 'الخطة التعليمية', id: 'trial-report-plan', required: true, rule: (value) => value.trim().length > PLAN_MAX ? { key: 'maxLength', params: { max: PLAN_MAX } } : null },
  {
    name: 'lessons', label: 'الحصص الأسبوعية', id: 'trial-report-lessons', required: true,
    rule: (value) => {
      const text = value.trim();
      if (!/^[0-9]+$/.test(text)) return 'wholeNumber';
      const n = Number(text);
      return n >= LESSONS_MIN && n <= LESSONS_MAX ? null : { key: 'numberRange', params: { min: LESSONS_MIN, max: LESSONS_MAX } };
    },
  },
];
