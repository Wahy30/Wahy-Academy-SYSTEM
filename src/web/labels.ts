import { api, HttpError } from './api';
export type LabelCatalog = 'stages' | 'sources' | 'qualification_questions' | 'objections' | 'child_levels' | 'child_goals' | 'lost_reasons' | 'disqualify_reasons' | 'teacher_subjects' | 'teacher_languages' | 'teacher_genders' | 'teacher_suspend_reasons' | 'trial_statuses' | 'packages' | 'subscription_statuses' | 'lesson_statuses' | 'changed_by_parties' | 'stop_reasons';
export interface Label { key: string; label: string; default_label: string; customized: boolean }
export async function loadLabels(catalog: LabelCatalog, signal?: AbortSignal): Promise<Label[]> {
  const result = await api<{ labels: unknown }>('GET', '/settings/labels/' + encodeURIComponent(catalog), undefined, signal);
  if (!Array.isArray(result.labels) || result.labels.some(l => !l || typeof l.key !== 'string' || typeof l.label !== 'string' || !l.label.trim() || typeof l.default_label !== 'string' || typeof l.customized !== 'boolean') || new Set(result.labels.map(l => l.key)).size !== result.labels.length) throw new HttpError(500, 'internal');
  return result.labels as Label[];
}
export function labelFor(labels: readonly Label[], key: string | null | undefined): string {
  return labels.find(l => l.key === key)?.label ?? 'اسم غير متاح';
}
