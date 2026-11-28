// الأحداث اللي core بتسمعها. كل handler idempotent.
import type { EventHandler } from '../../contracts/module';
import { revokeAllSessions } from './auth';
import { redactAudit, type RedactionTarget } from '../../worker/audit-redaction';
import { FAMILY_AND_MERGED_SQL, isAnonymized } from '../families/queries';

/** M-06: تعليق طوارئ لملف مدرس ← كل جلسات حسابه المربوط بتتقفل (الوصول نفسه وقف فورًا من الطلب — TEACHER_IDS_OF_USER_SQL). */
export const onTeacherSuspended: EventHandler<'teacher.suspended'> = async (event, { tx, now }) => {
  if (event.payload.userId) revokeAllSessions(tx, event.payload.userId, now);
};

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// The move and this event are committed together by the dispatcher (contracts/module.ts:97-102).
// A failed move cannot dispatch redaction; a failed redaction remains retryable in the outbox.
export const onMergeAuditRedaction: EventHandler<'family.mergeAuditRedaction'> = async (event, { env, tx, now }) => {
  const { familyId, unit } = event.payload;
  if (!await isAnonymized(env.DB, familyId)) throw new Error('merge audit redaction requires an anonymized family');
  const tables = unit === 'subscriptions' ? ['subscriptions', 'lessons', 'lesson_conflicts'] : unit === 'pipeline' ? ['stage_history'] : unit === 'trials' ? ['trials'] : [];
  if (!tables.length) throw new Error('invalid merge audit redaction unit');
  const targets: RedactionTarget[] = [];
  for (const entity of tables) {
    const { results } = await env.DB.prepare(`SELECT id FROM ${entity} WHERE family_id IN ${FAMILY_AND_MERGED_SQL}`).bind(familyId).all<{id:string}>();
    targets.push(...results.map(r => ({ entity, entityId: r.id })));
  }
  if (targets.length) await redactAudit(env.DB, { targets, reason: 'erasure_request', actor: tx.actor, userId: null, now });
};
