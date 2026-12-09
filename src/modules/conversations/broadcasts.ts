// الإرسال لشريحة (CLAUDE.md §٦ segments/broadcasts): فلاتر من قائمة ثابتة في الكود بس — ممنوع SQL حر من الواجهة.
// المسار: مسودة ← معاينة بالعدد وأسباب الاستبعاد ← موافقة (إدارة/مالك) ← job بدفعات صغيرة، وكل مستلم بيعدي على نفس حارس الإرسال الفردي.
import { ApiError } from '../../contracts/api';
import type { ApiErrorReason } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import { STAGE_KEYS } from '../../contracts/types';
import type { HandlerCtx, HandlerTx, JobBatchResult, JobRecord } from '../../contracts/module';
import { ulid } from '../../shared/ulid';
import { normalizedText } from '../../shared/text';
import { RespondioError } from '../../integrations/respondio';
import { familiesSendFacts, SEGMENT_STAGE_IS_SQL } from '../families/queries';
import { SEGMENT_TRIAL_ATTENDED_SQL } from '../trials/queries';
import { SEGMENT_HAS_LIVE_SUBSCRIPTION_SQL, SEGMENT_PAUSED_SINCE_SQL, SEGMENT_STOPPED_SINCE_SQL } from '../subscriptions/queries';
import { storedClient, readStored } from './connection';
import { sendBlock } from './guard';
import { BROADCAST_BATCH, BROADCAST_JOB, SEGMENT_FILTERS, SEGMENT_FILTER_LABELS, segmentFilterText, SEGMENT_MAX, SEND_BLOCK_LABELS, type SegmentFilter, type SendBlock, type TemplateCategory } from './keys';
import { insertMessage, refreshWindow, sendFacts, type Ctx } from './service';
import { requireExpectedUpdatedAt } from '../../shared/expected-updated-at';

const invalid = (m: string, reason: ApiErrorReason, field?: string): never => { throw new ApiError('validation', m, reason, field); };
const userId = (ctx: Ctx) => (ctx.auth.principal.kind === 'user' ? ctx.auth.principal.userId : ctx.auth.principal.tokenId);

// ===== الشرائح =====
export interface SegmentRow { id: string; name: string; filter_key: SegmentFilter; params_json: string; created_at: string; updated_at: string }
type Params = { days?: number; stage_key?: string };

function segmentParams(filter: SegmentFilter, raw: unknown): Params {
  const p = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : invalid('params must be an object', 'field_invalid_format', 'params');
  if (filter === 'stage_is') {
    if (Object.keys(p).some((k) => k !== 'stage_key')) invalid('params: stage_key only', 'field_unknown', 'params');
    if (!(STAGE_KEYS as readonly unknown[]).includes(p.stage_key)) invalid('stage_key unknown', 'field_unknown', 'stage_key');
    return { stage_key: p.stage_key as string };
  }
  if (Object.keys(p).some((k) => k !== 'days')) invalid('params: days only', 'field_unknown', 'params');
  if (!Number.isInteger(p.days) || (p.days as number) < 1 || (p.days as number) > 365) invalid('days: 1–365', 'value_out_of_range', 'days');
  return { days: p.days as number };
}

/** SQL الشريحة: بيرجّع family_id لكروت مفتوحة بس. ?1 = الحد/المرحلة. */
function segmentSql(filter: SegmentFilter): string {
  const inner = filter === 'trial_attended_not_subscribed'
    ? `${SEGMENT_TRIAL_ATTENDED_SQL} EXCEPT ${SEGMENT_HAS_LIVE_SUBSCRIPTION_SQL}`
    : filter === 'paused_since' ? SEGMENT_PAUSED_SINCE_SQL
    : filter === 'stopped_since' ? SEGMENT_STOPPED_SINCE_SQL
    : SEGMENT_STAGE_IS_SQL;
  return `SELECT DISTINCT x.family_id FROM (${inner}) AS x JOIN families f ON f.id = x.family_id
          WHERE f.merged_into_id IS NULL AND f.deleted_at IS NULL ORDER BY x.family_id LIMIT ${SEGMENT_MAX + 1}`;
}

