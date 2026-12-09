// حقول تسجيل موافقة ولي الأمر — الوصف هنا، والشاشة بتربط بس (عقد الحقول الإجباري).
import type { FieldSpec } from '../../../web/form';

export type ConsentDraft = { scope: string; method: string; given: string; evidence: string; content: string };
export const EVIDENCE_MAX = 500, CONSENT_CONTENT_MAX = 2000;

export const consentFields = (scopes: readonly string[], methods: readonly string[]): FieldSpec<ConsentDraft>[] => [
  { name: 'scope', label: 'النطاق', id: 'consent-scope', required: true, kind: 'select', rule: (value) => scopes.includes(value) ? null : 'choiceSingle' },
  { name: 'method', label: 'طريقة الموافقة', id: 'consent-method', required: true, kind: 'select', rule: (value) => methods.includes(value) ? null : 'choiceSingle' },
  { name: 'given', label: 'تاريخ الموافقة', id: 'consent-given', required: true, kind: 'date' },
  { name: 'evidence', label: 'الدليل (رابط الرسالة أو ملاحظة)', id: 'consent-evidence', required: true, rule: (value) => value.trim().length > EVIDENCE_MAX ? { key: 'maxLength', params: { max: EVIDENCE_MAX } } : null },
  { name: 'content', label: 'الرأي نفسه (نص أو رابط)', id: 'consent-content', rule: (value) => value.trim().length > CONSENT_CONTENT_MAX ? { key: 'maxLength', params: { max: CONSENT_CONTENT_MAX } } : null },
];
