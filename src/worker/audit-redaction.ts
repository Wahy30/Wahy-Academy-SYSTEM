// «إخفاء الهوية» على سجلات البنية التحتية (قرار المالك + ملاحظات تغطية مهمة ٣).
// - audit_log: الطريق الوحيد لتعديله. السطر بيفضل (مين، إمتى، إيه) — مفيش DELETE أبدًا.
//   تصريح في audit_redactions بيتفتح ويتقفل في نفس الـ db.batch()؛ الـ trigger (migration 0007) بيرفض أي UPDATE
//   مش «مسح قيم» لحقول التصريح — على أي مستوى (متداخل أو جوه مصفوفة).
// - events / jobs / tasks: redactRelated (تحت).
// دي دوال بنية تحتية من غير فحص صلاحية — الفحص على الـ route (families.anonymize = المالك والإدارة بس).
import type { ActorRef } from '../contracts/types';
import { ulid } from '../shared/ulid';
import { auditStatement } from './tx';
import { PERSONAL_FIELDS } from './personal-fields';

export { PERSONAL_FIELDS };
export const REDACTED = '[REDACTED]';
/** سطور audit في الـ batch الواحد (حد الـ CPU/الـ batch). أكتر من كده ← كذا تصريح ورا بعض. */
export const REDACTION_CHUNK = 100;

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

/**
 * بيمسح قيم الحقول الشخصية في أي مستوى. قيمة حقل شخصي لو object/array ← كل القيم جواها بتتمسح (الشكل بيفضل).
 * null بيفضل null. المفاتيح والشكل عمرهم ما بيتغيروا (الـ trigger بيتحقق من ده).
 */
export function scrubValue(v: unknown, fields: ReadonlySet<string>, inside = false): unknown {
  if (Array.isArray(v)) return v.map((x) => scrubValue(x, fields, inside));
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = scrubValue(x, fields, inside || fields.has(k));
    return out;
  }
  if (inside && v !== null && v !== undefined) return REDACTED;
  return v;
}

/** نص JSON ← نفس النص لو مفيش تغيير (أو مش JSON)، وإلا النسخة الممسوحة. */
export function scrubJsonText(text: string | null, fields: ReadonlySet<string>): string | null {
  if (text == null) return text;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return text;
  }
  if (!parsed || typeof parsed !== 'object') return text;
  const next = JSON.stringify(scrubValue(parsed, fields));
  return next === JSON.stringify(parsed) ? text : next;
}

function checkFields(fields: string[]) {
  if (!fields.length || !fields.every((f) => FIELD_RE.test(f))) throw new Error('invalid redaction fields');
}

