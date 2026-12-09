// وحدة conversations — الكاتب الوحيد لـ message_log وwhatsapp_windows والقوالب والشرائح وبيانات ربط respond.io.
// قاعدة ثابتة (CLAUDE.md §٤ بند ٥): مفيش اتصال بـ respond.io جوه طلب المستخدم — الإرسال job بعد الرد.
import { ApiError, type Authorization } from '../../contracts/api';
import type { ApiErrorReason } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import type { HandlerCtx, HandlerTx, JobBatchResult, JobRecord, PeriodicHook, Tx } from '../../contracts/module';
import type { Env } from '../../worker/env';
import { ulid } from '../../shared/ulid';
import { normalizePhone } from '../../shared/phone';
import { normalizedText } from '../../shared/text';
import { readConfigs } from '../../config/read';
import { RespondioError, type InboundEvent } from '../../integrations/respondio';
import { canSeePhones, CONTACTABLE_FAMILY_SEND_SQL, familyIdByPhone, familySendContact, getFamily, getFamilyScoped, scopeWhere } from '../families/queries';
import { readStored, storedClient } from './connection';
import { sendBlock, windowOpen } from './guard';
import { AWAITING_SCAN_LIMIT, SEND_BLOCK_LABELS, SEND_JOB, TEMPLATE_CATEGORIES, type SendBlock, type TemplateCategory } from './keys';
import { getMessage, getWindow, type MessageRow } from './queries';
import { workingMinutesBetween } from './windows';
import { requireExpectedUpdatedAt } from '../../shared/expected-updated-at';

export interface Ctx { db: D1Database; tx: Tx; auth: Authorization; now: Date }
const REDACTED = '[REDACTED]';
const invalid = (m: string, reason: ApiErrorReason, field?: string): never => { throw new ApiError('validation', m, reason, field); };

// ===== الشباك و«مستني رد» (cache بيتحسب تاني من message_log في نفس الـ batch) =====
const REFRESH_WINDOW_SQL = `INSERT INTO whatsapp_windows (id, family_id, last_client_msg_at, last_out_at, window_24h_until, window_72h_until, awaiting_since, escalated_at, created_at, created_by, updated_at)
SELECT ?2, ?1, s.li, s.lo,
  CASE WHEN s.li IS NULL THEN NULL ELSE strftime('%Y-%m-%dT%H:%M:%fZ', s.li, '+24 hours') END,
  CASE WHEN s.la IS NULL THEN NULL ELSE strftime('%Y-%m-%dT%H:%M:%fZ', s.la, '+72 hours') END,
  (SELECT MIN(at) FROM message_log WHERE family_id = ?1 AND direction = 'in' AND deleted_at IS NULL AND at > COALESCE(s.lo, '')),
  NULL, ?3, ?4, ?3
FROM (SELECT MAX(CASE WHEN direction = 'in' THEN at END) AS li,
             MAX(CASE WHEN direction = 'out' AND status IN ('queued', 'sent') THEN at END) AS lo,
             MAX(CASE WHEN direction = 'in' AND ad_referral = 1 THEN at END) AS la
      FROM message_log WHERE family_id = ?1 AND deleted_at IS NULL) AS s
WHERE EXISTS (SELECT 1 FROM families WHERE id = ?1 AND deleted_at IS NULL AND anonymized_at IS NULL)
ON CONFLICT (family_id) DO UPDATE SET last_client_msg_at = excluded.last_client_msg_at, last_out_at = excluded.last_out_at,
  window_24h_until = excluded.window_24h_until, window_72h_until = excluded.window_72h_until, awaiting_since = excluded.awaiting_since,
  escalated_at = CASE WHEN excluded.awaiting_since IS whatsapp_windows.awaiting_since THEN whatsapp_windows.escalated_at ELSE NULL END,
  updated_at = excluded.updated_at`;

export function refreshWindow(tx: HandlerTx, familyId: string, now: Date) {
  tx.run(REFRESH_WINDOW_SQL, [familyId, ulid(), now.toISOString(), tx.actor], { entity: 'whatsapp_windows', entityId: familyId, action: 'refresh' });
}

