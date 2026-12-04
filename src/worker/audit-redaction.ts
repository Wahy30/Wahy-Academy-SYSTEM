// «إخفاء الهوية» على سجلات البنية التحتية (قرار المالك + ملاحظات تغطية مهمة ٣).
// - audit_log: الطريق الوحيد لتعديله. السطر بيفضل (مين، إمتى، إيه) — مفيش DELETE أبدًا.
//   تصريح في audit_redactions بيتفتح ويتقفل في نفس الـ db.batch()؛ الـ trigger (0003، تشديد 0004، ثم إعادة تعريف 0007) بيرفض أي UPDATE
//   مش «مسح قيم» لحقول التصريح — على أي مستوى (متداخل أو جوه مصفوفة).
// - events / jobs / tasks: redactRelated (تحت).
// دي دوال بنية تحتية من غير فحص صلاحية — الفحص على الـ route (families.anonymize = المالك والإدارة بس).
import type { ActorRef } from '../contracts/types';
import { ulid } from '../shared/ulid';
import { auditStatement } from './tx';
import { PERSONAL_FIELDS } from './personal-fields';
import { auditReason } from './audit-reason';

export { PERSONAL_FIELDS };
export const REDACTED = '[REDACTED]';
// تسمية الستر المعتمدة (Gemini 134): أي قيمة مخزنة «[REDACTED]» ممنوع تخرج خام من أي API — بتتعرض «مخفي بطلب صاحبه».
export const REDACTED_DISPLAY = 'مخفي بطلب صاحبه';
export const maskRedacted = (v: string | null | undefined): string | null => (v === REDACTED ? REDACTED_DISPLAY : v ?? null);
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

  // Use exact pairs for indexed reads; keep the existing permit format for the UPDATE trigger.
  const targetJson = JSON.stringify(targets), fieldJson = JSON.stringify(fields);
  const pairJson = JSON.stringify(r.targets.map(t => [t.entity,t.entityId]));
  type Cursor = { at: string; id: string };
  type Row = Cursor & { entity: string; action: string; before_json: string | null; after_json: string | null; redaction_id: string | null };
  const from = "FROM audit_log a INDEXED BY idx_audit_entity";
  const scope = "(a.entity,a.entity_id) IN (SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?1))";
  // A timestamp alone is not proof of requested-field coverage. Require the linked closed
  // permit and its helper receipt, with every requested field covered by the permit.
  // The receipt identity is indexed; no audit snapshot JSON is needed for this predicate.
  const covered = (param: string) => `(a.redacted_at IS NOT NULL AND EXISTS (
    SELECT 1 FROM audit_redactions p WHERE p.id=a.redaction_id AND p.status='closed' AND p.rows_redacted>0
      AND EXISTS (SELECT 1 FROM audit_log proof WHERE proof.entity='audit_log' AND proof.entity_id=p.id AND proof.action='redact')
      AND (p.fields_json=${param} OR NOT EXISTS (
        SELECT 1 FROM json_each(${param}) requested WHERE NOT EXISTS (
          SELECT 1 FROM json_each(CASE WHEN json_valid(p.fields_json) THEN
            CASE WHEN json_type(p.fields_json)='array' THEN p.fields_json ELSE '[]' END ELSE '[]' END) known
          WHERE known.type='text' AND known.value=requested.value)))))`;
  const saved = await db.prepare(
    `SELECT a.at,a.id ${from} WHERE ${scope} AND ${covered('?2')} ORDER BY a.at DESC,a.id DESC LIMIT 1`,
  ).bind(pairJson, fieldJson).first<Cursor>();
  const hasPending = async () => !!await db.prepare(
    `SELECT 1 ${from} WHERE ${scope} AND NOT ${covered('?2')} LIMIT 1`,
  ).bind(pairJson, fieldJson).first();
  let firstId = '', rows = 0;

  async function commitPage(chunk: Row[]) {
    const id = ulid();
    // Guard the observed redaction version in the same transaction. A concurrent redactor
    // changes redaction_id; do not overwrite its work or count a stale page as completed.
    const guard = chunk.length ? [db.prepare(
      `INSERT INTO tx_guards(ok) SELECT NULL WHERE EXISTS (
         SELECT 1 FROM json_each(?1) j LEFT JOIN audit_log a ON a.id=json_extract(j.value,'$[0]')
         WHERE a.id IS NULL OR a.redaction_id IS NOT json_extract(j.value,'$[1]'))`,
    ).bind(JSON.stringify(chunk.map(row => [row.id,row.redaction_id])))] : [];
    await db.batch([
      ...guard,
      db.prepare(
        `INSERT INTO audit_redactions (id, targets_json, fields_json, reason, requested_by, status, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, 'open', ?6, ?6)`,
      ).bind(id, targetJson, fieldJson, r.reason, r.actor, at),
      ...chunk.map(row => {
        const before = scrubJsonText(row.before_json, set), after = scrubJsonText(row.after_json, set);
        // فجوة الإخفاء (دوت على 0136): نسخة السبب في العمود بتتسحب من الـ JSON الممسوح — اللي اتخفى مش بيفضل له نسخة.
        let reason: string | null = null;
        try { reason = auditReason(row.entity, row.action, before === null ? null : JSON.parse(before), after === null ? null : JSON.parse(after)); } catch { reason = null; }
        return db.prepare(
          'UPDATE audit_log SET before_json = ?2, after_json = ?3, redaction_id = ?4, redacted_at = ?5, reason = ?6 WHERE id = ?1',
        ).bind(row.id, before, after, id, at, reason);
      }),
      db.prepare(
        `UPDATE audit_redactions SET status = 'closed', updated_at = ?2,
           rows_redacted = (SELECT COUNT(*) FROM audit_log WHERE redaction_id = ?1)
         WHERE id = ?1`,
      ).bind(id, at),
      auditStatement(db, {
        actor: r.actor, userId: r.userId, requestId: null, at, entity: 'audit_log', entityId: id, action: 'redact',
        // No snapshots or personal values in the receipt.
        after: { redactionId: id, targets, fields, reason: r.reason },
      }),
    ]);
    if (!firstId) firstId = id;
    rows += chunk.length;
  }

  async function scan(after: Cursor | null): Promise<void> {
    let cursor = after;
    for (;;) {
      const page: Row[] = (await db.prepare(
        `SELECT a.at,a.id,a.entity,a.action,a.before_json,a.after_json,a.redaction_id
         ${from} WHERE ${scope} AND (?2 IS NULL OR (a.at,a.id)>(?2,?3)) AND NOT ${covered('?4')}
         ORDER BY a.at,a.id LIMIT ${REDACTION_CHUNK}`,
      ).bind(pairJson, cursor?.at ?? null, cursor?.id ?? null, fieldJson).all<Row>()).results;
      if (!page.length) return;
      // Uncovered rows need a fresh field-specific receipt, even when a prior, different
      // permit already scrubbed some values. Never restore values or widen permitted fields.
      await commitPage(page);
      const last = page[page.length-1]!;
      cursor = { at:last.at,id:last.id };
      if (page.length < REDACTION_CHUNK) return;
    }
  }

  await scan(saved);
  // Late rows can sort behind the saved cursor. Only fetch snapshots if metadata says
  // unfinished work remains, then scan pending rows from the beginning, not all rows.
  if (await hasPending()) await scan(null);
  // Preserve the existing audit receipt for an empty/no-new-work request.
  if (!firstId) await commitPage([]);
  // A late insert or a different-field concurrent redaction may invalidate coverage.
  // Fail closed at the helper boundary; the owning module still needs its own commit fence.
  if (await hasPending()) throw new Error('audit redaction scope changed; retry');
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

  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Count before the batch: the tasks version trigger adds its own change to meta.changes.
  const taskRows = (await db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE family_id = ?1 AND title <> ?2').bind(r.familyId, REDACTED).first<{ n: number }>())?.n ?? 0;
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
  return { events: evs.results.length, jobs: jobs.results.length, tasks: taskRows };
}
