import { api, HttpError } from './api';
export type LabelCatalog = 'stages' | 'sources' | 'qualification_questions' | 'objections' | 'child_levels' | 'child_goals' | 'lost_reasons' | 'disqualify_reasons' | 'teacher_subjects' | 'teacher_languages' | 'teacher_genders' | 'teacher_suspend_reasons' | 'trial_statuses' | 'packages' | 'subscription_statuses' | 'lesson_statuses' | 'changed_by_parties' | 'stop_reasons';
export interface Label { key: string; label: string; default_label: string; customized: boolean }
const LABEL_TTL_MS = 60_000;
const labelCache = new Map<string, { at: number; p: Promise<Label[]> }>();
/** بعد تعديل تسمية (الإعدادات) أو تغيير المستخدم ← الكاش يتفضى. */
export function clearLabelCache() { labelCache.clear(); }
/** نفس الكتالوج في أكتر من شاشة/كارت بيتطلب مرة واحدة كل دقيقة (الرد مشترك والطلب نفسه مش بيتلغي بإلغاء حد منهم). */
export function loadLabels(catalog: LabelCatalog, signal?: AbortSignal): Promise<Label[]> {
  // الكاش في البناء الحقيقي بس؛ الاختبارات بتستخدم باكند وهمي مختلف لكل حالة.
  if (import.meta.env.MODE !== 'production') return fetchLabelsAbortable(catalog, signal);
  const hit = labelCache.get(catalog), now = Date.now();
  let entry = hit && now - hit.at < LABEL_TTL_MS ? hit : undefined;
  if (!entry) {
    const p = fetchLabels(catalog);
    entry = { at: now, p };
    labelCache.set(catalog, entry);
    p.catch(() => { if (labelCache.get(catalog) === entry) labelCache.delete(catalog); }); // الفشل مش بيتخزن
  }
  const shared = entry.p;
  if (!signal) return shared;
  if (signal.aborted) return Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
  return new Promise<Label[]>((res, rej) => {
    const onAbort = () => rej(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    shared.then(v => { signal.removeEventListener('abort', onAbort); res(v); }, e => { signal.removeEventListener('abort', onAbort); rej(e); });
  });
}
async function fetchLabelsAbortable(catalog: LabelCatalog, signal?: AbortSignal): Promise<Label[]> { return fetchLabels(catalog, signal); }
async function fetchLabels(catalog: LabelCatalog, signal?: AbortSignal): Promise<Label[]> {
  const result = await api<{ labels: unknown }>('GET', '/settings/labels/' + encodeURIComponent(catalog), undefined, signal);
  if (!Array.isArray(result.labels) || result.labels.some(l => !l || typeof l.key !== 'string' || typeof l.label !== 'string' || !l.label.trim() || typeof l.default_label !== 'string' || typeof l.customized !== 'boolean') || new Set(result.labels.map(l => l.key)).size !== result.labels.length) throw new HttpError(500, 'internal');
  return result.labels as Label[];
}
export function labelFor(labels: readonly Label[], key: string | null | undefined): string {
  return labels.find(l => l.key === key)?.label ?? 'غير محدد';
}

// م216: قيم آلية ومفاتيح خام ممنوع تظهر للمستخدم. المجموعة المعروفة بتتترجم، وأي قيمة تانية تظهر بس لو عربية فعلًا، غير كده عبارة عامة.
const AUTOMATION_STEPS: Record<string, string> = { welcome_message: 'رسالة ترحيب' };
const BLOCKED_STEP_KEYS = new Set(['constructor', 'prototype', '__proto__']);
export function nextStepLabel(v: string | null | undefined): string {
  if (!v) return '';
  if (Object.hasOwn(AUTOMATION_STEPS, v)) return AUTOMATION_STEPS[v];
  if (BLOCKED_STEP_KEYS.has(v)) return 'خطوة تلقائية';
  return /[_0-9]/.test(v) && /^[a-z][a-z0-9_]*$/.test(v) ? 'خطوة تلقائية' : v;
}
export function languageLabel(v: string | null | undefined): string {
  if (v === 'ar') return 'عربي';
  if (v === 'en') return 'إنجليزي';
  return 'لغة أخرى';
}
