// ربط respond.io من شاشة الإعدادات (قاعدة v2.3 — أحمد، ٢٩ نوفمبر ٢٠٢٦): التوكن ومفتاح توقيع الـ webhook بيتكتبوا مرة،
// بيتخزنوا مشفرين بس، ومبيرجعوش للواجهة تاني. المالك بس. الاختبار job بعد الطلب (مفيش اتصال جوه طلب المستخدم).
import { ApiError, type Authorization } from '../../contracts/api';
import type { ApiErrorReason } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import { stagingOutboundAllowed } from '../../integrations/outbound-guard';
import type { HandlerCtx, HandlerTx, JobBatchResult, JobRecord, Tx } from '../../contracts/module';
import type { Env } from '../../worker/env';
import { ulid } from '../../shared/ulid';
import { normalizePhone } from '../../shared/phone';
import { ACTIVE_USER_WITH_ROLE_SQL, getUserRef } from '../core/queries';
import { integrationKeyAvailable, openIntegrationValue, sealIntegrationValue } from '../../integrations/credential-crypto';
import { respondioClient, RespondioError, type Fetcher, type RespondioClient } from '../../integrations/respondio';
import { TEST_JOB } from './keys';

const ID = 'respondio', TABLE = 'respondio_credentials';
export interface StoredCredential {
  revision: string;
  api_token_ciphertext: string | null;
  webhook_key_ciphertext: string | null;
  channel_id: number | null;
  business_number: string | null;
  test_job_id: string | null;
  test_status: 'testing' | 'connected' | 'failed' | null;
  test_error: string | null;
  tested_at: string | null;
  last_webhook_at: string | null;
  last_webhook_rejected_at: string | null;
  lifecycle_sync: number;
  sending_enabled: number;
  updated_at: string;
}
export interface ConnCtx { db: D1Database; tx: Tx; auth: Authorization; now: Date }

export const readStored = (db: D1Database) => db.prepare(`SELECT * FROM ${TABLE} WHERE id = ?1`).bind(ID).first<StoredCredential>();

/** الـ fetch الوهمي للتيستات (بيتحقن من createConversationsModule). */
let injectedFetcher: Fetcher | undefined;
export function setRespondioFetcher(f: Fetcher | undefined) { injectedFetcher = f; }

async function owner(ctx: ConnCtx, write = false) {
  const p = ctx.auth.principal;
  if (ctx.auth.permission !== 'settings.manage' || ctx.auth.scope !== 'all' || p.kind !== 'user' || p.role !== 'owner') throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  const u = await getUserRef(ctx.db, p.userId);
  if (!u?.active || u.role !== 'owner') throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  if (write) ctx.tx.assert(ACTIVE_USER_WITH_ROLE_SQL, [p.userId, 'owner']);
  return p.userId;
}

function guardRevision(tx: HandlerTx, s: StoredCredential | null) {
  if (!s) tx.assert(`SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM ${TABLE} WHERE id = ?1)`, [ID]);
  else tx.assert(`SELECT 1 FROM ${TABLE} WHERE id = ?1 AND revision = ?2`, [ID, s.revision]);
}

export interface ConnectionView {
  configured: boolean;
  key_available: boolean;
  has_api_token: boolean;
  has_webhook_key: boolean;
  channel_id: number | null;
  business_number: string | null;
  test_status: 'not_tested' | 'testing' | 'connected' | 'failed';
  test_error: string | null;
  tested_at: string | null;
  last_webhook_at: string | null;
  last_webhook_rejected_at: string | null;
  sending_enabled: boolean;
  lifecycle_sync: boolean;
  webhook_path: string;
}

