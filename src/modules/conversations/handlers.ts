// الأحداث اللي وحدة conversations بتسمعها. كل handler idempotent (event_handlers_done + الأثر نفسه ميتكررش).
import type { EventHandler, HandlerCtx, JobBatchResult, JobRecord } from '../../contracts/module';
import { CANONICAL_FAMILY_SQL, FAMILY_AND_MERGED_SQL, familySendContact, isAnonymized, mergePath } from '../families/queries';
import { getLabels } from '../core/labels';
import { progressReportMessage } from '../subscriptions/queries';
import { RespondioError } from '../../integrations/respondio';
import { readStored, storedClient } from './connection';
import { getMessage } from './queries';
import { queueSystemMessage, refreshWindow } from './service';
import { LIFECYCLE_JOB } from './keys';

const REDACTED = '[REDACTED]';

/** families ربطت رسالة برقم جديد بكارت ← كل رسايل الرقم ده اللي لسه من غير كارت بتتربط، والشباك بيتحسب. */
export const onFamilyResolved: EventHandler<'whatsapp.familyResolved'> = async (event, { env, tx, now }) => {
  const m = await getMessage(env.DB, event.payload.messageId);
  if (!m?.phone_e164) return;
  const path = await mergePath(env.DB, event.payload.familyId);
  const fam = path[path.length - 1]!;
  if (await isAnonymized(env.DB, fam)) return;
  const pending = await env.DB.prepare('SELECT COUNT(*) AS n FROM message_log WHERE phone_e164 = ?1 AND family_id IS NULL').bind(m.phone_e164).first<{ n: number }>();
  if (!pending?.n) return;
  tx.assert(CANONICAL_FAMILY_SQL + ' AND anonymized_at IS NULL', [fam]);
  tx.run('UPDATE message_log SET family_id = ?2, updated_at = ?3 WHERE phone_e164 = ?1 AND family_id IS NULL', [m.phone_e164, fam, now.toISOString()],
    { entity: 'message_log', entityId: m.id, action: 'link_family', after: { family_id: fam, rows: pending.n } });
  refreshWindow(tx, fam, now);
};

/** دمج كارتين: رسايل source بتتنقل للكارت النهائي، والشباك بيتحسب تاني. لو النهائي متخفي النصوص بتتمسح وهي بتتنقل. */
export const onFamilyMerged: EventHandler<'family.merged'> = async (event, { env, tx, now }) => {
  const S = event.payload.sourceFamilyId;
  const n = await env.DB.prepare('SELECT (SELECT COUNT(*) FROM message_log WHERE family_id = ?1) + (SELECT COUNT(*) FROM whatsapp_windows WHERE family_id = ?1) AS n').bind(S).first<{ n: number }>();
  if (!n?.n) return;
  const path = await mergePath(env.DB, S);
  const final = path[path.length - 1]!;
  if (final === S) return;
  const anonymized = await isAnonymized(env.DB, final);
  tx.assert(CANONICAL_FAMILY_SQL + (anonymized ? ' AND anonymized_at IS NOT NULL' : ' AND anonymized_at IS NULL'), [final]);
  const at = now.toISOString();
  tx.run(
    `UPDATE message_log SET family_id = ?2, updated_at = ?3,
       body = CASE WHEN ?4 = 1 AND body IS NOT NULL THEN '${REDACTED}' ELSE body END,
       phone_e164 = CASE WHEN ?4 = 1 THEN NULL ELSE phone_e164 END, contact_name = CASE WHEN ?4 = 1 THEN NULL ELSE contact_name END,
       ctwa_clid = CASE WHEN ?4 = 1 THEN NULL ELSE ctwa_clid END
     WHERE family_id = ?1`,
    [S, final, at, anonymized ? 1 : 0], { entity: 'message_log', entityId: final, action: 'merge', after: { source_family_id: S, cleared: anonymized } });
  tx.run('DELETE FROM whatsapp_windows WHERE family_id = ?1', [S], { entity: 'whatsapp_windows', entityId: S, action: 'merge_drop', before: { family_id: S }, after: null });
  if (!anonymized) refreshWindow(tx, final, now);
};

