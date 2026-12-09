// الأسماء المعروضة (CLAUDE.md §٣ و§٧): المفتاح ثابت في الكود، والاسم المعروض من settings.
// ممنوع أي منطق يعتمد على الاسم — الاسم للعرض بس. تغييره مبيلمسش المفتاح.
import { ApiError } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import type { Tx } from '../../contracts/module';
import { STAGE_KEYS, TASK_TYPE_KEYS, type StageKey } from '../../contracts/types';
import { ulid } from '../../shared/ulid';
import * as F from '../families/keys';
import * as P from '../pipeline/keys';
import * as T from '../teachers/keys';
import * as TR from '../trials/keys';
import { TASK_TYPE_LABELS } from '../tasks/keys';
import * as S from '../subscriptions/keys';

/** الأسماء الافتراضية من CLAUDE.md §٧ — بتتعرض لحد ما الإدارة تغيرها. */
export const STAGE_DEFAULT_LABELS: Record<StageKey, string> = {
  new_conversation: 'محادثة جديدة',
  qualified: 'أسرة مؤهلة',
  trial_booked: 'تجربة محجوزة',
  trial_attended: 'تجربة حضرت',
  offer_sent: 'عرض اتقدم',
  subscribed_unpaid: 'مشترك (مستني الدفع)',
  paid: 'مدفوع',
  active: 'مستمر',
  lost: 'خسارة',
  disqualified: 'غير مؤهل',
};

/**
 * كتالوجات الأسماء. قائمة جديدة (أسباب الخسارة، الاعتراضات، المصادر…) = سطر هنا بمفاتيحها الثابتة
 * — بتتضاف مع الوحدة صاحبتها (مهمة ٣ و٤) عشان المفاتيح تتحدد هناك.
 */
export const LABEL_CATALOGS = {
  stages: { keys: STAGE_KEYS as readonly string[], defaults: STAGE_DEFAULT_LABELS as Record<string, string> },
  // مهمة ٣ (families)
  sources: { keys: F.SOURCE_KEYS as readonly string[], defaults: F.SOURCE_LABELS as Record<string, string> },
  qualification_questions: { keys: F.QUALIFICATION_QUESTION_KEYS as readonly string[], defaults: F.QUALIFICATION_QUESTION_LABELS as Record<string, string> },
  objections: { keys: F.OBJECTION_KEYS as readonly string[], defaults: F.OBJECTION_LABELS as Record<string, string> },
  child_levels: { keys: F.CHILD_LEVEL_KEYS as readonly string[], defaults: F.CHILD_LEVEL_LABELS as Record<string, string> },
  child_goals: { keys: F.CHILD_GOAL_KEYS as readonly string[], defaults: F.CHILD_GOAL_LABELS as Record<string, string> },
  // مهمة ٤ (pipeline)
  lost_reasons: { keys: P.LOST_REASON_KEYS as readonly string[], defaults: P.LOST_REASON_LABELS as Record<string, string> },
  disqualify_reasons: { keys: P.DISQUALIFY_REASON_KEYS as readonly string[], defaults: P.DISQUALIFY_REASON_LABELS as Record<string, string> },
  // مهمة ٥ (teachers)
  teacher_subjects: { keys: T.SUBJECT_KEYS as readonly string[], defaults: T.SUBJECT_LABELS as Record<string, string> },
  teacher_languages: { keys: T.LANGUAGE_KEYS as readonly string[], defaults: T.LANGUAGE_LABELS as Record<string, string> },
  teacher_genders: { keys: T.GENDER_KEYS as readonly string[], defaults: T.GENDER_LABELS as Record<string, string> },
  // مهمة ٦ (trials + نواة tasks)
  trial_statuses: { keys: TR.TRIAL_STATUS_KEYS as readonly string[], defaults: TR.TRIAL_STATUS_LABELS as Record<string, string> },
  task_types: { keys: TASK_TYPE_KEYS as readonly string[], defaults: TASK_TYPE_LABELS as Record<string, string> },
  // مهمة ٧ (subscriptions)
  packages: { keys: S.PACKAGE_KEYS as readonly string[], defaults: S.PACKAGE_LABELS },
  subscription_statuses: { keys: S.SUBSCRIPTION_STATUS_KEYS as readonly string[], defaults: S.SUBSCRIPTION_STATUS_LABELS as Record<string, string> },
  lesson_statuses: { keys: S.LESSON_STATUS_KEYS as readonly string[], defaults: S.LESSON_STATUS_LABELS as Record<string, string> },
  changed_by_parties: { keys: S.CHANGED_BY_PARTY_KEYS as readonly string[], defaults: S.CHANGED_BY_PARTY_LABELS as Record<string, string> },
  stop_reasons: { keys: S.STOP_REASON_KEYS as readonly string[], defaults: S.STOP_REASON_LABELS as Record<string, string> },
  capacity_override_reasons: { keys: S.CAPACITY_OVERRIDE_KEYS as readonly string[], defaults: S.CAPACITY_OVERRIDE_LABELS as Record<string, string> },
  teacher_suspend_reasons: { keys: T.SUSPEND_REASON_KEYS as readonly string[], defaults: T.SUSPEND_REASON_LABELS as Record<string, string> },
} as const;
export type LabelCatalog = keyof typeof LABEL_CATALOGS;