export function view(env: Env, s: StoredCredential | null): ConnectionView {
  return {
    configured: !!s?.api_token_ciphertext,
    key_available: integrationKeyAvailable(env),
    has_api_token: !!s?.api_token_ciphertext,
    has_webhook_key: !!s?.webhook_key_ciphertext,
    channel_id: s?.channel_id ?? null,
    business_number: s?.business_number ?? null,
    test_status: s?.test_status ?? 'not_tested',
    test_error: s?.test_error ?? null,
    tested_at: s?.tested_at ?? null,
    last_webhook_at: s?.last_webhook_at ?? null,
    last_webhook_rejected_at: s?.last_webhook_rejected_at ?? null,
    sending_enabled: s?.sending_enabled === 1,
    lifecycle_sync: s?.lifecycle_sync === 1,
    webhook_path: '/api/webhooks/respondio',
  };
}

export async function connectionStatus(ctx: ConnCtx, env: Env): Promise<ConnectionView> {
  await owner(ctx);
  return view(env, await readStored(ctx.db));
}

const ALLOWED = ['api_token', 'webhook_key', 'channel_id', 'business_number', 'sending_enabled', 'lifecycle_sync'];
const invalid = (m: string, reason: ApiErrorReason, field?: string): never => { throw new ApiError('validation', m, reason, field); };

