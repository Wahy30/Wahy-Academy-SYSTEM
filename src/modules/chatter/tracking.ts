// تتبع الحقول في الشاتر (طلب أحمد 7 ديسمبر 2026، زي tracking=True في أودو).
// المصدر: audit_log نفسه — كل كتابة بيزنس بتعدي على tx.run وعليها before/after إجباري، فالتتبع بيتحسب وقت القراءة:
// - مفيش migration ولا جدول جديد ولا نسخة تانية من البيانات (audit_log هو السجل الوحيد لـ«مين عدّل إيه»).
// - إخفاء الهوية بيمسح قيم audit_log أصلًا (redactAudit)، فالشاتر بيورث المسح من غير شغل زيادة.
// - التاريخ القديم بيظهر فورًا، مش بس التغييرات اللي بعد النشر.
// اختيار الحقول (السبب جنب كل كيان): الحقول اللي بتغيّر قرار أو فلوس أو مسؤولية أو موعد. المستبعد: كاش وحقول تقنية
// (stage_key/stage_cached_at/updated_at/portal_auth_version/lessons_generated_until) واقتراحات الـ AI (الموظف بيأكدها فتظهر في priority).
import type { EntityType } from '../../contracts/chatter-access';
import { getLabels } from '../core/labels';
import { maskRedacted, REDACTED } from '../../worker/audit-redaction';

/** شكل العرض: label = اسم من كتالوج الإعدادات · secret = «اتغيّر» من غير القيمة (تليفون/إيميل/نص حر طويل). */
export type Fmt = 'text' | 'bool' | 'date' | 'datetime' | 'money' | 'number' | 'user' | 'teacher' | 'secret' | { catalog: string } | { map: Record<string, string> };
/** money = بيظهر بس لمين عنده billing.read كامل (نفس قاعدة الـ API: الحقول المالية بتتشال من الرد). */
export interface FieldSpec { label: string; fmt?: Fmt; money?: boolean }
type Fields = Record<string, FieldSpec>;

const L = (catalog: string) => ({ catalog });
const PRIORITY = { map: { hot: 'ساخن', warm: 'متوسط', cold: 'بارد' } };
const RELATION = { map: { father: 'الأب', mother: 'الأم', guardian: 'ولي أمر', other: 'آخر' } };
const WEEKDAY = { map: { 0: 'الأحد', 1: 'الاتنين', 2: 'التلات', 3: 'الأربع', 4: 'الخميس', 5: 'الجمعة', 6: 'السبت' } as Record<string, string> };