interface NewMessage {
  familyId: string | null;
  phone: string | null;
  contactName?: string | null;
  channel?: string;
  direction: 'in' | 'out';
  messageType?: string;
  body: string | null;
  templateId?: string | null;
  category?: TemplateCategory | null;
  sentVia: 'respondio_webhook' | 'respondio_inbox' | 'system';
  status: 'received' | 'queued' | 'sent' | 'failed' | 'blocked';
  errorCode?: string | null;
  businessNumber?: string | null;
  broadcastId?: string | null;
  at: string;
  byUserId?: string | null;
  externalId?: string | null;
  providerContactId?: string | null;
  referral?: InboundEvent['referral'];
}
export function insertMessage(tx: HandlerTx, m: NewMessage, now: Date): string {
  const id = ulid(), at = now.toISOString();
  tx.run(
    `INSERT INTO message_log (id, family_id, phone_e164, contact_name, channel, direction, message_type, body, template_id, category, sent_via, status, error_code,
       business_number, broadcast_id, at, by_user_id, external_id, provider_contact_id, ad_referral, ctwa_clid, ad_id, ad_campaign_id, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?24)`,
    [id, m.familyId, m.phone, m.contactName ?? null, m.channel ?? 'whatsapp', m.direction, m.messageType ?? 'text', m.body, m.templateId ?? null, m.category ?? null,
      m.sentVia, m.status, m.errorCode ?? null, m.businessNumber ?? null, m.broadcastId ?? null, m.at, m.byUserId ?? null, m.externalId ?? null, m.providerContactId ?? null,
      m.referral ? 1 : 0, m.referral?.ctwaClid ?? null, m.referral?.adId ?? null, m.referral?.campaignId ?? null, at, tx.actor],
    { entity: 'message_log', entityId: id, action: 'create', after: { family_id: m.familyId, direction: m.direction, status: m.status, sent_via: m.sentVia, template_id: m.templateId ?? null, error_code: m.errorCode ?? null, broadcast_id: m.broadcastId ?? null } },
  );
  return id;
}

async function openFamilyId(db: D1Database, phone: string): Promise<string | null> {
  const id = await familyIdByPhone(db, phone);
  if (!id) return null;
  const f = await getFamily(db, id);
  return f && !f.deleted_at && !f.anonymized_at ? f.id : null;
}

// ===== الـ webhook (بعد التحقق من التوقيع) =====
export async function ingest(db: D1Database, tx: HandlerTx, ev: InboundEvent, now: Date): Promise<'recorded' | 'duplicate' | 'ignored'> {
  const stored = await readStored(db);
  // نبض «آخر webhook اتقبل» — مرة كل ١٠ دقايق بالكتير (مش سطر audit لكل رسالة).
  if (stored && (!stored.last_webhook_at || Date.parse(stored.last_webhook_at) < now.getTime() - 10 * 60_000)) {
    tx.run('UPDATE respondio_credentials SET last_webhook_at = ?2 WHERE id = ?1', ['respondio', now.toISOString()], { entity: 'respondio_credentials', entityId: 'respondio', action: 'webhook_ok' });
  }
  if (ev.kind === 'other') return 'ignored';
  let phone: string | null = null;
  try { phone = ev.phone ? normalizePhone(ev.phone) : null; } catch { phone = null; }
  if (!phone) return 'ignored';
  const familyId = await openFamilyId(db, phone);

  if (ev.kind === 'lifecycle') {
    if (!stored?.lifecycle_sync || !familyId || !ev.lifecycle) return 'ignored';
    const stage = await stageFromLifecycle(db, ev.lifecycle);
    if (!stage) return 'ignored';
    tx.emit('whatsapp.lifecycleChanged', { familyId, stageKey: stage });
    return 'recorded';
  }
  // رسايل بعتناها إحنا (أو أي أداة) من الـ API بترجع كـ webhook ← اتسجلت خلاص من job الإرسال.
  if (ev.kind === 'message_out' && ev.fromApi) return 'ignored';
  const ext = ev.externalMessageId ?? (ev.eventId ? 'evt:' + ev.eventId : null);
  if (ext && (await db.prepare('SELECT 1 FROM message_log WHERE external_id = ?1').bind(ext).first())) return 'duplicate';
  if (ext) tx.assert('SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM message_log WHERE external_id = ?1)', [ext]);
  const at = ev.at && Date.parse(ev.at) <= now.getTime() ? ev.at : now.toISOString();
  const prior = familyId ? await getWindow(db, familyId) : null;
  const id = insertMessage(tx, {
    familyId, phone, contactName: ev.firstName, channel: ev.channel, direction: ev.kind === 'message_in' ? 'in' : 'out', messageType: ev.messageType,
    body: ev.text, sentVia: ev.kind === 'message_in' ? 'respondio_webhook' : 'respondio_inbox', status: ev.kind === 'message_in' ? 'received' : 'sent',
    businessNumber: stored?.business_number ?? null, at, externalId: ext, providerContactId: ev.providerContactId, referral: ev.kind === 'message_in' ? ev.referral : null,
  }, now);
  if (familyId) {
    tx.assert('SELECT 1 FROM families WHERE id = ?1 AND deleted_at IS NULL AND anonymized_at IS NULL', [familyId]);
    refreshWindow(tx, familyId, now);
    if (ev.kind === 'message_out' && prior?.awaiting_since) tx.emit('whatsapp.replied', { familyId, awaitingSince: prior.awaiting_since });
  }
  if (ev.kind === 'message_in') tx.emit('whatsapp.messageReceived', { messageId: id, familyId });
  return 'recorded';
}