export const labelSettingKey = (catalog: LabelCatalog, key: string) => `labels.${catalog}.${key}`;
export const LABEL_MAX = 60;

export interface LabelView {
  key: string;
  label: string;
  default_label: string;
  customized: boolean;
}

function catalogOf(name: string): (typeof LABEL_CATALOGS)[LabelCatalog] {
  const c = (LABEL_CATALOGS as Record<string, (typeof LABEL_CATALOGS)[LabelCatalog]>)[name];
  if (!c) throw new ApiError('not_found', REASON_TEXT.field_unknown, 'field_unknown', 'catalog');
  return c;
}

/** بيرجع القائمة بترتيب المفاتيح في الكود (مش بالاسم). */
export async function getLabels(db: D1Database, catalog: string): Promise<LabelView[]> {
  const c = catalogOf(catalog);
  const { results } = await db
    .prepare(`SELECT key, value_json FROM settings WHERE key LIKE ?1 AND deleted_at IS NULL`)
    .bind(`labels.${catalog}.%`)
    .all<{ key: string; value_json: string }>();
  const saved = new Map(results.map((r) => [r.key, JSON.parse(r.value_json) as unknown]));
  return c.keys.map((key) => {
    const v = saved.get(labelSettingKey(catalog as LabelCatalog, key));
    const custom = typeof v === 'string' && v.trim() !== '';
    return { key, label: custom ? (v as string) : c.defaults[key]!, default_label: c.defaults[key]!, customized: custom };
  });
}

/** تغيير الاسم المعروض لمفتاح موجود. المفتاح لازم يكون من الكود — الاسم مبيتقبلش كمفتاح. */
export async function setLabel(db: D1Database, tx: Tx, catalog: string, key: string, input: Record<string, unknown>, now: Date): Promise<LabelView> {
  const c = catalogOf(catalog);
  if (!c.keys.includes(key)) throw new ApiError('not_found', REASON_TEXT.field_unknown, 'field_unknown', 'key');
  const label = typeof input.label === 'string' ? input.label.trim() : '';
  if (!label) throw new ApiError('validation', REASON_TEXT.field_required, 'field_required', 'label');
  if (label.length > LABEL_MAX) throw new ApiError('validation', REASON_TEXT.field_too_long, 'field_too_long', 'label');
  const sk = labelSettingKey(catalog as LabelCatalog, key);
  const before = (await getLabels(db, catalog)).find((l) => l.key === key)!;
  const at = now.toISOString();
  tx.run(
    `INSERT INTO settings (id, key, value_json, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?4)
     ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at, deleted_at = NULL`,
    [ulid(), sk, JSON.stringify(label), at, tx.actor],
    { entity: 'settings', entityId: sk, action: 'update', before: { label: before.label }, after: { label } },
  );
  await tx.commit();
  return (await getLabels(db, catalog)).find((l) => l.key === key)!;
}