/** الأسرة: المسؤول والخطوة الجاية والمصدر وأسباب القفل ومنع التواصل — دي اللي بتحرك الفانل والمتابعة والتقارير. */
const FAMILY: Fields = {
  parent_name: { label: 'اسم ولي الأمر' }, email: { label: 'الإيميل', fmt: 'secret' },
  country: { label: 'الدولة' }, state_city: { label: 'الولاية/المدينة' },
  timezone: { label: 'المنطقة الزمنية' }, timezone_source: { label: 'مصدر المنطقة الزمنية', fmt: { map: { auto: 'تلقائي', manual: 'يدوي' } } },
  language: { label: 'اللغة' }, source_key: { label: 'المصدر', fmt: L('sources') },
  priority: { label: 'الأولوية', fmt: PRIORITY }, assignee_id: { label: 'المسؤول', fmt: 'user' },
  next_step: { label: 'الخطوة الجاية' }, next_step_at: { label: 'ميعاد الخطوة الجاية', fmt: 'datetime' },
  lost_reason_key: { label: 'سبب الخسارة', fmt: L('lost_reasons') }, disqualify_reason_key: { label: 'سبب عدم التأهيل', fmt: L('disqualify_reasons') },
  out_of_market: { label: 'خارج السوق', fmt: 'bool' }, contact_opt_out: { label: 'ماتتواصلوش معايا', fmt: 'bool' },
  ads_opt_out: { label: 'استبعاد من الإعلانات', fmt: 'bool' }, notes: { label: 'الملاحظات', fmt: 'secret' },
};
/** الطفل: المستوى والهدف وتفضيل المدرس بيحددوا الترشيح والتجربة. */
const CHILD: Fields = {
  name: { label: 'اسم الطفل' }, birth_year: { label: 'سنة الميلاد', fmt: 'number' },
  level_key: { label: 'المستوى', fmt: L('child_levels') }, goal_key: { label: 'الهدف', fmt: L('child_goals') },
  teacher_gender_pref: { label: 'تفضيل نوع المدرس', fmt: { map: { male: 'راجل', female: 'ست', any: 'أي حد' } } },
  notes: { label: 'الملاحظات', fmt: 'secret' },
};
/** الاشتراك: الحالة والمدرس والمبلغ المتفق عليه والتواريخ وأسباب الإيقاف — أساس الساعات المضافة/الواقفة والإيراد. */
const SUBSCRIPTION: Fields = {
  status: { label: 'الحالة', fmt: L('subscription_statuses') }, teacher_id: { label: 'المدرس', fmt: 'teacher' },
  agreed_amount: { label: 'المبلغ المتفق عليه', fmt: 'money', money: true }, currency: { label: 'العملة', money: true },
  start_date: { label: 'تاريخ البداية', fmt: 'date' }, end_date: { label: 'تاريخ النهاية', fmt: 'date' },
  pause_return_date: { label: 'تاريخ الرجوع من الإيقاف', fmt: 'date' }, stop_reason_key: { label: 'سبب الإيقاف', fmt: L('stop_reasons') },
  pause_note: { label: 'ملاحظة الإيقاف المؤقت', fmt: 'secret' }, stop_note: { label: 'ملاحظة الإيقاف', fmt: 'secret' },
  schedule_tz: { label: 'منطقة الجدول' },
};
/** الحصة (بتظهر في شاتر الاشتراك): الحضور والمدرس الفعلي والموعد ومين غيّره — أساس الأجور و«غيّر مواعيده كتير». */
const LESSON: Fields = {
  status: { label: 'حالة الحصة', fmt: L('lesson_statuses') }, teacher_id: { label: 'المدرس الفعلي', fmt: 'teacher' },
  starts_at: { label: 'الموعد', fmt: 'datetime' }, changed_by_party: { label: 'اللي غيّر', fmt: L('changed_by_parties') },
  join_url: { label: 'رابط الحصة' }, note: { label: 'ملاحظة', fmt: 'secret' },
};
/** التجربة: الحالة والموعد والمدرس والجروب والتقرير والعرض — كل خطوة فيهم مرحلة في الفانل. */
const TRIAL: Fields = {
  status: { label: 'الحالة', fmt: L('trial_statuses') }, starts_at: { label: 'الموعد', fmt: 'datetime' },
  teacher_id: { label: 'المدرس', fmt: 'teacher' }, duration_min: { label: 'المدة بالدقايق', fmt: 'number' },
  group_link_sent_at: { label: 'إرسال لينك الجروب', fmt: 'datetime' }, group_joined_at: { label: 'دخول الجروب', fmt: 'datetime' },
  report_level: { label: 'مستوى التقرير', fmt: L('child_levels') }, report_lessons_per_week: { label: 'حصص مقترحة في الأسبوع', fmt: 'number' },
  report_plan: { label: 'خطة التقرير', fmt: 'secret' }, offer_sent_at: { label: 'إرسال العرض', fmt: 'datetime' },
};
/** المدرس: البيانات والحساب المربوط والتفعيل والحد الأسبوعي — بتأثر على الحجز والدخول والأجور. */
const TEACHER: Fields = {
  name: { label: 'الاسم' }, gender: { label: 'النوع', fmt: L('teacher_genders') },
  subjects: { label: 'المواد' }, languages: { label: 'اللغات' },
  max_weekly_minutes: { label: 'الحد الأسبوعي بالدقايق', fmt: 'number' }, active: { label: 'نشط', fmt: 'bool' },
  user_id: { label: 'الحساب المربوط', fmt: 'user' }, default_join_url: { label: 'رابط الحصص الافتراضي' },
  reason_key: { label: 'سبب التعليق', fmt: L('teacher_suspend_reasons') },
};
const AVAILABILITY: Fields = { weekday: { label: 'اليوم', fmt: WEEKDAY }, start_local: { label: 'من' }, end_local: { label: 'لحد' }, tz: { label: 'المنطقة' } };
const CONTACT: Fields = { phone_e164: { label: 'رقم التليفون', fmt: 'secret' }, relation: { label: 'صلة القرابة', fmt: RELATION }, is_primary: { label: 'الرقم الأساسي', fmt: 'bool' }, has_whatsapp: { label: 'عليه واتساب', fmt: 'bool' } };
const STAGE: Fields = { to_stage_key: { label: 'المرحلة', fmt: L('stages') }, reason_key: { label: 'السبب' } };

/**
 * مصادر التتبع لكل كيان في الشاتر. `parent` = جدول الأب بعمود الربط (صفوف الأبناء بتظهر في شاتر الأب).
 * الفواتير والمدفوعات مش هنا: صفحة الفاتورة عندها سجل نشاط من audit_log أصلًا (chatterOf في billing).
 */