/** اسم المرحلة في respond.io = المفتاح أو الاسم المعروض (labels.stages.<key>). */
async function stageFromLifecycle(db: D1Database, name: string) {
  const { STAGE_KEYS } = await import('../../contracts/types');
  const { getLabels } = await import('../core/labels');
  const n = name.trim().toLowerCase();
  const direct = STAGE_KEYS.find((k) => k === n);
  if (direct) return direct;
  const labels = await getLabels(db, 'stages');
  const hit = labels.find((l) => l.label.trim().toLowerCase() === n || l.default_label.trim().toLowerCase() === n);
  return hit ? (STAGE_KEYS.find((k) => k === hit.key) ?? null) : null;
}

// ===== الإرسال (فردي) =====
interface TemplateRow { id: string; step_key: string; category: TemplateCategory; provider_name: string | null; language: string; body: string; active: number }
const getTemplate = (db: D1Database, id: string) => db.prepare('SELECT id, step_key, category, provider_name, language, body, active FROM message_templates WHERE id = ?1 AND deleted_at IS NULL').bind(id).first<TemplateRow>();

export interface PreparedSend { kind: 'text' | 'template'; body: string; category: TemplateCategory | null; templateId: string | null }
export async function prepareSend(db: D1Database, input: Record<string, unknown>): Promise<PreparedSend> {
  const hasText = input.text !== undefined && input.text !== null && input.text !== '';
  const hasTpl = input.template_id !== undefined && input.template_id !== null && input.template_id !== '';
  if (hasText === hasTpl) invalid('send either text or template_id', 'field_required');
  if (hasTpl) {
    if (typeof input.template_id !== 'string') invalid('template_id invalid', 'field_invalid_format', 'template_id');
    const t = await getTemplate(db, input.template_id as string);
    if (!t || !t.active) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
    if (!t.provider_name) invalid('template is not linked to a respond.io template name', 'invalid_state');
    return { kind: 'template', body: t.body, category: t.category, templateId: t.id };
  }
  return { kind: 'text', body: normalizedText(input.text, 'text', 4000, true, 'multiline'), category: null, templateId: null };
}

export interface SendFactsView { block: SendBlock | null; window_open: boolean }
export async function sendFacts(db: D1Database, familyId: string, p: Pick<PreparedSend, 'kind' | 'category'>, now: Date) {
  const f = await getFamily(db, familyId);
  const contact = await familySendContact(db, familyId);
  const w = await getWindow(db, familyId);
  const facts = {
    closed: !f || !!f.deleted_at || !!f.anonymized_at,
    optedOut: f?.contact_opt_out === 1,
    phone: contact?.phone_e164 ?? null,
    hasWhatsapp: contact ? (contact.has_whatsapp === null ? null : contact.has_whatsapp === 1) : null,
    window24hUntil: w?.window_24h_until ?? null,
    window72hUntil: w?.window_72h_until ?? null,
  };
  return { block: sendBlock(facts, p, now), phone: facts.phone, window: w, open: windowOpen(facts, now) };
}