async function segmentFamilyIds(db: D1Database, seg: Pick<SegmentRow, 'filter_key' | 'params_json'>, now: Date): Promise<{ ids: string[]; truncated: boolean }> {
  const p = JSON.parse(seg.params_json) as Params;
  const arg = seg.filter_key === 'stage_is' ? p.stage_key! : new Date(now.getTime() - (p.days ?? 0) * 86_400_000).toISOString();
  const { results } = await db.prepare(segmentSql(seg.filter_key)).bind(arg).all<{ family_id: string }>();
  return { ids: results.slice(0, SEGMENT_MAX).map((r) => r.family_id), truncated: results.length > SEGMENT_MAX };
}

const getSegment = (db: D1Database, id: string) => db.prepare('SELECT * FROM segments WHERE id = ?1 AND deleted_at IS NULL').bind(id).first<SegmentRow>();

export async function listSegments(db: D1Database) {
  const { results } = await db.prepare('SELECT id, name, filter_key, params_json, created_at, updated_at FROM segments WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 200').all<SegmentRow>();
  return {
    filters: SEGMENT_FILTERS.map((k) => ({ key: k, label: SEGMENT_FILTER_LABELS[k], params: k === 'stage_is' ? ['stage_key'] : ['days'] })),
    items: results.map((r) => { const params = JSON.parse(r.params_json) as Record<string, unknown>; return { ...r, params, filter_label: segmentFilterText(r.filter_key, params) }; }),
  };
}

export async function createSegment(ctx: Ctx, input: Record<string, unknown>) {
  if (Object.keys(input).some((k) => !['name', 'filter_key', 'params'].includes(k))) invalid('unexpected fields', 'field_unknown');
  const name = normalizedText(input.name, 'name', 80, true);
  if (!(SEGMENT_FILTERS as readonly unknown[]).includes(input.filter_key)) invalid('filter_key unknown', 'field_unknown', 'filter_key');
  const filter = input.filter_key as SegmentFilter;
  const params = segmentParams(filter, input.params);
  const id = ulid(), at = ctx.now.toISOString();
  ctx.tx.run('INSERT INTO segments (id, name, filter_key, params_json, created_at, created_by, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?5)',
    [id, name, filter, JSON.stringify(params), at, ctx.tx.actor], { entity: 'segments', entityId: id, action: 'create', after: { name, filter_key: filter, params } });
  await ctx.tx.commit();
  return { id };
}

export async function deleteSegment(ctx: Ctx, id: string) {
  if (!(await getSegment(ctx.db, id))) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  ctx.tx.assert("SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM broadcasts WHERE segment_id = ?1 AND status IN ('approved', 'sending'))", [id]);
  ctx.tx.run('UPDATE segments SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1 AND deleted_at IS NULL', [id, ctx.now.toISOString()], { entity: 'segments', entityId: id, action: 'delete', before: { deleted_at: null }, after: { deleted_at: ctx.now.toISOString() } });
  await ctx.tx.commit();
  return { id };
}

// ===== المعاينة (بالعدد وأسباب الاستبعاد — من غير أرقام ولا أسماء) =====
interface MessageSpec { kind: 'text' | 'template'; category: TemplateCategory | null }

async function classify(db: D1Database, ids: string[], m: MessageSpec, now: Date) {
  const out = new Map<string, SendBlock | null>();
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = JSON.stringify(ids.slice(i, i + 500));
    const facts = await familiesSendFacts(db, chunk);
    const { results: wins } = await db.prepare('SELECT family_id, window_24h_until, window_72h_until FROM whatsapp_windows WHERE family_id IN (SELECT value FROM json_each(?1))')
      .bind(chunk).all<{ family_id: string; window_24h_until: string | null; window_72h_until: string | null }>();
    const w = new Map(wins.map((r) => [r.family_id, r]));
    for (const f of facts) {
      out.set(f.id, sendBlock({
        closed: !!f.deleted_at || !!f.anonymized_at || !!f.merged_into_id,
        optedOut: f.contact_opt_out === 1,
        phone: f.phone,
        hasWhatsapp: f.has_whatsapp === null ? null : f.has_whatsapp === 1,
        window24hUntil: w.get(f.id)?.window_24h_until ?? null,
        window72hUntil: w.get(f.id)?.window_72h_until ?? null,
      }, m, now));
    }
  }
  return out;
}