/** إخفاء الهوية: نصوص الرسايل والأرقام والأسماء بتتمسح على الكارت وكل اللي اتدمج فيه، والمستني بيتلغي. */
export const onFamilyAnonymized: EventHandler<'family.anonymized'> = async (event, { env, tx, now }) => {
  const id = event.payload.familyId, at = now.toISOString();
  const dirty = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM message_log WHERE family_id IN ${FAMILY_AND_MERGED_SQL} AND ((body IS NOT NULL AND body <> '${REDACTED}') OR phone_e164 IS NOT NULL OR contact_name IS NOT NULL OR ctwa_clid IS NOT NULL OR status = 'queued')`,
  ).bind(id).first<{ n: number }>();
  if (dirty?.n) tx.run(
    `UPDATE message_log SET body = CASE WHEN body IS NULL THEN NULL ELSE '${REDACTED}' END, phone_e164 = NULL, contact_name = NULL, ctwa_clid = NULL,
       status = CASE WHEN status = 'queued' THEN 'blocked' ELSE status END, error_code = CASE WHEN status = 'queued' THEN 'family_anonymized' ELSE error_code END, updated_at = ?2
     WHERE family_id IN ${FAMILY_AND_MERGED_SQL}`,
    [id, at], { entity: 'message_log', entityId: id, action: 'anonymize', before: { rows_with_personal_data: dirty.n }, after: { cleared: ['body', 'phone_e164', 'contact_name', 'ctwa_clid'], queued_blocked: true } },
  );
  const win = await env.DB.prepare(`SELECT COUNT(*) AS n FROM whatsapp_windows WHERE family_id IN ${FAMILY_AND_MERGED_SQL} AND awaiting_since IS NOT NULL`).bind(id).first<{ n: number }>();
  if (win?.n) tx.run(`UPDATE whatsapp_windows SET awaiting_since = NULL, escalated_at = NULL, updated_at = ?2 WHERE family_id IN ${FAMILY_AND_MERGED_SQL}`, [id, at],
    { entity: 'whatsapp_windows', entityId: id, action: 'anonymize', before: { awaiting_rows: win.n }, after: { awaiting_since: null, escalated_at: null } });
  const rec = await env.DB.prepare(`SELECT COUNT(*) AS n FROM broadcast_recipients WHERE family_id IN ${FAMILY_AND_MERGED_SQL} AND status = 'queued'`).bind(id).first<{ n: number }>();
  if (rec?.n) tx.run(`UPDATE broadcast_recipients SET status = 'skipped', skip_reason = 'family_closed', updated_at = ?2 WHERE family_id IN ${FAMILY_AND_MERGED_SQL} AND status = 'queued'`, [id, at],
    { entity: 'broadcast_recipients', entityId: id, action: 'anonymize', before: { queued_rows: rec.n }, after: { status: 'skipped', skip_reason: 'family_closed' } });
};

/** opt-out ← الرسايل المستنية في الطابور بتتوقف، و«مستني رد» بيتشال (مفيش متابعة لأسرة طلبت ماحدش يكلمها). */
export const onFamilyUpdated: EventHandler<'family.updated'> = async (event, { env, tx, now }) => {
  if (!event.payload.fields.includes('contact_opt_out')) return;
  const id = event.payload.familyId;
  if (!(await env.DB.prepare('SELECT 1 FROM families WHERE id = ?1 AND contact_opt_out = 1').bind(id).first())) return;
  const q = await env.DB.prepare("SELECT COUNT(*) AS n FROM message_log WHERE family_id = ?1 AND status = 'queued'").bind(id).first<{ n: number }>();
  if (q?.n) tx.run("UPDATE message_log SET status = 'blocked', error_code = 'opt_out', updated_at = ?2 WHERE family_id = ?1 AND status = 'queued'", [id, now.toISOString()],
    { entity: 'message_log', entityId: id, action: 'opt_out_block', before: { queued_rows: q.n }, after: { status: 'blocked', error_code: 'opt_out' } });
  if (await env.DB.prepare('SELECT 1 FROM whatsapp_windows WHERE family_id = ?1 AND awaiting_since IS NOT NULL').bind(id).first())
    tx.run('UPDATE whatsapp_windows SET awaiting_since = NULL, escalated_at = NULL, updated_at = ?2 WHERE family_id = ?1', [id, now.toISOString()], { entity: 'whatsapp_windows', entityId: id, action: 'opt_out', before: { awaiting_since: 'set' }, after: { awaiting_since: null, escalated_at: null } });
};

/** مزامنة المرحلة لـ respond.io (Lifecycle) — job بعد الطلب، ولو المزامنة شغالة بس. */
export const onStageChanged: EventHandler<'family.stageChanged'> = async (event, { env, tx }) => {
  const s = await readStored(env.DB);
  if (!s?.lifecycle_sync || !s.api_token_ciphertext) return;
  tx.enqueueJob(LIFECYCLE_JOB, { familyId: event.payload.familyId, stageKey: event.payload.to });
};

export async function runLifecycle(job: JobRecord, ctx: HandlerCtx): Promise<JobBatchResult> {
  const p = job.payload as { familyId?: unknown; stageKey?: unknown } | null;
  if (typeof p?.familyId !== 'string' || typeof p.stageKey !== 'string') return { cursor: 'invalid', done: true };
  const conn = await storedClient(ctx.env);
  if (!conn?.stored.lifecycle_sync) return { cursor: 'disabled', done: true };
  const contact = await familySendContact(ctx.env.DB, p.familyId);
  if (!contact) return { cursor: 'no_phone', done: true };
  const label = (await getLabels(ctx.env.DB, 'stages')).find((l) => l.key === p.stageKey)?.label ?? p.stageKey;
  try {
    await conn.client.updateLifecycle(contact.phone_e164, label);
  } catch (e) {
    // منع قائمة سماح staging: نهائي بسبب واضح، والتسجيل من غير الرقم نفسه (Dot 15).
    if (e instanceof RespondioError && e.code === 'recipient_not_allowed') return { cursor: 'staging_recipient_not_allowed', done: true };
    if (e instanceof RespondioError && !e.retryable) return { cursor: 'rejected:' + e.code, done: true };
    throw new Error('respond.io lifecycle update failed');
  }
  return { cursor: 'synced', done: true };
}

/** تقرير التقدم اتراجع واتأكد إرساله ← رسالة لولي الأمر (نفس حارس الإرسال). جوه الشباك نص، وبرّاه قالب progress_report لو متظبط. */
export const onProgressReportSent: EventHandler<'progressReport.sent'> = async (event, { env, tx, now }) => {
  const r = await progressReportMessage(env.DB, event.payload.reportId);
  if (!r) return;
  if (await env.DB.prepare('SELECT 1 FROM message_log WHERE family_id = ?1 AND body = ?2 AND sent_via = ?3 AND created_at >= ?4').bind(r.familyId, r.text, 'system', event.at).first()) return;
  const tpl = await env.DB.prepare("SELECT id, category, body FROM message_templates WHERE step_key = 'progress_report' AND active = 1 AND provider_name IS NOT NULL AND deleted_at IS NULL LIMIT 1")
    .first<{ id: string; category: 'marketing' | 'utility' | 'service'; body: string }>();
  const queued = await queueSystemMessage(env.DB, tx, r.familyId, [
    { kind: 'text', body: r.text, category: null, templateId: null },
    ...(tpl ? [{ kind: 'template' as const, body: tpl.body, category: tpl.category, templateId: tpl.id }] : []),
  ], now);
  // حالة الإرسال الحقيقية: قناة الإرسال قبلت الرسالة ← sent، اترفضت (شباك مقفول/رقم مش مسموح) ← failed بالسبب.
  // «sent» معناها اتبعتت، مش إن ولي الأمر قراها — الليبل في الشاشة «اتبعت».
  // H (6 ديسمبر): المحادثات مبتكتبش في progress_reports (جدول الاشتراكات) — بتطلع حدث في نفس الـbatch مع سطر الرسالة،
  // ووحدة الاشتراكات هي اللي بتكتب الحالة. كده الرسالة والنتيجة يا الاتنين يتسجلوا يا ولا واحد.
  tx.emit('progressReport.delivery', { reportId: event.payload.reportId, ok: queued.status === 'queued', error: queued.status === 'queued' ? null : (queued.block ?? 'send_blocked') });
};