export async function sendToFamily(ctx: Ctx, familyId: string, input: Record<string, unknown>) {
  const f = await getFamilyScoped(ctx.db, ctx.auth, familyId);
  if (f.anonymized_at) throw new ApiError('conflict', 'card was anonymized', 'record_gone');
  const p = await prepareSend(ctx.db, input);
  const stored = await readStored(ctx.db);
  if (!stored?.api_token_ciphertext || !stored.sending_enabled) throw new ApiError('conflict', 'sending_disabled', 'sending_disabled');
  const facts = await sendFacts(ctx.db, f.id, p, ctx.now);
  if (facts.block) throw new ApiError('conflict', 'مينفعش نبعت للأسرة دي دلوقتي: ' + SEND_BLOCK_LABELS[facts.block] + '. راجع كارت الأسرة، ولو التواصل مسموح استخدم قالب معتمد.', 'send_blocked');
  ctx.tx.assert(CONTACTABLE_FAMILY_SEND_SQL, [f.id]);
  const id = insertMessage(ctx.tx, {
    familyId: f.id, phone: facts.phone, direction: 'out', body: p.body, templateId: p.templateId, category: p.category, sentVia: 'system', status: 'queued',
    businessNumber: stored.business_number, at: ctx.now.toISOString(), byUserId: ctx.auth.principal.kind === 'user' ? ctx.auth.principal.userId : null,
  }, ctx.now);
  refreshWindow(ctx.tx, f.id, ctx.now);
  if (facts.window?.awaiting_since) ctx.tx.emit('whatsapp.replied', { familyId: f.id, awaitingSince: facts.window.awaiting_since });
  ctx.tx.enqueueJob(SEND_JOB, { messageId: id });
  await ctx.tx.commit();
  return { id, status: 'queued' as const };
}

/** رسالة من السيستم نفسه (تقرير التقدم مثلًا): بتعدي على نفس الحارس، ولو ممنوعة بتتسجل blocked بسببها. */
export async function queueSystemMessage(db: D1Database, tx: HandlerTx, familyId: string, options: PreparedSend[], now: Date): Promise<{ id: string; status: 'queued' | 'blocked'; block: SendBlock | null }> {
  const stored = await readStored(db);
  let chosen: PreparedSend | null = null, block: SendBlock | null = null, phone: string | null = null;
  for (const o of options) {
    const facts = await sendFacts(db, familyId, o, now);
    phone = facts.phone;
    if (!facts.block) { chosen = o; block = null; break; }
    block ??= facts.block;
  }
  const disabled = !stored?.api_token_ciphertext || !stored.sending_enabled;
  const pick = chosen ?? options[0]!;
  const status = chosen && !disabled ? 'queued' : 'blocked';
  const id = insertMessage(tx, {
    familyId, phone, direction: 'out', body: pick.body, templateId: pick.templateId, category: pick.category, sentVia: 'system', status,
    errorCode: status === 'blocked' ? (block ?? 'sending_disabled') : null, businessNumber: stored?.business_number ?? null, at: now.toISOString(),
  }, now);
  if (status === 'queued') {
    tx.assert(CONTACTABLE_FAMILY_SEND_SQL, [familyId]);
    refreshWindow(tx, familyId, now);
    tx.enqueueJob(SEND_JOB, { messageId: id });
  }
  return { id, status, block: status === 'blocked' ? block : null };
}