function summary(map: Map<string, SendBlock | null>, truncated: boolean) {
  const skipped: Record<string, { count: number; label: string }> = {};
  let sendable = 0;
  for (const b of map.values()) {
    if (!b) { sendable++; continue; }
    skipped[b] ??= { count: 0, label: SEND_BLOCK_LABELS[b] };
    skipped[b].count++;
  }
  return { total: map.size, sendable, skipped, truncated, max: SEGMENT_MAX };
}

async function messageSpec(db: D1Database, input: Record<string, unknown>): Promise<{ spec: MessageSpec; templateId: string | null; body: string | null }> {
  const hasText = typeof input.text === 'string' && input.text !== '';
  const hasTpl = typeof input.template_id === 'string' && input.template_id !== '';
  if (hasText === hasTpl) invalid('send either text or template_id', 'field_required');
  if (hasTpl) {
    const t = await db.prepare('SELECT id, category, provider_name, active FROM message_templates WHERE id = ?1 AND deleted_at IS NULL').bind(input.template_id)
      .first<{ id: string; category: TemplateCategory; provider_name: string | null; active: number }>();
    if (!t || !t.active) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
    if (!t.provider_name) invalid('template is not linked to a respond.io template name', 'invalid_state');
    return { spec: { kind: 'template', category: t.category }, templateId: t.id, body: null };
  }
  return { spec: { kind: 'text', category: null }, templateId: null, body: normalizedText(input.text, 'text', 1024, true, 'multiline') };
}

export async function previewSegment(ctx: Omit<Ctx, 'tx'>, segmentId: string, input: Record<string, unknown>) {
  const seg = await getSegment(ctx.db, segmentId);
  if (!seg) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  const { spec } = await messageSpec(ctx.db, input);
  const { ids, truncated } = await segmentFamilyIds(ctx.db, seg, ctx.now);
  return summary(await classify(ctx.db, ids, spec, ctx.now), truncated);
}

// ===== الإرسالات =====
interface BroadcastRow {
  id: string; segment_id: string; template_id: string | null; body: string | null; status: 'draft' | 'approved' | 'sending' | 'done' | 'cancelled';
  approved_by: string | null; approved_at: string | null; recipients_count: number; sent_count: number; skipped_count: number; failed_count: number;
  started_at: string | null; finished_at: string | null; created_at: string; created_by: string | null; updated_at: string;
}
const getBroadcast = (db: D1Database, id: string) => db.prepare('SELECT * FROM broadcasts WHERE id = ?1 AND deleted_at IS NULL').bind(id).first<BroadcastRow>();

export async function listBroadcasts(db: D1Database) {
  const { results } = await db.prepare(
    `SELECT b.id, b.segment_id, s.name AS segment_name, b.template_id, t.step_key AS template_step_key, t.category AS template_category, b.body, b.status,
       b.approved_by, b.approved_at, b.recipients_count, b.sent_count, b.skipped_count, b.failed_count, b.started_at, b.finished_at, b.created_at, b.created_by, b.updated_at
     FROM broadcasts b JOIN segments s ON s.id = b.segment_id LEFT JOIN message_templates t ON t.id = b.template_id
     WHERE b.deleted_at IS NULL ORDER BY b.created_at DESC LIMIT 100`,
  ).all();
  return { items: results };
}

