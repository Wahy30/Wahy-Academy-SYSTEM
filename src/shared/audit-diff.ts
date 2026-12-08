// محرك الفروق المشترك: بيحوّل قبل/بعد من سجل المراجعة لنفس شكل `meta` اللي الساتر بيرسمه.
// مفيش نص حر ومفيش نسخة تانية في أي شاشة — أي كيان بيكتب before/after بيظهر فرقه هنا تلقائيًا.
import { HIDDEN_BY_ENTITY, HIDDEN_FIELDS, fieldLabel, formatAuditValue } from './audit-fields';

export interface MetaField { field: string; label: string; from: string | null; to: string | null }

/** أقصى عدد فروق في السطر الواحد — الصف يفضل مقروء، والحدث نفسه بيقول الباقي. */
export const DIFF_LIMIT = 12;
/** صف الإنشاء بيعرض ملخص قصير بس (كل حقول الصف الجديد ضجيج). */
export const CREATE_DIFF_LIMIT = 6;

const asObject = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/**
 * الحقول اللي اتغيرت فعلًا بين `before` و`after`، بتسمية عربية وقيمة منسّقة.
 * - حقل متساوي في الاتنين = مش تغيير، مش بيتعرض.
 * - حقل جديد (مفيش قبل) بيتعرض بالقيمة بس، وحقل اتشال بيتعرض بشرطة فاضية (ممنوعة كقيمة في الشاشات).
 * - المفاتيح التقنية (`HIDDEN_FIELDS`) والقيم المخفية (`[REDACTED]`) مش بتتعرض خالص.
 */
export function diffMeta(entity: string, before: unknown, after: unknown, limit = DIFF_LIMIT): MetaField[] {
  const b = asObject(before), a = asObject(after);
  if (!a && !b) return [];
  const siblings = { ...(b ?? {}), ...(a ?? {}) };
  const keys = [...new Set([...(a ? Object.keys(a) : []), ...(b ? Object.keys(b) : [])])];
  const out: MetaField[] = [];
  const hidden = HIDDEN_BY_ENTITY[entity] ?? [];
  for (const field of keys) {
    if (HIDDEN_FIELDS.has(field) || hidden.includes(field)) continue;
    const hasAfter = a !== null && Object.prototype.hasOwnProperty.call(a, field);
    const hasBefore = b !== null && Object.prototype.hasOwnProperty.call(b, field);
    const to = hasAfter ? a![field] : undefined;
    const from = hasBefore ? b![field] : undefined;
    if (hasAfter && hasBefore && JSON.stringify(to) === JSON.stringify(from)) continue;
    // القيمة الجديدة مخفية في السجل — السطر مش هيقول حاجة، فبيتشال بدل ما يعرض «من X إلى مخفي»
    if (hasAfter && to === '[REDACTED]') continue;
    const toText = hasAfter ? formatAuditValue(entity, field, to, siblings) : null;
    const fromText = hasBefore ? formatAuditValue(entity, field, from, siblings) : null;
    if (toText === null && fromText === null) continue;
    out.push({ field, label: fieldLabel(field), from: fromText, to: toText });
    if (out.length >= limit) break;
  }
  return out;
}

/** سطر السبب لو الإجراء ليه سبب مقروء (عمود `audit_log.reason`). */
export function reasonMeta(reason: string | null | undefined): MetaField | null {
  const text = typeof reason === 'string' ? reason.trim() : '';
  if (!text || text === '[REDACTED]') return null;
  return { field: 'reason', label: 'السبب', from: null, to: text };
}