/** job الإرسال: رسالة واحدة. فشل مؤقت ← إعادة (لحد ٤ مرات)، فشل نهائي ← failed بكود. */
export async function runSend(job: JobRecord, ctx: HandlerCtx): Promise<JobBatchResult> {
  const id = (job.payload as { messageId?: unknown } | null)?.messageId;
  if (typeof id !== 'string') return { cursor: 'invalid', done: true };
  const m = await getMessage(ctx.env.DB, id);
  if (!m || m.status !== 'queued' || m.direction !== 'out') return { cursor: 'skipped', done: true };
  const finish = (status: 'sent' | 'failed' | 'blocked', code: string | null, ext: string | null = null): JobBatchResult => {
    ctx.tx.run(`UPDATE message_log SET status = ?2, error_code = ?3, external_id = COALESCE(?4, external_id), attempts = attempts + 1, updated_at = ?5 WHERE id = ?1 AND status = 'queued'`,
      [m.id, status, code, ext, ctx.now.toISOString()], { entity: 'message_log', entityId: m.id, action: 'send_result', after: { status, error_code: code } });
    if (m.family_id && status !== 'sent') refreshWindow(ctx.tx, m.family_id, ctx.now);
    return { cursor: status, done: true };
  };
  if (!m.family_id || !(await ctx.env.DB.prepare(CONTACTABLE_FAMILY_SEND_SQL).bind(m.family_id).first())) return finish('blocked', 'opt_out_or_closed');
  const conn = await storedClient(ctx.env);
  if (!conn || !conn.stored.sending_enabled) {
    if (job.attempts < 4) throw new Error('respond.io not connected');
    return finish('failed', 'not_connected');
  }
  const phone = m.phone_e164 ?? (await familySendContact(ctx.env.DB, m.family_id))?.phone_e164 ?? null;
  if (!phone) return finish('blocked', 'no_whatsapp');
  try {
    let r: { messageId: string | null };
    if (m.template_id) {
      const t = await getTemplate(ctx.env.DB, m.template_id);
      if (!t?.provider_name) return finish('failed', 'template_unlinked');
      r = await conn.client.sendMessage(phone, { type: 'whatsapp_template', name: t.provider_name, languageCode: t.language });
    } else {
      r = await conn.client.sendMessage(phone, { type: 'text', text: m.body ?? '' });
    }
    ctx.tx.assert("SELECT 1 FROM message_log WHERE id = ?1 AND status = 'queued'", [m.id]);
    return finish('sent', null, r.messageId);
  } catch (e) {
    if (e instanceof RespondioError) {
      if (e.retryable && job.attempts < 4) throw new Error('respond.io send failed: ' + e.code);
      return finish('failed', e.code === 'recipient_not_allowed' ? 'staging_recipient_not_allowed' : e.code); // منع قائمة سماح staging: نهائي بسبب واضح، بلا retry وبلا sent
    }
    throw e;
  }
}

// ===== القراءة =====
export async function inbox(ctx: Omit<Ctx, 'tx'>, q: Record<string, string | undefined>) {
  const s = scopeWhere(ctx.auth, 'f.assignee_id');
  const onlyAwaiting = q.view !== 'all';
  const { results } = await ctx.db.prepare(
    `SELECT w.family_id, f.parent_name, f.assignee_id, f.stage_key, f.contact_opt_out, w.awaiting_since, w.escalated_at, w.window_24h_until, w.window_72h_until,
       w.last_client_msg_at, w.last_out_at,
       (SELECT body FROM message_log m WHERE m.family_id = w.family_id AND m.deleted_at IS NULL ORDER BY m.at DESC LIMIT 1) AS last_body,
       (SELECT direction FROM message_log m WHERE m.family_id = w.family_id AND m.deleted_at IS NULL ORDER BY m.at DESC LIMIT 1) AS last_direction
     FROM whatsapp_windows w JOIN families f ON f.id = w.family_id
     WHERE f.deleted_at IS NULL AND f.anonymized_at IS NULL AND ${s.sql} ${onlyAwaiting ? 'AND w.awaiting_since IS NOT NULL' : ''}
     ORDER BY CASE WHEN w.awaiting_since IS NULL THEN 1 ELSE 0 END, COALESCE(w.window_24h_until, '9999') ASC, w.last_client_msg_at DESC
     LIMIT 100`,
  ).bind(...s.params).all<Record<string, unknown> & { awaiting_since: string | null }>();
  const cfg = await readConfigs(ctx.db, ['crm_sales.reply_sla_minutes', 'crm_sales.work_start_hour', 'crm_sales.work_end_hour']);
  return {
    sla_minutes: cfg['crm_sales.reply_sla_minutes'],
    items: results.map((r) => ({
      ...r,
      last_body: typeof r.last_body === 'string' ? r.last_body.slice(0, 160) : null,
      waiting_work_minutes: r.awaiting_since ? workingMinutesBetween(new Date(r.awaiting_since), ctx.now, cfg['crm_sales.work_start_hour'], cfg['crm_sales.work_end_hour']) : null,
    })),
  };
}