export async function broadcastDetail(ctx: Omit<Ctx, 'tx'>, id: string) {
  const b = await getBroadcast(ctx.db, id);
  if (!b) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  const { results } = await ctx.db.prepare("SELECT status, skip_reason, COUNT(*) AS n FROM broadcast_recipients WHERE broadcast_id = ?1 GROUP BY status, skip_reason").bind(id)
    .all<{ status: string; skip_reason: SendBlock | 'provider_error' | null; n: number }>();
  let preview = null;
  if (b.status === 'draft') {
    const seg = await getSegment(ctx.db, b.segment_id);
    if (seg) {
      const spec = b.template_id ? (await messageSpec(ctx.db, { template_id: b.template_id })).spec : { kind: 'text' as const, category: null };
      const { ids, truncated } = await segmentFamilyIds(ctx.db, seg, ctx.now);
      preview = summary(await classify(ctx.db, ids, spec, ctx.now), truncated);
    }
  }
  return {
    ...b,
    preview,
    breakdown: results.map((r) => ({ ...r, label: r.skip_reason && r.skip_reason !== 'provider_error' ? SEND_BLOCK_LABELS[r.skip_reason] : r.skip_reason === 'provider_error' ? 'رفض من respond.io' : null })),
  };
}

export async function createBroadcast(ctx: Ctx, input: Record<string, unknown>) {
  if (Object.keys(input).some((k) => !['segment_id', 'template_id', 'text'].includes(k))) invalid('unexpected fields', 'field_unknown');
  if (typeof input.segment_id !== 'string' || !(await getSegment(ctx.db, input.segment_id))) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  const m = await messageSpec(ctx.db, input);
  const id = ulid(), at = ctx.now.toISOString();
  ctx.tx.assert('SELECT 1 FROM segments WHERE id = ?1 AND deleted_at IS NULL', [input.segment_id]);
  ctx.tx.run(`INSERT INTO broadcasts (id, segment_id, template_id, body, status, created_at, created_by, updated_at) VALUES (?1, ?2, ?3, ?4, 'draft', ?5, ?6, ?5)`,
    [id, input.segment_id, m.templateId, m.body, at, ctx.tx.actor], { entity: 'broadcasts', entityId: id, action: 'create', after: { segment_id: input.segment_id, template_id: m.templateId, text: m.body !== null } });
  await ctx.tx.commit();
  return { id };
}

/** الموافقة (إدارة أو مالك بس — broadcasts.approve). الإرسال بيبدأ في job بعد الرد. */
export async function approveBroadcast(ctx: Ctx, id: string, input: Record<string, unknown>) {
  const b = await getBroadcast(ctx.db, id);
  if (!b) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  if (b.status !== 'draft') throw new ApiError('conflict', 'broadcast is not a draft', 'broadcast_not_draft');
  requireExpectedUpdatedAt(input.expected_updated_at);
  const stored = await readStored(ctx.db);
  if (!stored?.api_token_ciphertext || !stored.sending_enabled) throw new ApiError('conflict', 'sending_disabled', 'sending_disabled');
  const at = ctx.now.toISOString();
  ctx.tx.expect('broadcasts', id, input.expected_updated_at as string);
  const jobId = ctx.tx.enqueueJob(BROADCAST_JOB, { broadcastId: id });
  ctx.tx.run(`UPDATE broadcasts SET status = 'approved', approved_by = ?2, approved_at = ?3, job_id = ?4, updated_at = ?3 WHERE id = ?1 AND status = 'draft'`,
    [id, userId(ctx), at, jobId], { entity: 'broadcasts', entityId: id, action: 'approve', before: { status: 'draft' }, after: { status: 'approved' } });
  await ctx.tx.commit();
  return { id, status: 'approved' as const };
}

