// الطريق الوحيد لتعديل audit_log: مسح الحقول الشخصية جوه before_json/after_json (قرار المالك على «إخفاء الهوية»).
// - السطر نفسه بيفضل (مين، إمتى، إيه) — مفيش DELETE أبدًا.
// - تصريح في audit_redactions بيتفتح ويتقفل في نفس الـ db.batch()؛ الـ trigger بيرفض أي UPDATE من غيره.
// - العملية نفسها بتتسجل سطر audit جديد (entity=audit_log, action=redact).
// TODO(task 3): إجراء «إخفاء هوية» في families بيستخدمه بقائمة كيانات الأسرة (families, family_contacts, children, ...).
import type { ActorRef } from '../contracts/types';
import { ulid } from '../shared/ulid';
import { auditStatement } from './tx';

export const REDACTED = '[REDACTED]';

/** الحقول الشخصية الافتراضية (CLAUDE.md §١١: الاسم والأرقام والإيميل ونصوص الرسايل). top-level في الـ snapshot. */
export const PERSONAL_FIELDS = [
  'parent_name',
  'name',
  'email',
  'phone',
  'phone_e164',
  'notes',
  'note',
  'body',
  'raw_text',
  'teacher_notes',
] as const;

export interface RedactionTarget {
  entity: string;
  entityId: string;
}

export interface RedactionRequest {
  targets: RedactionTarget[];
  reason: string;
  actor: ActorRef;
  userId: string | null;
  fields?: readonly string[];
  now?: Date;
}

const FIELD_RE = /^[a-z_][a-z0-9_]*$/;

export async function redactAudit(db: D1Database, r: RedactionRequest): Promise<{ redactionId: string; rows: number }> {
  const fields = [...(r.fields ?? PERSONAL_FIELDS)];
  if (!r.targets.length) throw new Error('redaction needs at least one target');
  if (!r.reason.trim()) throw new Error('redaction needs a reason');
  if (!fields.length || !fields.every((f) => FIELD_RE.test(f))) throw new Error('invalid redaction fields');

  const id = ulid();
  const at = (r.now ?? new Date()).toISOString();
  const targets = [...new Set(r.targets.map((t) => `${t.entity}:${t.entityId}`))];

  // json_replace بيغير الحقل بس لو موجود — مبيضيفش مفاتيح.
  const paths = fields.map((f) => `'$.${f}', '${REDACTED}'`).join(', ');
  const scrub = (col: string) => `CASE WHEN json_valid(${col}) THEN json_replace(${col}, ${paths}) ELSE ${col} END`;

  const inTargets = `(entity || ':' || entity_id) IN (SELECT value FROM json_each(?2))`;
  const res = await db.batch([
    db
      .prepare(
        `INSERT INTO audit_redactions (id, targets_json, fields_json, reason, requested_by, status, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, 'open', ?6, ?6)`,
      )
      .bind(id, JSON.stringify(targets), JSON.stringify(fields), r.reason, r.actor, at),
    db
      .prepare(
        `UPDATE audit_log SET before_json = ${scrub('before_json')}, after_json = ${scrub('after_json')},
           redaction_id = ?1, redacted_at = ?3
         WHERE ${inTargets}`,
      )
      .bind(id, JSON.stringify(targets), at),
    db
      .prepare(
        `UPDATE audit_redactions SET status = 'closed', updated_at = ?2,
           rows_redacted = (SELECT COUNT(*) FROM audit_log WHERE redaction_id = ?1)
         WHERE id = ?1`,
      )
      .bind(id, at),
    auditStatement(db, {
      actor: r.actor,
      userId: r.userId,
      requestId: null,
      at,
      entity: 'audit_log',
      entityId: id,
      action: 'redact',
      // من غير قيم شخصية: الأهداف (معرفات) والحقول والسبب بس.
      after: { redactionId: id, targets, fields, reason: r.reason },
    }),
  ]);
  return { redactionId: id, rows: res[1]!.meta.changes ?? 0 };
}