interface Source { entity: string; fields: Fields; prefix?: string; parent?: { table: string; column: string }; skip?: readonly string[] }
export const TRACKED: Partial<Record<EntityType, Source[]>> = {
  family: [
    { entity: 'families', fields: FAMILY, skip: ['stage_cache', 'priority_suggested', 'merge_children', 'merge_contacts'] },
    { entity: 'stage_history', fields: STAGE, parent: { table: 'stage_history', column: 'family_id' }, skip: ['merge', 'anonymize'] },
    { entity: 'family_contacts', fields: CONTACT, prefix: 'رقم', parent: { table: 'family_contacts', column: 'family_id' }, skip: ['anonymize', 'unset_primary'] },
    { entity: 'children', fields: CHILD, prefix: 'طفل', parent: { table: 'children', column: 'family_id' }, skip: ['anonymize'] },
  ],
  child: [{ entity: 'children', fields: CHILD, skip: ['anonymize'] }],
  subscription: [
    { entity: 'subscriptions', fields: SUBSCRIPTION, skip: ['generate_lessons', 'pause_warning', 'pause_policy_initialize', 'merge', 'anonymize'] },
    { entity: 'lessons', fields: LESSON, prefix: 'حصة', parent: { table: 'lessons', column: 'subscription_id' }, skip: ['generate', 'create', 'merge', 'anonymize', 'drop_future'] },
  ],
  trial: [{ entity: 'trials', fields: TRIAL, skip: ['merge', 'anonymize'] }],
  teacher: [
    { entity: 'teachers', fields: TEACHER },
    { entity: 'teacher_availability', fields: AVAILABILITY, prefix: 'الإتاحة', parent: { table: 'teacher_availability', column: 'teacher_id' } },
  ],
};

export interface AuditRow { id: string; entity: string; entity_id: string; action: string; before_json: string | null; after_json: string | null; actor: string; at: string; author_name: string | null }
export interface TrackedField { field: string; label: string; from: string | null; to: string | null }

/** SQL واحد (UNION ALL) لكل مصادر الكيان، بنفس ترتيب الشاتر ونفس الـ cursor. القيم كلها parameters. */
export function trackedSql(entityType: EntityType, entityId: string, cursor: [string, string] | null, take: number): { sql: string; params: unknown[] } | null {
  const sources = TRACKED[entityType];
  if (!sources?.length) return null;
  const parts: string[] = [], params: unknown[] = [];
  for (const s of sources) {
    // اسم الجدول والعمود من السجل الثابت فوق، مش من المستخدم.
    const target = s.parent ? `a.entity_id IN (SELECT id FROM ${s.parent.table} WHERE ${s.parent.column} = ?)` : 'a.entity_id = ?';
    const skip = s.skip?.length ? ` AND a.action NOT IN (${s.skip.map(() => '?').join(',')})` : '';
    parts.push(`SELECT a.id,a.entity,a.entity_id,a.action,a.before_json,a.after_json,a.actor,a.at FROM audit_log a WHERE a.entity = ? AND ${target}${skip}${cursor ? ' AND (a.at, a.id) < (?, ?)' : ''}`);
    params.push(s.entity, entityId, ...(s.skip ?? []), ...(cursor ?? []));
  }
  return {
    sql: `SELECT t.*, CASE WHEN t.actor GLOB 'user:*' THEN (SELECT u.name FROM users u WHERE u.id = substr(t.actor,6)) END AS author_name
            FROM (${parts.join(' UNION ALL ')}) t ORDER BY t.at DESC, t.id DESC LIMIT ?`,
    params: [...params, take],
  };
}

const parse = (j: string | null): Record<string, unknown> | null => {
  if (!j) return null;
  try { const v = JSON.parse(j) as unknown; return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null; } catch { return null; }
};
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** الفرق في الحقول المتتبعة بس — قيم خام لسه (التنسيق بعدين في دفعة واحدة). */
export function diffTracked(entityType: EntityType, row: AuditRow): { source: Source; changes: { field: string; spec: FieldSpec; from: unknown; to: unknown }[] } | null {
  const source = TRACKED[entityType]?.find(s => s.entity === row.entity);
  if (!source) return null;
  const before = parse(row.before_json), after = parse(row.after_json);
  const changes: { field: string; spec: FieldSpec; from: unknown; to: unknown }[] = [];
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  for (const k of keys) {
    const spec = source.fields[k];
    if (!spec) continue;
    const from = row.action === 'create' ? undefined : before?.[k], to = row.action === 'delete' ? undefined : after?.[k];
    if (row.action !== 'create' && row.action !== 'delete' && after && !(k in after)) continue; // before بس من غير after = مش تغيير في الحقل ده
    if (same(from, to)) continue;
    changes.push({ field: k, spec, from, to });
  }
  // stage_history: «من» بتيجي من from_stage_key.
  if (row.entity === 'stage_history' && after) {
    const c = changes.find(x => x.field === 'to_stage_key');
    if (c) c.from = after.from_stage_key;
  }
  return { source, changes };
}