export async function thread(ctx: Omit<Ctx, 'tx'>, familyId: string) {
  const f = await getFamilyScoped(ctx.db, ctx.auth, familyId);
  const { results } = await ctx.db.prepare(
    `SELECT id, direction, message_type, body, template_id, category, sent_via, status, error_code, business_number, broadcast_id, at, by_user_id, ad_referral
     FROM (SELECT * FROM message_log WHERE family_id = ?1 AND deleted_at IS NULL ORDER BY at DESC LIMIT 100) ORDER BY at`,
  ).bind(f.id).all();
  const stored = await readStored(ctx.db);
  const text = await sendFacts(ctx.db, f.id, { kind: 'text', category: null }, ctx.now);
  const w = text.window;
  return {
    family: { id: f.id, updated_at: f.updated_at, parent_name: f.parent_name, stage_key: f.stage_key, contact_opt_out: f.contact_opt_out === 1, priority: f.priority, priority_suggested: f.priority_suggested, priority_suggested_reason: f.priority_suggested_reason },
    phone: canSeePhones(ctx.auth) ? text.phone : null,
    window: w ? { window_24h_until: w.window_24h_until, window_72h_until: w.window_72h_until, awaiting_since: w.awaiting_since, escalated_at: w.escalated_at } : null,
    window_open: text.open,
    sending_enabled: !!stored?.api_token_ciphertext && stored.sending_enabled === 1,
    text_block: text.block,
    text_block_label: text.block ? SEND_BLOCK_LABELS[text.block] : null,
    us_number: !!text.phone?.startsWith('+1'),
    messages: results,
  };
}

// ===== القوالب (الإعدادات) =====
const TEMPLATE_FIELDS = ['step_key', 'category', 'provider_name', 'language', 'body', 'active'];
function templateInput(input: Record<string, unknown>, partial: boolean) {
  if (Object.keys(input).some((k) => !TEMPLATE_FIELDS.includes(k) && k !== 'expected_updated_at')) invalid('unexpected fields', 'field_unknown');
  const out: Record<string, unknown> = {};
  const has = (k: string) => Object.prototype.hasOwnProperty.call(input, k);
  if (!partial || has('step_key')) {
    if (typeof input.step_key !== 'string' || !/^[a-z][a-z0-9_]{0,59}$/.test(input.step_key)) invalid('step_key: lowercase letters, digits, _', 'field_invalid_format', 'step_key');
    out.step_key = input.step_key;
  }
  if (!partial || has('category')) {
    if (!(TEMPLATE_CATEGORIES as readonly unknown[]).includes(input.category)) invalid('category: marketing / utility / service', 'field_invalid_format', 'category');
    out.category = input.category;
  }
  if (!partial || has('provider_name')) {
    const v = input.provider_name;
    if (v === undefined || v === null || v === '') out.provider_name = null;
    else if (typeof v !== 'string' || !/^[a-z0-9_]{1,120}$/.test(v)) invalid('provider_name: the WhatsApp template name (lowercase, digits, _)', 'field_invalid_format', 'provider_name');
    else out.provider_name = v;
  }
  if (!partial || has('language')) {
    const v = input.language ?? 'ar';
    if (typeof v !== 'string' || !/^[a-z]{2}(_[A-Z]{2})?$/.test(v)) invalid('language: like ar or en_US', 'field_invalid_format', 'language');
    out.language = v;
  }
  if (!partial || has('body')) out.body = normalizedText(input.body, 'body', 1024, true, 'multiline');
  if (has('active')) {
    if (typeof input.active !== 'boolean') invalid('active must be true/false', 'field_invalid_format', 'active');
    out.active = input.active ? 1 : 0;
  }
  return out;
}
export async function listTemplates(db: D1Database, all: boolean) {
  const { results } = await db.prepare(`SELECT id, step_key, category, provider_name, language, body, active, updated_at FROM message_templates WHERE deleted_at IS NULL ${all ? '' : 'AND active = 1'} ORDER BY step_key, language`).all();
  return { items: results };
}
export async function createTemplate(ctx: Ctx, input: Record<string, unknown>) {
  const v = templateInput(input, false);
  const id = ulid(), at = ctx.now.toISOString();
  ctx.tx.assert('SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM message_templates WHERE step_key = ?1 AND language = ?2 AND deleted_at IS NULL)', [v.step_key, v.language]);
  ctx.tx.run(
    `INSERT INTO message_templates (id, step_key, category, provider_name, language, body, active, created_at, created_by, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?8)`,
    [id, v.step_key, v.category, v.provider_name, v.language, v.body, v.active ?? 1, at, ctx.tx.actor],
    { entity: 'message_templates', entityId: id, action: 'create', after: { step_key: v.step_key, category: v.category, provider_name: v.provider_name, language: v.language } },
  );
  await ctx.tx.commit();
  return { id };
}
export async function updateTemplate(ctx: Ctx, id: string, input: Record<string, unknown>) {
  const old = await ctx.db.prepare('SELECT * FROM message_templates WHERE id = ?1 AND deleted_at IS NULL').bind(id).first<TemplateRow & { updated_at: string }>();
  if (!old) throw new ApiError('not_found', REASON_TEXT.not_found, 'not_found');
  requireExpectedUpdatedAt(input.expected_updated_at);
  const v = templateInput(input, true);
  const keys = Object.keys(v);
  if (!keys.length) invalid('nothing to change', 'field_required');
  ctx.tx.expect('message_templates', id, input.expected_updated_at as string);
  ctx.tx.run(`UPDATE message_templates SET ${keys.map((k, i) => `${k} = ?${i + 3}`).join(', ')}, updated_at = ?2 WHERE id = ?1`, [id, ctx.now.toISOString(), ...keys.map((k) => v[k])],
    { entity: 'message_templates', entityId: id, action: 'update', before: Object.fromEntries(keys.filter((k) => k !== 'body').map((k) => [k, (old as unknown as Record<string, unknown>)[k]])), after: Object.fromEntries(keys.filter((k) => k !== 'body').map((k) => [k, v[k]])) });
  await ctx.tx.commit();
  return { id };
}