export async function cancelBroadcast(ctx: Ctx, id: string) {
  const b = await getBroadcast(ctx.db, id);
  if (!b) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  if (b.status === 'done' || b.status === 'cancelled') throw new ApiError('conflict', 'broadcast already finished', 'broadcast_finished');
  const at = ctx.now.toISOString();
  ctx.tx.run(`UPDATE broadcasts SET status = 'cancelled', finished_at = ?2, updated_at = ?2 WHERE id = ?1 AND status IN ('draft', 'approved', 'sending')`, [id, at],
    { entity: 'broadcasts', entityId: id, action: 'cancel', before: { status: b.status } });
  await ctx.tx.commit();
  return { id, status: 'cancelled' as const };
}

const COUNTS_SQL = `UPDATE broadcasts SET
  sent_count = (SELECT COUNT(*) FROM broadcast_recipients WHERE broadcast_id = ?1 AND status = 'sent'),
  skipped_count = (SELECT COUNT(*) FROM broadcast_recipients WHERE broadcast_id = ?1 AND status = 'skipped'),
  failed_count = (SELECT COUNT(*) FROM broadcast_recipients WHERE broadcast_id = ?1 AND status = 'failed'),
  updated_at = ?2 WHERE id = ?1`;
/**
 * العدّادات بتتحسب في SQL نفسه، فالـaudit بيمسك «قبل» من صف البث المقروء في بداية الـjob
 * و«بعد» = قبل + اللي الدفعة دي غيّرته (نفس حساب COUNTS_SQL بالظبط). قراءة «بعد» من برّه الـtx
 * كانت هتطلع أرقام قديمة لأن الكتابات لسه في الـbatch.
 */
function auditCounts(tx: HandlerTx, id: string, at: string, before: { sent_count: number; skipped_count: number; failed_count: number }, delta: { sent: number; skipped: number; failed: number }) {
  tx.run(COUNTS_SQL, [id, at], {
    entity: 'broadcasts', entityId: id, action: 'counts',
    before: { sent_count: before.sent_count, skipped_count: before.skipped_count, failed_count: before.failed_count },
    after: { sent_count: before.sent_count + delta.sent, skipped_count: before.skipped_count + delta.skipped, failed_count: before.failed_count + delta.failed },
  });
}

/**
 * job الإرسال لشريحة: أول دفعة بتثبّت المستلمين (snapshot)، وكل دفعة بعدها BROADCAST_BATCH مستلم
 * (حد الـ subrequests في الخطة المجانية). بيكمل من مكانه لو اتقطع، ومستلم اتبعتله مبيتبعتلوش تاني (UNIQUE + status).
 */