const ACTION_TEXT: Record<string, string> = {
  create: 'تم الإنشاء', delete: 'تم الحذف', restore: 'تم الاسترجاع', update: 'تعديل', cancel: 'إلغاء', reschedule: 'تغيير الموعد',
  attendance: 'تسجيل الحضور', substitute: 'مدرس بديل', pause: 'إيقاف مؤقت', resume: 'رجوع من الإيقاف', stop: 'إيقاف', change_close: 'تغيير الباقة أو المدرس',
  report: 'تقرير التجربة', offer: 'إرسال العرض', group: 'جروب التجربة', emergency_suspend: 'تعليق طوارئ', lift: 'رفع التعليق',
  opt_out: 'منع التواصل', opt_in: 'رجوع التواصل', ads_opt_out: 'استبعاد من الإعلانات', ads_opt_in: 'رجوع للإعلانات',
  priority_accept: 'تأكيد الأولوية المقترحة', merge: 'دمج كارت', merged_into: 'اتدمج في كارت تاني', anonymize: 'إخفاء الهوية', anonymize_again: 'إخفاء الهوية',
};
export const actionText = (row: AuditRow, prefix?: string) => (prefix ? prefix + ': ' : '') + (row.entity === 'stage_history' ? 'تغيير المرحلة' : ACTION_TEXT[row.action] ?? 'تعديل');

/** بيحوّل القيم الخام لنص معروض: أسماء الكتالوجات والمستخدمين والمدرسين بتتقري مرة واحدة للصفحة كلها. */
export async function formatter(db: D1Database, raws: { spec: FieldSpec; from: unknown; to: unknown }[]): Promise<(spec: FieldSpec, v: unknown) => string | null> {
  const catalogs = new Set<string>(), users = new Set<string>(), teachers = new Set<string>();
  for (const r of raws) for (const v of [r.from, r.to]) {
    if (typeof v !== 'string' || !v || v === REDACTED) continue;
    const f = r.spec.fmt;
    if (f && typeof f === 'object' && 'catalog' in f) catalogs.add(f.catalog);
    else if (f === 'user') users.add(v);
    else if (f === 'teacher') teachers.add(v);
  }
  const labels = new Map<string, Map<string, string>>();
  await Promise.all([...catalogs].map(async c => { try { labels.set(c, new Map((await getLabels(db, c)).map(l => [l.key, l.label]))); } catch { /* كتالوج مش معروف ← المفتاح زي ما هو */ } }));
  const names = new Map<string, string>();
  const load = async (table: 'users' | 'teachers', ids: Set<string>) => {
    if (!ids.size) return;
    const list = [...ids].slice(0, 90);
    const { results } = await db.prepare(`SELECT id, name FROM ${table} WHERE id IN (${list.map(() => '?').join(',')})`).bind(...list).all<{ id: string; name: string }>();
    for (const r of results) names.set(table + ':' + r.id, r.name);
  };
  await Promise.all([load('users', users), load('teachers', teachers)]);
  return (spec, v) => {
    if (v === undefined || v === null || v === '') return null;
    if (v === REDACTED) return maskRedacted(REDACTED);
    const f = spec.fmt ?? 'text';
    if (f === 'secret') return 'اتغيّر';
    if (f === 'bool') return v === true || v === 1 || v === '1' ? 'أيوه' : 'لأ';
    if (f === 'money') return typeof v === 'number' ? (v / 100).toFixed(2) : String(v);
    if (f === 'user' || f === 'teacher') return names.get((f === 'user' ? 'users:' : 'teachers:') + String(v)) ?? 'مش معروف';
    if (typeof f === 'object' && 'catalog' in f) return labels.get(f.catalog)?.get(String(v)) ?? String(v);
    if (typeof f === 'object' && 'map' in f) return f.map[String(v)] ?? String(v);
    if (f === 'datetime' && typeof v === 'string' && Number.isFinite(Date.parse(v))) return new Date(v).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' }) + ' (القاهرة)';
    if (Array.isArray(v)) return v.join('، ');
    const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
    return s.length > 120 ? s.slice(0, 117) + '…' : s;
  };
}
