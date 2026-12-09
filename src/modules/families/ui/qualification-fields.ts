// حقول التأهيل: إجابة كل سؤال ونموذج الاعتراض — الوصف هنا، والشاشة بتربط بس (عقد الحقول الإجباري).
import type { FieldSpec } from '../../../web/form';
import type { Label } from '../../../web/labels';

export type AnswerDraft = { answer: string };
export type ObjectionDraft = { objection: string; note: string };
export const ANSWER_MAX = 500, NOTE_MAX = 500;

/** الإجابة إجبارية وحدها الأقصى ٥٠٠ حرف — نفس شرط `answerChange`. */
export const answerFields = (label: string): FieldSpec<AnswerDraft>[] => [
  { name: 'answer', label, id: 'qualification-answer', required: true, rule: (value) => value.trim().length > ANSWER_MAX ? { key: 'maxLength', params: { max: ANSWER_MAX } } : null },
];

/** نوع الاعتراض إجباري من القايمة، والملاحظة اختيارية بحد ٥٠٠ حرف. */
export const objectionFields = (objections: readonly Label[]): FieldSpec<ObjectionDraft>[] => [
  { name: 'objection', label: 'نوع الاعتراض', id: 'objection-key', required: true, kind: 'select', rule: (value) => objections.some((o) => o.key === value) ? null : 'choiceSingle' },
  { name: 'note', label: 'ملاحظة', id: 'objection-note', rule: (value) => value.trim().length > NOTE_MAX ? { key: 'maxLength', params: { max: NOTE_MAX } } : null },
];