export async function saveConnection(ctx: ConnCtx, env: Env, input: Record<string, unknown>): Promise<ConnectionView> {
  await owner(ctx, true);
  if (Object.keys(input).some((k) => !ALLOWED.includes(k))) invalid('unexpected fields', 'field_unknown');
  if (!integrationKeyAvailable(env)) throw new ApiError('conflict', 'encryption key unavailable on the server (INTEGRATION_ENC_KEY)', 'integration_not_configured');
  const old = await readStored(ctx.db);
  const revision = ulid(), at = ctx.now.toISOString();
  const secret = (v: unknown, field: string) => {
    if (v === undefined || v === null || v === '') return undefined;
    if (typeof v !== 'string' || v.trim().length < 8 || v.length > 4096 || /\s/.test(v.trim())) invalid(field + ' invalid', 'field_invalid_format', field);
    return (v as string).trim();
  };
  const token = secret(input.api_token, 'api_token');
  const hook = secret(input.webhook_key, 'webhook_key');
  if (!old?.api_token_ciphertext && !token) invalid('api_token required', 'field_required', 'api_token');
  let channel = old?.channel_id ?? null;
  if (input.channel_id !== undefined) {
    if (input.channel_id === null || input.channel_id === '') channel = null;
    else if (typeof input.channel_id === 'number' && Number.isSafeInteger(input.channel_id) && input.channel_id > 0) channel = input.channel_id;
    else invalid('channel_id must be a positive number', 'field_invalid_format', 'channel_id');
  }
  let number = old?.business_number ?? null;
  if (input.business_number !== undefined) {
    if (input.business_number === null || input.business_number === '') number = null;
    else { try { number = normalizePhone(input.business_number); } catch { invalid('business_number invalid', 'field_invalid_format', 'business_number'); } }
  }
  const flag = (v: unknown, prev: number | undefined, field: string) => {
    if (v === undefined) return prev ?? 0;
    if (typeof v !== 'boolean') invalid(field + ' must be true/false', 'field_invalid_format', field);
    return v ? 1 : 0;
  };
  const sending = flag(input.sending_enabled, old?.sending_enabled, 'sending_enabled');
  const lifecycle = flag(input.lifecycle_sync, old?.lifecycle_sync, 'lifecycle_sync');
  let tokenCipher = old?.api_token_ciphertext ?? null, hookCipher = old?.webhook_key_ciphertext ?? null;
  try {
    if (token) tokenCipher = await sealIntegrationValue(env, ID, 'api_token', token);
    if (hook) hookCipher = await sealIntegrationValue(env, ID, 'webhook_key', hook);
  } catch {
    throw new ApiError('internal', REASON_TEXT.respondio_connection_unavailable, 'respondio_connection_unavailable');
  }
  const credentialsChanged = !!token || !!hook;
  guardRevision(ctx.tx, old);
  const audit = { entity: TABLE, entityId: ID, action: old ? 'update' : 'connect', after: { api_token_replaced: !!token, webhook_key_replaced: !!hook, channel_id: channel, business_number_set: !!number, sending_enabled: sending === 1, lifecycle_sync: lifecycle === 1 } };
  if (old) {
    ctx.tx.run(
      `UPDATE ${TABLE} SET revision = ?2, api_token_ciphertext = ?3, webhook_key_ciphertext = ?4, channel_id = ?5, business_number = ?6, sending_enabled = ?7, lifecycle_sync = ?8,
         test_status = CASE WHEN ?9 = 1 THEN NULL ELSE test_status END, test_error = CASE WHEN ?9 = 1 THEN NULL ELSE test_error END, test_job_id = CASE WHEN ?9 = 1 THEN NULL ELSE test_job_id END,
         updated_by = ?10, updated_at = ?11 WHERE id = ?1`,
      [ID, revision, tokenCipher, hookCipher, channel, number, sending, lifecycle, credentialsChanged ? 1 : 0, ctx.tx.actor, at], audit,
    );
  } else {
    ctx.tx.run(
      `INSERT INTO ${TABLE} (id, revision, api_token_ciphertext, webhook_key_ciphertext, channel_id, business_number, sending_enabled, lifecycle_sync, updated_by, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
      [ID, revision, tokenCipher, hookCipher, channel, number, sending, lifecycle, ctx.tx.actor, at], audit,
    );
  }
  await ctx.tx.commit();
  return view(env, await readStored(ctx.db));
}

export async function disconnect(ctx: ConnCtx, env: Env): Promise<ConnectionView> {
  await owner(ctx, true);
  const old = await readStored(ctx.db);
  if (!old) return view(env, null);
  guardRevision(ctx.tx, old);
  ctx.tx.run(
    `UPDATE ${TABLE} SET revision = ?2, api_token_ciphertext = NULL, webhook_key_ciphertext = NULL, sending_enabled = 0, lifecycle_sync = 0, test_status = NULL, test_error = NULL, test_job_id = NULL, updated_by = ?3, updated_at = ?4 WHERE id = ?1`,
    [ID, ulid(), ctx.tx.actor, ctx.now.toISOString()],
    { entity: TABLE, entityId: ID, action: 'disconnect', after: { configured: false } },
  );
  await ctx.tx.commit();
  return view(env, await readStored(ctx.db));
}

export async function queueTest(ctx: ConnCtx, env: Env): Promise<ConnectionView> {
  await owner(ctx, true);
  const s = await readStored(ctx.db);
  if (!s?.api_token_ciphertext) throw new ApiError('conflict', 'save the API token first', 'integration_setup_incomplete');
  if (s.test_status === 'testing') return view(env, s);
  guardRevision(ctx.tx, s);
  const job = ctx.tx.enqueueJob(TEST_JOB, { revision: s.revision });
  ctx.tx.run(`UPDATE ${TABLE} SET test_job_id = ?2, test_status = 'testing', test_error = NULL, updated_at = ?3 WHERE id = ?1`, [ID, job, ctx.now.toISOString()],
    { entity: TABLE, entityId: ID, action: 'test_connection', after: { job } });
  await ctx.tx.commit();
  return view(env, await readStored(ctx.db));
}

// قائمة سماح واتساب على staging (قرار أحمد ٢:٣١ و٢:٣٣ ص، ٣ ديسمبر): staging بيبعت للرقمين دول بس.
// بيانات الاختبار فيها أرقام عشوائية ممكن تكون لناس حقيقيين، فأي رقم تاني بيتمنع نهائيًا بسبب واضح
// (بيترجّع للمسجل كـ staging_recipient_not_allowed) من غير إعادة محاولة ومن غير sent — نفس فكرة قائمة الإيميل.
export const STAGING_WHATSAPP_ALLOWLIST = ['+201043183391', '+201062040181'];

// Dot 15: الإرسال ومزامنة المرحلة الاتنين ورا القائمة — كتابة الـ lifecycle على رقم غريب = اتصال خارجي برضه.
export function stagingWhatsAppWrap(client: RespondioClient, list: readonly string[]): RespondioClient {
  return {
    ...client,
    async sendMessage(phone, message) {
      if (!list.includes(phone)) throw new RespondioError('recipient_not_allowed', false);
      return client.sendMessage(phone, message);
    },
    async updateLifecycle(phone, name) {
      if (!list.includes(phone)) throw new RespondioError('recipient_not_allowed', false);
      return client.updateLifecycle(phone, name);
    },
  };
}

const allowlistWrap = (client: RespondioClient): RespondioClient => stagingWhatsAppWrap(client, STAGING_WHATSAPP_ALLOWLIST);

/** client جاهز للإرسال (من job بس). null = مش مربوط أو المفتاح مش متاح. */
export async function storedClient(env: Env): Promise<{ client: RespondioClient; stored: StoredCredential } | null> {
  const s = await readStored(env.DB);
  if (!s?.api_token_ciphertext || !integrationKeyAvailable(env)) return null;
  let token: string;
  try { token = await openIntegrationValue(env, ID, 'api_token', s.api_token_ciphertext); } catch { return null; }
  if (env.APP_ENV === 'local' && !injectedFetcher) return null; // local/tests: مفيش اتصال حقيقي من غير fetch وهمي
  if (!stagingOutboundAllowed(env, !!injectedFetcher)) return null; // fail-closed خارج الإنتاج، مفيش WhatsApp حقيقي
  const client = respondioClient({ apiToken: token, channelId: s.channel_id }, injectedFetcher);
  return { client: env.APP_ENV === 'staging' ? allowlistWrap(client) : client, stored: s };
}

/** مفتاح توقيع الـ webhook (للـ guard). null = مفيش ربط ← كل webhook بيترفض. */
export async function webhookKey(env: Env): Promise<string | null> {
  const s = await readStored(env.DB);
  if (!s?.webhook_key_ciphertext || !integrationKeyAvailable(env)) return null;
  try { return await openIntegrationValue(env, ID, 'webhook_key', s.webhook_key_ciphertext); } catch { return null; }
}

export async function runTest(job: JobRecord, ctx: HandlerCtx): Promise<JobBatchResult> {
  const p = job.payload as { revision?: unknown } | null;
  const s = await readStored(ctx.env.DB);
  if (!s || s.revision !== p?.revision || s.test_job_id !== job.id) return { cursor: 'superseded', done: true };
  let status: 'connected' | 'failed' = 'failed', error: string | null = null;
  const c = await storedClient(ctx.env);
  if (!c) error = 'not_configured';
  else {
    try {
      const channels = await c.client.listChannels();
      if (s.channel_id && !channels.some((x) => x.id === s.channel_id)) error = 'channel_not_found';
      else status = 'connected';
    } catch (e) {
      error = e instanceof RespondioError ? e.code : 'network';
    }
  }
  ctx.tx.assert(`SELECT 1 FROM ${TABLE} WHERE id = ?1 AND revision = ?2 AND test_job_id = ?3`, [ID, s.revision, job.id]);
  ctx.tx.run(`UPDATE ${TABLE} SET test_status = ?2, test_error = ?3, tested_at = ?4, updated_at = ?4 WHERE id = ?1`, [ID, status, error, ctx.now.toISOString()],
    { entity: TABLE, entityId: ID, action: 'test_result', after: { status, error } });
  return { cursor: status, done: true };
}

/** بيتسجل وقت آخر webhook اتقبل/اترفض (بيظهر في شاشة الربط عشان المالك يتأكد إن respond.io واصل). */
export function markWebhook(tx: HandlerTx, ok: boolean, now: Date) {
  tx.run(`UPDATE ${TABLE} SET ${ok ? 'last_webhook_at' : 'last_webhook_rejected_at'} = ?2 WHERE id = ?1`, [ID, now.toISOString()],
    { entity: TABLE, entityId: ID, action: ok ? 'webhook_ok' : 'webhook_rejected' });
}