export async function runBroadcast(job: JobRecord, ctx: HandlerCtx): Promise<JobBatchResult> {
  const id = (job.payload as { broadcastId?: unknown } | null)?.broadcastId;
  if (typeof id !== 'string') return { cursor: 'invalid', done: true };
  const db = ctx.env.DB, at = ctx.now.toISOString();
  const b = await getBroadcast(db, id);
  if (!b || b.status === 'draft' || b.status === 'done' || b.status === 'cancelled') return { cursor: b?.status ?? 'missing', done: true };

  if (b.status === 'approved') {
    const seg = await getSegment(db, b.segment_id);
    const { ids } = seg ? await segmentFamilyIds(db, seg, ctx.now) : { ids: [] as string[] };
    ctx.tx.assert("SELECT 1 FROM broadcasts WHERE id = ?1 AND status = 'approved'", [id]);
    if (ids.length) ctx.tx.run(
      `INSERT OR IGNORE INTO broadcast_recipients (id, broadcast_id, family_id, status, created_at, created_by, updated_at)
       SELECT ?1 || '-' || printf('%05d', CAST(key AS INTEGER)), ?1, value, 'queued', ?2, ?3, ?2 FROM json_each(?4)`,
      [id, at, ctx.tx.actor, JSON.stringify(ids)], { entity: 'broadcast_recipients', entityId: id, action: 'materialize', after: { count: ids.length } });
    ctx.tx.run(`UPDATE broadcasts SET status = 'sending', started_at = ?2, recipients_count = ?3, updated_at = ?2 WHERE id = ?1 AND status = 'approved'`, [id, at, ids.length],
      { entity: 'broadcasts', entityId: id, action: 'start', after: { recipients: ids.length } });
    return { cursor: 'materialized', done: false, processed: ids.length };
  }

  const { results: batch } = await db.prepare("SELECT id, family_id FROM broadcast_recipients WHERE broadcast_id = ?1 AND status = 'queued' ORDER BY id LIMIT ?2")
    .bind(id, BROADCAST_BATCH).all<{ id: string; family_id: string }>();
  const delta = { sent: 0, skipped: 0, failed: 0 };
  if (!batch.length) {
    auditCounts(ctx.tx, id, at, b, delta);
    ctx.tx.run(`UPDATE broadcasts SET status = 'done', finished_at = ?2, updated_at = ?2 WHERE id = ?1 AND status = 'sending'`, [id, at], { entity: 'broadcasts', entityId: id, action: 'finish', before: { status: 'sending' }, after: { status: 'done', finished_at: at } });
    return { cursor: 'done', done: true };
  }
  const conn = await storedClient(ctx.env);
  if (!conn || !conn.stored.sending_enabled) throw new Error('respond.io not connected');
  const tpl = b.template_id
    ? await db.prepare('SELECT id, category, provider_name, language, body FROM message_templates WHERE id = ?1').bind(b.template_id).first<{ id: string; category: TemplateCategory; provider_name: string | null; language: string; body: string }>()
    : null;
  const spec: MessageSpec = tpl ? { kind: 'template', category: tpl.category } : { kind: 'text', category: null };
  ctx.tx.assert("SELECT 1 FROM broadcasts WHERE id = ?1 AND status = 'sending'", [id]);
  for (const r of batch) {
    const mark = (status: 'sent' | 'skipped' | 'failed', reason: SendBlock | 'provider_error' | null, messageId: string | null) => {
      delta[status] += 1;
      ctx.tx.run(`UPDATE broadcast_recipients SET status = ?2, skip_reason = ?3, message_id = ?4, updated_at = ?5 WHERE id = ?1 AND status = 'queued'`,
        [r.id, status, reason, messageId, at], { entity: 'broadcast_recipients', entityId: r.id, action: status, after: { skip_reason: reason } });
    };
    const facts = await sendFacts(db, r.family_id, spec, ctx.now);
    const block = facts.block ?? (tpl && !tpl.provider_name ? 'no_whatsapp' : null);
    if (block || !facts.phone) { mark('skipped', block ?? 'no_whatsapp', null); continue; }
    let status: 'sent' | 'failed' = 'sent', ext: string | null = null, code: string | null = null;
    try {
      const res = tpl
        ? await conn.client.sendMessage(facts.phone, { type: 'whatsapp_template', name: tpl.provider_name!, languageCode: tpl.language })
        : await conn.client.sendMessage(facts.phone, { type: 'text', text: b.body ?? '' });
      ext = res.messageId;
    } catch (e) {
      if (!(e instanceof RespondioError)) throw e;
      if (e.retryable && job.attempts < 4) throw new Error('respond.io broadcast failed: ' + e.code);
      status = 'failed'; code = e.code === 'recipient_not_allowed' ? 'staging_recipient_not_allowed' : e.code; // منع قائمة سماح staging: نهائي بسبب واضح
    }
    const messageId = insertMessage(ctx.tx, {
      familyId: r.family_id, phone: facts.phone, direction: 'out', body: tpl ? tpl.body : b.body, templateId: tpl?.id ?? null, category: tpl?.category ?? null,
      sentVia: 'system', status, errorCode: code, businessNumber: conn.stored.business_number, broadcastId: id, at, externalId: ext,
    }, ctx.now);
    if (status === 'sent') refreshWindow(ctx.tx, r.family_id, ctx.now);
    mark(status, status === 'failed' ? 'provider_error' : null, messageId);
  }
  auditCounts(ctx.tx, id, at, b, delta);
  return { cursor: 'batch:' + batch[batch.length - 1]!.id, done: false, processed: batch.length };
}