// ===== «مستني رد» — فحص كل ٥ دقايق =====
export const replyOverdueScan: PeriodicHook = async (ctx) => {
  const db = ctx.env.DB;
  const cfg = await readConfigs(db, ['crm_sales.reply_sla_minutes', 'crm_sales.work_start_hour', 'crm_sales.work_end_hour']);
  const sla = cfg['crm_sales.reply_sla_minutes'], start = cfg['crm_sales.work_start_hour'], end = cfg['crm_sales.work_end_hour'];
  const { results } = await db.prepare(
    `SELECT w.family_id, w.awaiting_since FROM whatsapp_windows w JOIN families f ON f.id = w.family_id
     WHERE w.awaiting_since IS NOT NULL AND w.escalated_at IS NULL AND w.awaiting_since <= ?1
       AND f.deleted_at IS NULL AND f.anonymized_at IS NULL AND f.contact_opt_out = 0
     ORDER BY w.awaiting_since LIMIT ?2`,
  ).bind(new Date(ctx.now.getTime() - sla * 60_000).toISOString(), AWAITING_SCAN_LIMIT).all<{ family_id: string; awaiting_since: string }>();
  for (const r of results) {
    if (workingMinutesBetween(new Date(r.awaiting_since), ctx.now, start, end) < sla) continue;
    ctx.tx.assert('SELECT 1 FROM whatsapp_windows WHERE family_id = ?1 AND awaiting_since = ?2 AND escalated_at IS NULL', [r.family_id, r.awaiting_since]);
    ctx.tx.run('UPDATE whatsapp_windows SET escalated_at = ?2, updated_at = ?2 WHERE family_id = ?1', [r.family_id, ctx.now.toISOString()],
      { entity: 'whatsapp_windows', entityId: r.family_id, action: 'escalate', after: { awaiting_since: r.awaiting_since } });
    ctx.tx.emit('whatsapp.replyOverdue', { familyId: r.family_id, awaitingSince: r.awaiting_since });
  }
};

/** الرسالة دي ليها نص؟ (المساعد بيستخدمها). */
export const hasBody = (m: Pick<MessageRow, 'body'>) => !!m.body && m.body !== REDACTED;
export type { Env };