export async function redactAudit(db: D1Database, r: RedactionRequest): Promise<{ redactionId: string; rows: number }> {
  const fields = [...(r.fields ?? PERSONAL_FIELDS)];
  if (!r.targets.length) throw new Error('redaction needs at least one target');
  if (!r.reason.trim()) throw new Error('redaction needs a reason');
  checkFields(fields);
  const set = new Set(fields);
  const targets = [...new Set(r.targets.map((t) => `${t.entity}:${t.entityId}`))];
  const at = (r.now ?? new Date()).toISOString();

  const { results } = await db
    .prepare(
      `SELECT id, before_json, after_json FROM audit_log
       WHERE (entity || ':' || entity_id) IN (SELECT value FROM json_each(?1)) ORDER BY at, id`,
    )
    .bind(JSON.stringify(targets))
    .all<{ id: string; before_json: string | null; after_json: string | null }>();

  let firstId = '';
  let rows = 0;
  // تصريح واحد على الأقل (حتى لو مفيش سطور) عشان العملية نفسها تتسجل.
  for (let i = 0; i === 0 || i < results.length; i += REDACTION_CHUNK) {
    const chunk = results.slice(i, i + REDACTION_CHUNK);
    const id = ulid();
    if (!firstId) firstId = id;
    const res = await db.batch([
      db
        .prepare(
          `INSERT INTO audit_redactions (id, targets_json, fields_json, reason, requested_by, status, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, ?5, 'open', ?6, ?6)`,
        )
        .bind(id, JSON.stringify(targets), JSON.stringify(fields), r.reason, r.actor, at),
      ...chunk.map((row) =>
        db
          .prepare('UPDATE audit_log SET before_json = ?2, after_json = ?3, redaction_id = ?4, redacted_at = ?5 WHERE id = ?1')
          .bind(row.id, scrubJsonText(row.before_json, set), scrubJsonText(row.after_json, set), id, at),
      ),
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
    for (let k = 1; k <= chunk.length; k++) rows += res[k]!.meta.changes ?? 0;
  }
  return { redactionId: firstId, rows };
}

export interface RelatedRedaction {
  familyId: string;
  /** أرقام الأسرة (E.164) قبل الإخفاء — عشان نلاقيها في jobs لو اتكتبت فيها. */
  phones: string[];
  actor: ActorRef;
  userId: string | null;
  now?: Date;
}

/**
 * قرار مهمة ٣ للأعمدة برّا audit_log:
 * - events.payload_json: الحمولة بالعقد معرفات بس (tx.emit بيرفض أي حقل شخصي)؛ للاحتياط بنمسح الحقول الشخصية
 *   في أي حدث بيشاور على الأسرة. events.last_error: رسالة الخطأ ممكن تحمل أي حاجة ← بتتمسح كلها.
 * - jobs.payload_json / jobs.error: نفس الكلام (tx.enqueueJob بيرفض الحقول الشخصية) — أي job فيه id الأسرة أو رقم من أرقامها.
 * - tasks.title: العنوان نص حر ← مهام الأسرة عنوانها بيتمسح.
 *   TODO(task 11): لما وحدة tasks تبقى صاحبة الجدول، الجزء ده يتنقل handler لـ family.anonymized عندها.
 * البحث بـ instr على events/jobs = full scan؛ مقبول لأن الإخفاء إجراء نادر بإيد الإدارة.
 */
export async function redactRelated(db: D1Database, r: RelatedRedaction): Promise<{ events: number; jobs: number; tasks: number }> {
  const set = new Set<string>(PERSONAL_FIELDS);
  const at = (r.now ?? new Date()).toISOString();
  const needles = [r.familyId, ...r.phones].filter((x) => x && x.length >= 8);

  const evs = await db
    .prepare(`SELECT id, payload_json, last_error FROM events WHERE instr(payload_json, ?1) > 0`)
    .bind(r.familyId)
    .all<{ id: string; payload_json: string; last_error: string | null }>();
  const jobs = await db
    .prepare(
      `SELECT id, payload_json, error FROM jobs
       WHERE EXISTS (SELECT 1 FROM json_each(?1) n WHERE instr(COALESCE(payload_json, ''), n.value) > 0 OR instr(COALESCE(error, ''), n.value) > 0)`,
    )
    .bind(JSON.stringify(needles))
    .all<{ id: string; payload_json: string | null; error: string | null }>();

  const stmts: D1PreparedStatement[] = [
    ...evs.results.map((e) =>
      db
        .prepare('UPDATE events SET payload_json = ?2, last_error = ?3, updated_at = ?4 WHERE id = ?1')
        .bind(e.id, scrubJsonText(e.payload_json, set), e.last_error == null ? null : REDACTED, at),
    ),
    ...jobs.results.map((j) => {
      // payload فيه رقم بنص صريح (مش تحت مفتاح شخصي) ← الحمولة كلها بتتمسح.
      let payload = scrubJsonText(j.payload_json, set);
      if (payload && r.phones.some((p) => payload!.includes(p))) payload = JSON.stringify(REDACTED);
      return db
        .prepare('UPDATE jobs SET payload_json = ?2, error = ?3, updated_at = ?4 WHERE id = ?1')
        .bind(j.id, payload, j.error == null ? null : REDACTED, at);
    }),
    db.prepare(`UPDATE tasks SET title = ?2, updated_at = ?3 WHERE family_id = ?1 AND title <> ?2`).bind(r.familyId, REDACTED, at),
  ];
  const res = await db.batch([
    ...stmts,
    auditStatement(db, {
      actor: r.actor,
      userId: r.userId,
      requestId: null,
      at,
      entity: 'families',
      entityId: r.familyId,
      action: 'redact_related',
      after: { events: evs.results.length, jobs: jobs.results.length },
    }),
  ]);
  return { events: evs.results.length, jobs: jobs.results.length, tasks: res[stmts.length - 1]!.meta.changes ?? 0 };
}
