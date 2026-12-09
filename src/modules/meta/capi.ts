// المرحلة ٣ (CLAUDE.md §١٠ ميتا): CAPI (مؤهل/تجربة محجوزة/تجربة حضرت/دفع) + الجماهير (المدفوعين للمشابه، الحاليين للاستبعاد).
// - الربط من شاشة الإعدادات (قاعدة v2.3): التوكن مشفر، write-only، للمالك بس، والاختبار job بعد الطلب.
// - الـ handlers بتكتب سطر في meta_events بس (queued) بمفتاح ثابت ← نفس الحدث لو اتعاد مبيتكتبش تاني.
// - الإرسال job بعد الطلب (Cron كل ٥ دقايق بيشغله): بيتأكد وقت الإرسال من opt-out والإخفاء والدمج، وبيشفر الرقم والإيميل وقتها.
// - فشل نهائي (أو ٥ محاولات) ← failed + مهمة تنبيه للإدارة (مرة في اليوم).
import { ApiError, type Authorization } from '../../contracts/api';
import type { ApiErrorReason } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import { productionOutboundOnly } from '../../integrations/outbound-guard';
import { suppressionMatchIdentities } from '../families/opt-out';
import type { EventHandler, HandlerCtx, HandlerTx, JobBatchResult, JobRecord, PeriodicHook, Tx } from '../../contracts/module';
import type { Env } from '../../worker/env';
import { ulid } from '../../shared/ulid';
import { sha256Hex } from '../../shared/crypto';
import { cairoToday } from '../../shared/time';
import { ACTIVE_USER_WITH_ROLE_SQL, getUserRef } from '../core/queries';
import { CANONICAL_FAMILY_SQL, FAMILY_AND_MERGED_SQL, mergePath } from '../families/queries';
import { systemAlertStatements } from '../../worker/alerts';
import { integrationKeyAvailable, openIntegrationValue, sealIntegrationValue } from '../../integrations/credential-crypto';
import {
  buildCapiEvent, CAPI_EVENT_KEYS, DEFAULT_CAPI_EVENT_NAMES, hashedIdentity, META_CAPI_DEFAULT_VERSION, metaCapiClient, MetaCapiError, validGraphVersion,
  type CapiEventKey, type Fetcher, type MetaCapiClient,
} from '../../integrations/meta-capi';
import { audienceFamiliesPage, audienceFamiliesCount, familyCapiFacts, type AudienceKey } from './queries';

export const CAPI_SEND_JOB = 'meta.capiSend';
export const CAPI_TEST_JOB = 'meta.capiTest';
export const AUDIENCE_SYNC_JOB = 'meta.audienceSync';
export const CAPI_BATCH = 50;
export const AUDIENCE_BATCH = 200;
export const REMOVE_BATCH = 200;
/** إزالة أكتر من العدد ده في تشغيل واحد ← وقف أمان «review_required» من غير أي إزالة (قرار بالأشد أمانًا، قابل للتعديل بموافقة أحمد). */
export const REMOVAL_SAFETY_MAX = 500;
/** وأكتر من نصف السجل بردو بيوقف — بس فوق حد أدنى صغير عشان الجمهور الصغير (٣ أعضاء كلهم opt-out) يفضل بيتنضف عادي. */
export const REMOVAL_SAFETY_MIN = 50;
export const AUDIENCE_REMOVE_JOB = 'meta.audienceRemove';
export const CAPI_MAX_ATTEMPTS = 5;
/** ميتا بترفض أحداث أقدم من ٧ أيام. */
export const CAPI_MAX_AGE_MS = 7 * 86_400_000;

const ID = 'meta_capi', TABLE = 'meta_capi_credentials';
export interface StoredCapi {
  revision: string; token_ciphertext: string | null; dataset_id: string | null; waba_id: string | null; graph_version: string; test_event_code: string | null;
  capi_enabled: number; ads_only: number; paid_audience_id: string | null; current_audience_id: string | null;
  test_job_id: string | null; test_status: 'testing' | 'connected' | 'failed' | null; test_error: string | null; tested_at: string | null; updated_at: string;
}
export interface CapiCtx { db: D1Database; tx: Tx; auth: Authorization; now: Date }
export const readCapi = (db: D1Database) => db.prepare(`SELECT * FROM ${TABLE} WHERE id = ?1`).bind(ID).first<StoredCapi>();

/** fetch وهمي للتيستات — local من غيره مفيش اتصال خالص. */
let injectedFetcher: Fetcher | undefined;
export function setMetaCapiFetcher(f: Fetcher | undefined) { injectedFetcher = f; }

const invalid = (m: string, reason: ApiErrorReason, field?: string): never => { throw new ApiError('validation', m, reason, field); };

async function owner(ctx: CapiCtx, write = false) {
  const p = ctx.auth.principal;
  if (ctx.auth.permission !== 'settings.manage' || ctx.auth.scope !== 'all' || p.kind !== 'user' || p.role !== 'owner') throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  const u = await getUserRef(ctx.db, p.userId);
  if (!u?.active || u.role !== 'owner') throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  if (write) ctx.tx.assert(ACTIVE_USER_WITH_ROLE_SQL, [p.userId, 'owner']);
}
function guardRevision(tx: HandlerTx, s: StoredCapi | null) {
  if (!s) tx.assert(`SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM ${TABLE} WHERE id = ?1)`, [ID]);
  else tx.assert(`SELECT 1 FROM ${TABLE} WHERE id = ?1 AND revision = ?2`, [ID, s.revision]);
}

// ===== الحالة (من غير أي قيمة سرية) =====
export interface CapiView {
  configured: boolean; key_available: boolean; has_token: boolean; dataset_id: string | null; waba_id: string | null; graph_version: string;
  test_event_code: string | null; capi_enabled: boolean; ads_only: boolean; paid_audience_id: string | null; current_audience_id: string | null;
  test_status: 'not_tested' | 'testing' | 'connected' | 'failed'; test_error: string | null; tested_at: string | null;
  events: { queued: number; sent: number; skipped: number; failed: number; last_sent_at: string | null };
  audiences: { key: AudienceKey; status: string; families_sent: number; started_at: string; finished_at: string | null; error: string | null }[];
}
async function view(env: Env, db: D1Database, s: StoredCapi | null): Promise<CapiView> {
  const counts = await db.prepare("SELECT status, COUNT(*) AS n, MAX(sent_at) AS last FROM meta_events WHERE deleted_at IS NULL GROUP BY status").all<{ status: string; n: number; last: string | null }>();
  const c = Object.fromEntries(counts.results.map((r) => [r.status, r.n]));
  const last = counts.results.find((r) => r.status === 'sent')?.last ?? null;
  const runs = await db.prepare(
    `SELECT audience_key AS key, status, families_sent, started_at, finished_at, error FROM meta_audience_runs r
     WHERE deleted_at IS NULL AND id = (SELECT id FROM meta_audience_runs x WHERE x.audience_key = r.audience_key AND x.deleted_at IS NULL ORDER BY started_at DESC, id DESC LIMIT 1)
     ORDER BY audience_key`,
  ).all<CapiView['audiences'][number]>();
  return {
    configured: !!(s?.token_ciphertext && s.dataset_id),
    key_available: integrationKeyAvailable(env),
    has_token: !!s?.token_ciphertext,
    dataset_id: s?.dataset_id ?? null, waba_id: s?.waba_id ?? null, graph_version: s?.graph_version ?? META_CAPI_DEFAULT_VERSION,
    test_event_code: s?.test_event_code ?? null,
    capi_enabled: s?.capi_enabled === 1, ads_only: s ? s.ads_only === 1 : true,
    paid_audience_id: s?.paid_audience_id ?? null, current_audience_id: s?.current_audience_id ?? null,
    test_status: s?.test_status ?? 'not_tested', test_error: s?.test_error ?? null, tested_at: s?.tested_at ?? null,
    events: { queued: c.queued ?? 0, sent: c.sent ?? 0, skipped: c.skipped ?? 0, failed: c.failed ?? 0, last_sent_at: last },
    audiences: runs.results,
  };
}
export async function capiStatus(ctx: CapiCtx, env: Env) { await owner(ctx); return view(env, ctx.db, await readCapi(ctx.db)); }

// ===== الحفظ =====
const ALLOWED = ['access_token', 'dataset_id', 'waba_id', 'graph_version', 'test_event_code', 'capi_enabled', 'ads_only', 'paid_audience_id', 'current_audience_id'];
const numericId = (v: unknown, field: string, prev: string | null): string | null => {
  if (v === undefined) return prev;
  if (v === null || v === '') return null;
  if (typeof v !== 'string' || !/^[0-9]{1,32}$/.test(v.trim())) return invalid(field + ' must be a numeric ID', 'field_invalid_format', field);
  return v.trim();
};
export async function saveCapi(ctx: CapiCtx, env: Env, input: Record<string, unknown>) {
  await owner(ctx, true);
  if (Object.keys(input).some((k) => !ALLOWED.includes(k))) invalid('unexpected fields', 'field_unknown');
  if (!integrationKeyAvailable(env)) throw new ApiError('conflict', 'encryption key unavailable on the server (INTEGRATION_ENC_KEY)', 'integration_not_configured');
  const old = await readCapi(ctx.db);
  let token: string | undefined;
  if (input.access_token !== undefined && input.access_token !== null && input.access_token !== '') {
    const t = input.access_token;
    if (typeof t !== 'string' || t.trim().length < 8 || t.length > 4096 || !/^[A-Za-z0-9._~+/-]+=*$/.test(t.trim())) invalid('access_token invalid', 'field_invalid_format', 'access_token');
    token = (t as string).trim();
  }
  if (!old?.token_ciphertext && !token) invalid('access_token required', 'field_required', 'access_token');
  const dataset = numericId(input.dataset_id, 'dataset_id', old?.dataset_id ?? null);
  if (!dataset) invalid('dataset_id required', 'field_required', 'dataset_id');
  const waba = numericId(input.waba_id, 'waba_id', old?.waba_id ?? null);
  const paidAud = numericId(input.paid_audience_id, 'paid_audience_id', old?.paid_audience_id ?? null);
  const curAud = numericId(input.current_audience_id, 'current_audience_id', old?.current_audience_id ?? null);
  if (paidAud && paidAud === curAud) invalid('the two audiences must be different', 'field_invalid_format', 'audiences');
  let version = old?.graph_version ?? META_CAPI_DEFAULT_VERSION;
  if (input.graph_version !== undefined) { if (!validGraphVersion(input.graph_version)) invalid('graph_version like v21.0', 'field_invalid_format', 'graph_version'); version = input.graph_version as string; }
  let code = old?.test_event_code ?? null;
  if (input.test_event_code !== undefined) {
    if (input.test_event_code === null || input.test_event_code === '') code = null;
    else if (typeof input.test_event_code === 'string' && /^[A-Za-z0-9_]{4,40}$/.test(input.test_event_code.trim())) code = input.test_event_code.trim();
    else invalid('test_event_code invalid', 'field_invalid_format', 'test_event_code');
  }
  const flag = (v: unknown, prev: number, f: string) => { if (v === undefined) return prev; if (typeof v !== 'boolean') invalid(f + ' must be true/false', 'field_invalid_format', f); return v ? 1 : 0; };
  const enabled = flag(input.capi_enabled, old?.capi_enabled ?? 0, 'capi_enabled');
  const adsOnly = flag(input.ads_only, old?.ads_only ?? 1, 'ads_only');
  const revision = ulid(), at = ctx.now.toISOString();
  let cipher = old?.token_ciphertext ?? null;
  try { if (token) cipher = await sealIntegrationValue(env, ID, 'token:' + revision, token); } catch { throw new ApiError('internal', REASON_TEXT.meta_connection_unavailable, 'meta_connection_unavailable'); }
  // التوكن متشفر بـ AAD فيه الـ revision ← لو مفيش توكن جديد لازم نعيد تشفير القديم بالـ revision الجديد.
  if (!token && old?.token_ciphertext) {
    try { cipher = await sealIntegrationValue(env, ID, 'token:' + revision, await openIntegrationValue(env, ID, 'token:' + old.revision, old.token_ciphertext)); }
    catch { throw new ApiError('internal', REASON_TEXT.meta_connection_unavailable, 'meta_connection_unavailable'); }
  }
  const credsChanged = !!token || dataset !== old?.dataset_id || version !== old?.graph_version;
  guardRevision(ctx.tx, old);
  const audit = { entity: TABLE, entityId: ID, action: old ? 'update' : 'connect', after: { token_replaced: !!token, dataset_id: dataset, waba_set: !!waba, graph_version: version, test_mode: !!code, capi_enabled: enabled === 1, ads_only: adsOnly === 1, paid_audience_set: !!paidAud, current_audience_set: !!curAud } };
  const params = [ID, revision, cipher, dataset, waba, version, code, enabled, adsOnly, paidAud, curAud, ctx.tx.actor, at, credsChanged ? 1 : 0];
  if (old) ctx.tx.run(
    `UPDATE ${TABLE} SET revision = ?2, token_ciphertext = ?3, dataset_id = ?4, waba_id = ?5, graph_version = ?6, test_event_code = ?7, capi_enabled = ?8, ads_only = ?9,
       paid_audience_id = ?10, current_audience_id = ?11, updated_by = ?12, updated_at = ?13,
       test_status = CASE WHEN ?14 = 1 THEN NULL ELSE test_status END, test_error = CASE WHEN ?14 = 1 THEN NULL ELSE test_error END, test_job_id = CASE WHEN ?14 = 1 THEN NULL ELSE test_job_id END
     WHERE id = ?1`, params, audit);
  else ctx.tx.run(
    `INSERT INTO ${TABLE} (id, revision, token_ciphertext, dataset_id, waba_id, graph_version, test_event_code, capi_enabled, ads_only, paid_audience_id, current_audience_id, updated_by, updated_at)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13 WHERE ?14 IN (0, 1)`, params, audit);
  await ctx.tx.commit();
  return view(env, ctx.db, await readCapi(ctx.db));
}

export async function disconnectCapi(ctx: CapiCtx, env: Env) {
  await owner(ctx, true);
  const old = await readCapi(ctx.db);
  if (!old) return view(env, ctx.db, null);
  guardRevision(ctx.tx, old);
  ctx.tx.run(`UPDATE ${TABLE} SET revision = ?2, token_ciphertext = NULL, capi_enabled = 0, test_status = NULL, test_error = NULL, test_job_id = NULL, updated_by = ?3, updated_at = ?4 WHERE id = ?1`,
    [ID, ulid(), ctx.tx.actor, ctx.now.toISOString()], { entity: TABLE, entityId: ID, action: 'disconnect', after: { configured: false } });
  await ctx.tx.commit();
  return view(env, ctx.db, await readCapi(ctx.db));
}

export async function queueCapiTest(ctx: CapiCtx, env: Env) {
  await owner(ctx, true);
  const s = await readCapi(ctx.db);
  if (!s?.token_ciphertext || !s.dataset_id) throw new ApiError('conflict', 'save the token and dataset first', 'integration_setup_incomplete');
  if (s.test_status === 'testing') return view(env, ctx.db, s);
  guardRevision(ctx.tx, s);
  const job = ctx.tx.enqueueJob(CAPI_TEST_JOB, { revision: s.revision });
  ctx.tx.run(`UPDATE ${TABLE} SET test_job_id = ?2, test_status = 'testing', test_error = NULL, updated_at = ?3 WHERE id = ?1`, [ID, job, ctx.now.toISOString()],
    { entity: TABLE, entityId: ID, action: 'test_connection', after: { job } });
  await ctx.tx.commit();
  return view(env, ctx.db, await readCapi(ctx.db));
}

/** إعادة إرسال الأحداث اللي فشلت (بعد تصليح التوكن مثلًا). الأقدم من ٧ أيام هتتخطى وقت الإرسال. */
export async function retryFailed(ctx: CapiCtx, env: Env) {
  await owner(ctx, true);
  const ex = await ctx.db.prepare("SELECT COUNT(*) AS n FROM meta_pending_removals WHERE status = 'retry_exhausted' AND completed_at IS NULL").first<{ n: number }>();
  if (ex?.n) { // إعادة تفعيل إزالات الخصوصية اللي استنفدت محاولاتها (بعد تصليح الربط): بتتحاول من جديد وميتا هي اللي بتأكد
    ctx.tx.run("UPDATE meta_pending_removals SET status = 'pending', attempts = 0, last_error = NULL WHERE status = 'retry_exhausted' AND completed_at IS NULL",
      [], { entity: 'meta_pending_removals', entityId: 'exhausted', action: 'rearm', after: { rows: ex.n } });
    ctx.tx.enqueueJob(AUDIENCE_REMOVE_JOB, { drain_pending: true });
  }
  const n = await ctx.db.prepare("SELECT COUNT(*) AS n FROM meta_events WHERE status = 'failed' AND deleted_at IS NULL").first<{ n: number }>();
  if (n?.n) {
    ctx.tx.run("UPDATE meta_events SET status = 'queued', attempts = 0, next_attempt_at = NULL, last_error = NULL, updated_at = ?1 WHERE status = 'failed' AND deleted_at IS NULL",
      [ctx.now.toISOString()], { entity: 'meta_events', entityId: 'failed', action: 'retry', after: { rows: n.n } });
    ctx.tx.enqueueJob(CAPI_SEND_JOB, {});
  }
  if (ex?.n || n?.n) await ctx.tx.commit();
  return view(env, ctx.db, await readCapi(ctx.db));
}

/** طلب مزامنة جمهور (المالك أو الإدارة من الشاشة) — الشغل نفسه job بدفعات. */
export async function queueAudienceSync(ctx: CapiCtx, env: Env, key: unknown) {
  await owner(ctx, true);
  if (key !== 'paid' && key !== 'current') invalid('audience must be paid or current', 'field_invalid_format', 'audience');
  const s = await readCapi(ctx.db);
  const audienceId = key === 'paid' ? s?.paid_audience_id : s?.current_audience_id;
  if (!s?.token_ciphertext || !audienceId) throw new ApiError('conflict', 'save the token and the audience ID first', 'integration_setup_incomplete');
  const running = await ctx.db.prepare("SELECT 1 FROM meta_audience_runs WHERE audience_key = ?1 AND status = 'running' AND deleted_at IS NULL").bind(key).first();
  if (running) throw new ApiError('conflict', 'a sync for this audience is already running', 'sync_already_running');
  enqueueAudience(ctx.tx, key as AudienceKey, audienceId, ctx.now);
  await ctx.tx.commit();
  return view(env, ctx.db, s);
}
function enqueueAudience(tx: HandlerTx, key: AudienceKey, audienceId: string, now: Date) {
  const runId = ulid(), at = now.toISOString();
  const session = 1 + Math.floor(Math.random() * 2 ** 40);
  const job = tx.enqueueJob(AUDIENCE_SYNC_JOB, { run_id: runId });
  tx.run(`INSERT INTO meta_audience_runs (id, audience_key, audience_id, job_id, session_id, status, started_at, created_at, created_by, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, 'running', ?6, ?6, ?7, ?6)`,
    [runId, key, audienceId, job, session, at, tx.actor], { entity: 'meta_audience_runs', entityId: runId, action: 'create', after: { audience_key: key } });
}

// ===== client جاهز (jobs بس) =====
export async function capiClient(env: Env, s: StoredCapi): Promise<MetaCapiClient | null> {
  if (!s.token_ciphertext || !s.dataset_id || !integrationKeyAvailable(env)) return null;
  if (env.APP_ENV === 'local' && !injectedFetcher) return null; // local/tests: مفيش اتصال حقيقي من غير fetch وهمي
  if (!productionOutboundOnly(env, !!injectedFetcher)) return null; // CAPI/audience إنتاج-بس: staging مقفول حتى مع السويتش (Dot 14)
  let token: string;
  try { token = await openIntegrationValue(env, ID, 'token:' + s.revision, s.token_ciphertext); } catch { return null; }
  try { return metaCapiClient({ accessToken: token, datasetId: s.dataset_id, graphVersion: s.graph_version }, injectedFetcher); } catch { return null; }
}

export async function runCapiTest(job: JobRecord, ctx: HandlerCtx): Promise<JobBatchResult> {
  const p = job.payload as { revision?: unknown } | null;
  const s = await readCapi(ctx.env.DB);
  if (!s || s.revision !== p?.revision || s.test_job_id !== job.id) return { cursor: 'superseded', done: true };
  let status: 'connected' | 'failed' = 'failed', error: string | null = null;
  const c = await capiClient(ctx.env, s);
  if (!c) error = 'not_configured';
  else { try { await c.testDataset(); status = 'connected'; } catch (e) { error = e instanceof MetaCapiError ? e.code : 'network'; } }
  ctx.tx.assert(`SELECT 1 FROM ${TABLE} WHERE id = ?1 AND revision = ?2 AND test_job_id = ?3`, [ID, s.revision, job.id]);
  ctx.tx.run(`UPDATE ${TABLE} SET test_status = ?2, test_error = ?3, tested_at = ?4, updated_at = ?4 WHERE id = ?1`, [ID, status, error, ctx.now.toISOString()],
    { entity: TABLE, entityId: ID, action: 'test_result', after: { status, error } });
  return { cursor: status, done: true };
}

// ===== الـ handlers: سطر queued بس، بمفتاح ثابت =====
async function queueEvent(ctx: HandlerCtx, familyId: string, key: CapiEventKey, sourceId: string, at: string, value: { minor: number; currency: string } | null) {
  const path = await mergePath(ctx.env.DB, familyId);
  const fam = path[path.length - 1]!;
  const idem = key + ':' + (key === 'paid' ? sourceId : fam);
  // التجربة والتأهيل مرة واحدة لكل أسرة (أول مرة بس — ده اللي ميتا محتاجاه للتحسين)، والدفع مرة لكل دفعة.
  const exists = await ctx.env.DB.prepare(
    `SELECT 1 FROM meta_events WHERE idempotency_key = ?1 OR (event_key = ?2 AND ?2 <> 'paid' AND family_id IN (SELECT value FROM json_each(?3)))`,
  ).bind(idem, key, JSON.stringify(path)).first();
  if (exists) return;
  // كارت اتمسح (من غير دمج) ← مفيش حاجة تتبعت. لو اتدمج بعد القراءة دي: الإرسال بيحسب الكارت النهائي وقتها.
  const live = await ctx.env.DB.prepare('SELECT 1 FROM families WHERE id = ?1 AND deleted_at IS NULL').bind(fam).first();
  if (!live) return;
  const id = ulid(), now = ctx.now.toISOString();
  ctx.tx.run(
    `INSERT INTO meta_events (id, family_id, event_key, source_id, idempotency_key, value_minor, currency, event_at, status, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'queued', ?9, ?10, ?9) ON CONFLICT (idempotency_key) DO NOTHING`,
    [id, fam, key, sourceId, idem, value?.minor ?? null, value?.currency ?? null, at, now, ctx.tx.actor],
    { entity: 'meta_events', entityId: id, action: 'create', after: { event_key: key, family_id: fam } },
  );
}
export const onQualified: EventHandler<'family.qualified'> = async (e, ctx) => queueEvent(ctx, e.payload.familyId, 'qualified', e.payload.familyId, e.at, null);
export const onTrialBooked: EventHandler<'trial.booked'> = async (e, ctx) => queueEvent(ctx, e.payload.familyId, 'trial_booked', e.payload.trialId, e.at, null);
export const onTrialAttended: EventHandler<'trial.attended'> = async (e, ctx) => queueEvent(ctx, e.payload.familyId, 'trial_attended', e.payload.trialId, e.at, null);
export const onPaymentRecorded: EventHandler<'payment.recorded'> = async (e, ctx) => {
  const { amountMinor, currency } = e.payload;
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || (currency !== 'USD' && currency !== 'EGP')) return;
  await queueEvent(ctx, e.payload.familyId, 'paid', e.payload.paymentId, e.at, { minor: amountMinor, currency });
};

/** دمج: سطور source بتتنقل للكارت النهائي (المفاتيح الثابتة بتفضل زي ما هي). */
export const onFamilyMerged: EventHandler<'family.merged'> = async (e, { env, tx, now }) => {
  const S = e.payload.sourceFamilyId;
  const inAudience = await env.DB.prepare('SELECT 1 FROM meta_audience_members WHERE family_id = ?1 AND removed_at IS NULL LIMIT 1').bind(S).first();
  if (inAudience) tx.enqueueJob(AUDIENCE_REMOVE_JOB, { family_id: S }); // كارت المصدر بقاش مستحق بعد الدمج
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM meta_events WHERE family_id = ?1').bind(S).first<{ n: number }>();
  if (!n?.n) return;
  const path = await mergePath(env.DB, S);
  const final = path[path.length - 1]!;
  if (final === S) return;
  tx.assert(CANONICAL_FAMILY_SQL, [final]);
  // لو الكارت النهائي عنده نفس حدث "مرة واحدة" (غير paid)، سطر المصدر المكرر مابينقلش حي — بيتعلّم محذوف عشان ميتكررش
  // (ترتيب معالجة outbox مش مضمون: qualified ممكن يتسجل عند النهائي قبل ما الدامج ينقل سطر المصدر).
  const iso = now.toISOString();
  tx.run(
    `UPDATE meta_events SET deleted_at = ?3, updated_at = ?3
     WHERE family_id = ?1 AND deleted_at IS NULL AND event_key <> 'paid'
       AND event_key IN (SELECT event_key FROM meta_events WHERE family_id = ?2 AND deleted_at IS NULL)`,
    [S, final, iso],
    { entity: 'meta_events', entityId: final, action: 'merge_dedupe', after: { source_family_id: S } });
  tx.run('UPDATE meta_events SET family_id = ?2, updated_at = ?3 WHERE family_id = ?1', [S, final, iso],
    { entity: 'meta_events', entityId: final, action: 'merge', after: { source_family_id: S, rows: n.n } });
};

/** إخفاء الهوية: مفيش عمود شخصي هنا، بس أي حدث لسه مستني مبيتبعتش. */
export const onFamilyAnonymized: EventHandler<'family.anonymized'> = async (e, { env, tx, now }) => {
  const id = e.payload.familyId;
  const ids = await mergedFamilyIds(env.DB, id);
  const q = await env.DB.prepare("SELECT COUNT(*) AS n FROM meta_events WHERE status = 'queued' AND family_id IN (SELECT value FROM json_each(?1))").bind(JSON.stringify(ids)).first<{ n: number }>();
  if (q?.n) tx.run("UPDATE meta_events SET status = 'skipped', skip_reason = 'family_anonymized', updated_at = ?2 WHERE status = 'queued' AND family_id IN (SELECT value FROM json_each(?1))",
    [JSON.stringify(ids), now.toISOString()], { entity: 'meta_events', entityId: id, action: 'anonymize', after: { rows: q.n } });
  const inAudience = await env.DB.prepare('SELECT 1 FROM meta_audience_members WHERE family_id IN (SELECT value FROM json_each(?1)) AND removed_at IS NULL LIMIT 1').bind(JSON.stringify(ids)).first();
  if (inAudience) tx.enqueueJob(AUDIENCE_REMOVE_JOB, { family_ids: ids }); // الأسرة وكل مصادرها المندمجة (M-1)
};
async function mergedFamilyIds(db: D1Database, id: string): Promise<string[]> {
  const r = await db.prepare(`SELECT id FROM families WHERE id IN ${FAMILY_AND_MERGED_SQL}`).bind(id).all<{ id: string }>();
  return [id, ...r.results.map((x) => x.id).filter((x) => x !== id)];
}

// ===== كل ٥ دقايق: لو فيه أحداث مستنية والربط شغال ← job إرسال (واحد بس في نفس الوقت) =====
/** تدقيق ٣٣ H1: مطابقة دورية — أي سجل إزالة معلق مفتوح من غير جوب إزالة شغال بيتجدول له استنزاف (سجل معلق عمره ما يستنى جوب مش جاي). */
export const pendingRemovalKick: PeriodicHook = async ({ env, tx }) => {
  const open = await env.DB.prepare("SELECT 1 FROM meta_pending_removals WHERE completed_at IS NULL AND status = 'pending' LIMIT 1").first();
  if (!open) return;
  const active = await env.DB.prepare("SELECT 1 FROM jobs WHERE type = ?1 AND status IN ('queued', 'running') AND deleted_at IS NULL LIMIT 1").bind(AUDIENCE_REMOVE_JOB).first();
  if (active) return;
  tx.enqueueJob(AUDIENCE_REMOVE_JOB, { drain_pending: true });
};
export const metaEvery5m: PeriodicHook = async (ctx) => { await pendingRemovalKick(ctx); await capiKick(ctx); };
export const capiKick: PeriodicHook = async ({ env, tx, now }) => {
  const s = await readCapi(env.DB);
  if (!s?.capi_enabled || !s.token_ciphertext || !s.dataset_id) return;
  const due = await env.DB.prepare("SELECT 1 FROM meta_events WHERE status = 'queued' AND deleted_at IS NULL AND (next_attempt_at IS NULL OR next_attempt_at <= ?1) LIMIT 1").bind(now.toISOString()).first();
  if (!due) return;
  const active = await env.DB.prepare("SELECT 1 FROM jobs WHERE type = ?1 AND status IN ('queued', 'running') AND deleted_at IS NULL LIMIT 1").bind(CAPI_SEND_JOB).first();
  if (active) return;
  tx.enqueueJob(CAPI_SEND_JOB, {});
};

/** الاسم اللي بيتبعت لميتا: من settings `meta.capi.event_names` لو صحيح، وإلا الافتراضي. */
export async function capiEventNames(db: D1Database): Promise<Record<CapiEventKey, string>> {
  const out = { ...DEFAULT_CAPI_EVENT_NAMES };
  const r = await db.prepare("SELECT value_json FROM settings WHERE key = 'meta.capi.event_names' AND deleted_at IS NULL").first<{ value_json: string }>();
  try {
    const v = r ? (JSON.parse(r.value_json) as Record<string, unknown>) : {};
    for (const k of CAPI_EVENT_KEYS) if (typeof v[k] === 'string' && /^[A-Za-z][A-Za-z0-9_]{1,49}$/.test(v[k] as string)) out[k] = v[k] as string;
  } catch { /* الافتراضي */ }
  return out;
}

interface QueuedRow { id: string; family_id: string; event_key: CapiEventKey; idempotency_key: string; value_minor: number | null; currency: string | null; event_at: string; attempts: number }
type SkipReason = 'opt_out' | 'family_anonymized' | 'family_closed' | 'not_from_ad' | 'no_identity' | 'too_old';

export async function runCapiSend(_job: JobRecord, ctx: HandlerCtx): Promise<JobBatchResult> {
  const { env, tx, now } = ctx, at = now.toISOString();
  const s = await readCapi(env.DB);
  if (!s?.capi_enabled) return { cursor: 'disabled', done: true };
  const client = await capiClient(env, s);
  if (!client) return { cursor: 'not_configured', done: true };
  const rows = (await env.DB.prepare(
    `SELECT id, family_id, event_key, idempotency_key, value_minor, currency, event_at, attempts FROM meta_events
     WHERE status = 'queued' AND deleted_at IS NULL AND (next_attempt_at IS NULL OR next_attempt_at <= ?1) ORDER BY id LIMIT ?2`,
  ).bind(at, CAPI_BATCH).all<QueuedRow>()).results;
  if (!rows.length) return { cursor: null, done: true };
  const names = await capiEventNames(env.DB);
  const skip = new Map<string, SkipReason>();
  const send: { row: QueuedRow; event: Record<string, unknown> }[] = [];
  for (const row of rows) {
    if (now.getTime() - Date.parse(row.event_at) > CAPI_MAX_AGE_MS) { skip.set(row.id, 'too_old'); continue; }
    const path = await mergePath(env.DB, row.family_id);
    const f = await familyCapiFacts(env.DB, path[path.length - 1]!);
    if (!f || f.closed) { skip.set(row.id, 'family_closed'); continue; }
    if (f.anonymized) { skip.set(row.id, 'family_anonymized'); continue; }
    if (f.optOut) { skip.set(row.id, 'opt_out'); continue; }
    if (s.ads_only === 1 && !f.fromAd) { skip.set(row.id, 'not_from_ad'); continue; }
    const ident = await hashedIdentity({ email: f.email, phoneE164: f.phone });
    if (!ident.em && !ident.ph && !f.ctwaClid) { skip.set(row.id, 'no_identity'); continue; }
    send.push({ row, event: buildCapiEvent({
      eventId: row.idempotency_key, eventName: names[row.event_key], eventTime: new Date(row.event_at),
      em: ident.em, ph: ident.ph, ctwaClid: f.ctwaClid, wabaId: s.waba_id,
      valueMinor: row.event_key === 'paid' ? row.value_minor : null, currency: row.event_key === 'paid' ? row.currency : null,
    }) });
  }
  for (const [id, reason] of skip) {
    tx.run("UPDATE meta_events SET status = 'skipped', skip_reason = ?2, updated_at = ?3 WHERE id = ?1 AND status = 'queued'", [id, reason, at],
      { entity: 'meta_events', entityId: id, action: 'skip', after: { reason } });
  }
  let failed = 0;
  if (send.length) {
    try {
      const r = await client.sendEvents(send.map((x) => x.event), s.test_event_code);
      for (const { row, event } of send) {
        tx.run("UPDATE meta_events SET status = 'sent', sent_at = ?2, sent_name = ?3, trace_id = ?4, test_mode = ?5, attempts = attempts + 1, last_error = NULL, updated_at = ?2 WHERE id = ?1 AND status = 'queued'",
          [row.id, at, event.event_name as string, r.traceId, s.test_event_code ? 1 : 0], { entity: 'meta_events', entityId: row.id, action: 'sent', after: { event_key: row.event_key, test_mode: !!s.test_event_code } });
      }
    } catch (e) {
      const err = e instanceof MetaCapiError ? e : new MetaCapiError('network', true);
      for (const { row } of send) {
        const attempts = row.attempts + 1;
        const final = !err.retryable || attempts >= CAPI_MAX_ATTEMPTS;
        if (final) failed++;
        const next = new Date(now.getTime() + 5 * 60_000 * 2 ** Math.min(attempts, 6)).toISOString();
        tx.run(`UPDATE meta_events SET status = ?2, attempts = ?3, last_error = ?4, next_attempt_at = ?5, updated_at = ?6 WHERE id = ?1 AND status = 'queued'`,
          [row.id, final ? 'failed' : 'queued', attempts, err.code.slice(0, 120), final ? null : next, at], { entity: 'meta_events', entityId: row.id, action: final ? 'failed' : 'retry_later', after: { error: err.code, attempts } });
      }
      if (failed) {
        // تنبيه للإدارة مرة في اليوم (best-effort خارج الـ batch — زي رفض الـ webhook).
        await env.DB.batch(systemAlertStatements(env.DB, {
          dedupeKey: 'meta_capi_failed:' + cairoToday(now),
          title: `إرسال التحويلات لميتا فشل (${err.code}) — راجع ربط ميتا CAPI في الإعدادات واضغط «إعادة إرسال الفاشل»`,
          actor: tx.actor, now,
        })).catch(() => console.error('meta capi alert failed'));
      }
      return { cursor: 'error:' + err.code, done: true, processed: rows.length };
    }
  }
  return { cursor: null, done: rows.length < CAPI_BATCH, processed: rows.length };
}

// ===== الجماهير =====
// تدقيق ٣٢ H2: الكبت بيتقيّم جوه قيد السجل نفسه (نفس المعاملة) — كبت كسب السباق قبل الـ commit
// بيحافظ على الـ tombstone (removed_at ميتمسحش أبدًا لمكبوت) وبيخلّي remove_error زي ما هو.
const SUPPRESSED_AT_COMMIT = "EXISTS(SELECT 1 FROM opt_out_suppression s WHERE s.channel = 'ads' AND s.lifted_at IS NULL AND s.identity_hash IN (SELECT value FROM json_each(?8)))";
// تدقيق ٣٣ H2: نفس الشرط على مسار الإدراج الأول كمان — عضو جديد اتكبت قبل الـ commit بيتسجل tombstone (removed_at مضبوط، من غير هاشات في الدفتر) والدليل في سجل الإزالة المعلق.
export const LEDGER_UPSERT_SQL = `INSERT INTO meta_audience_members (audience_id, member_hash, audience_key, em_hash, ph_hash, family_id, first_sent_at, last_sent_at, created_at, updated_at, removed_at)
  SELECT ?1, ?2, ?3, CASE WHEN ${SUPPRESSED_AT_COMMIT} THEN NULL ELSE ?4 END, CASE WHEN ${SUPPRESSED_AT_COMMIT} THEN NULL ELSE ?5 END, ?6, ?7, ?7, ?7, ?7, CASE WHEN ${SUPPRESSED_AT_COMMIT} THEN ?7 ELSE NULL END WHERE true
  ON CONFLICT (audience_id, member_hash) DO UPDATE SET last_sent_at = excluded.last_sent_at,
    removed_at = CASE WHEN ${SUPPRESSED_AT_COMMIT} THEN meta_audience_members.removed_at ELSE NULL END,
    remove_error = CASE WHEN ${SUPPRESSED_AT_COMMIT} THEN meta_audience_members.remove_error ELSE NULL END,
    em_hash = excluded.em_hash, ph_hash = excluded.ph_hash, updated_at = excluded.updated_at`;
// ولو الكبت كسب: شغل إزالة دائم بدليل الرفع (audience_id + الهاشات المرفوعة) بيتسجل في نفس المعاملة.
export const PENDING_IF_SUPPRESSED_SQL = `INSERT INTO meta_pending_removals (id, audience_id, member_hash, em_hash, ph_hash, reason, created_at)
  SELECT ?9, ?1, ?2, ?4, ?5, 'upload_race_lost', ?7 WHERE ${SUPPRESSED_AT_COMMIT}
  ON CONFLICT (audience_id, member_hash) WHERE completed_at IS NULL DO UPDATE SET status = 'pending', attempts = 0, last_error = NULL, em_hash = COALESCE(excluded.em_hash, meta_pending_removals.em_hash), ph_hash = COALESCE(excluded.ph_hash, meta_pending_removals.ph_hash) WHERE meta_pending_removals.status = 'retry_exhausted'`;
// families_sent = العائلات المقيدة فعلًا في دفتر الجولة بعد فلترة الكبت (مش بالضرورة اللي اترفعت — صفحة مفلترة بالكامل بتقيد أقل).
interface RunRow { id: string; audience_key: AudienceKey; audience_id: string; job_id: string; session_id: number; status: string; families_sent: number; removed_count?: number; preflight_active_count?: number | null; started_at: string }
/** دفعة: ٢٠٠ أسرة بالترتيب (cursor = آخر id + رقم الدفعة). أول دفعة بتبدأ session الاستبدال، والأخيرة بتقفله. */
export async function runAudienceSync(job: JobRecord, ctx: HandlerCtx): Promise<JobBatchResult> {
  const { env, tx, now } = ctx, at = now.toISOString();
  const runId = (job.payload as { run_id?: unknown } | null)?.run_id;
  const run = typeof runId === 'string' ? await env.DB.prepare('SELECT * FROM meta_audience_runs WHERE id = ?1').bind(runId).first<RunRow>() : null;
  if (!run || run.job_id !== job.id || run.status !== 'running') return { cursor: 'superseded', done: true };
  const finish = (status: 'done' | 'failed' | 'empty' | 'superseded', sent: number, error: string | null, removed = 0): JobBatchResult => {
    tx.run(`UPDATE meta_audience_runs SET status = ?2, families_sent = ?3, error = ?4, removed_count = ?6, finished_at = ?5, updated_at = ?5 WHERE id = ?1 AND status = 'running'`,
      [run.id, status, sent, error, at, removed], { entity: 'meta_audience_runs', entityId: run.id, action: status, after: { families_sent: sent, removed_count: removed, error } });
    return { cursor: status, done: true };
  };
  const s = await readCapi(env.DB);
  const current = run.audience_key === 'paid' ? s?.paid_audience_id : s?.current_audience_id;
  if (!s || current !== run.audience_id) return finish('superseded', run.families_sent, null);
  if (s.paid_audience_id && s.current_audience_id && s.paid_audience_id === s.current_audience_id) // نفس الـ id لجمهورين = خطأ إعداد: السجل مبيفرقش بينهم (S6c)
    return finish('failed', run.families_sent, 'audience_id_conflict');
  const client = await capiClient(env, s);
  if (!client) return finish('failed', run.families_sent, 'not_configured');
  const cursor0 = job.cursor ?? '1:';
  // فحص وقت الإرسال (مراجعة 28 H1): كارتان غير مدمجين بيشاركوا هوية — أعلام الكارت لوحدها مبتمنعش إعادة رفع
  // شخص اتمنع إعلانيًا من كارت تاني. سجل الكبت (ببحثه المزدوج: تطبيع قديم + جديد) هو المرجع.
  const readSuppressedAds = async () => new Set(
    (await env.DB.prepare("SELECT identity_hash FROM opt_out_suppression WHERE channel = 'ads' AND lifted_at IS NULL").all<{ identity_hash: string }>()).results.map((r) => r.identity_hash),
  );
  const adsSuppressed = async (set: Set<string>, email: string | null, phone: string | null): Promise<boolean> => {
    if (!set.size) return false;
    const ids = await suppressionMatchIdentities({ email, phones: [phone] });
    return ids.some((i) => set.has(i.hash));
  };
  const suppressedAdsHashes = await readSuppressedAds();
  // مرحلة الإزالة: بعد آخر صفحة استحقاق، أي عضو في السجل last_sent_at أقدم من بداية التشغيل ده بيتشال من ميتا (opt-out/تخفي/قفل بيفضلوا مستهدَفين لولاه).
  if (cursor0.startsWith('rem:')) {
    const afterHash = cursor0.slice(4);
    const ledgerNow = (await env.DB.prepare('SELECT COUNT(*) AS n FROM meta_audience_members WHERE audience_id = ?1 AND removed_at IS NULL').bind(run.audience_id).first<{ n: number }>())?.n ?? 0; // المقام: الأعضاء النشطين بس (H3)
    const ledgerTotal = run.preflight_active_count ?? ledgerNow; // R1-02/H-02: المقام مربوط بلقطة الفحص المبكر (قبل أي إدخال) — صفوف التشغيل الجديدة مبتخففش نسبة الإزالة
    const pendingTotal = (await env.DB.prepare('SELECT COUNT(*) AS n FROM meta_audience_members WHERE audience_id = ?1 AND removed_at IS NULL AND last_sent_at < ?2').bind(run.audience_id, run.started_at).first<{ n: number }>())?.n ?? 0;
    if (pendingTotal > REMOVAL_SAFETY_MAX || (pendingTotal > REMOVAL_SAFETY_MIN && pendingTotal * 2 > ledgerTotal)) { // وقف أمان ضد مسح الجمهور كله بغلطة
      const infra = tx as typeof tx & { addInfra?: (...stmts: D1PreparedStatement[]) => void };
      infra.addInfra?.(...systemAlertStatements(env.DB, {
        dedupeKey: 'meta_audience_review_required:' + run.id,
        title: `مزامنة جمهور ميتا (${run.audience_key}) وقفت عند وقف الأمان: ${pendingTotal} إزالة من أصل ${ledgerTotal} عضو في السجل — مراجعة المالك مطلوبة قبل أي حذف`,
        actor: tx.actor, now,
      }));
      return finish('failed', run.families_sent, 'review_required', run.removed_count ?? 0);
    }
    const pageRows = await env.DB.prepare(
      `SELECT member_hash, em_hash, ph_hash FROM meta_audience_members WHERE audience_id = ?1 AND removed_at IS NULL AND last_sent_at < ?2 AND member_hash > ?3 ORDER BY member_hash LIMIT ?4`,
    ).bind(run.audience_id, run.started_at, afterHash, REMOVE_BATCH + 1).all<{ member_hash: string; em_hash: string | null; ph_hash: string | null }>();
    const rem = (pageRows.results ?? []).slice(0, REMOVE_BATCH), remLast = (pageRows.results ?? []).length <= REMOVE_BATCH;
    if (!rem.length) {
      const sent0 = run.families_sent;
      return finish(sent0 === 0 ? 'empty' : 'done', sent0, null, run.removed_count ?? 0);
    }
    try {
      await client.removeAudienceBatch(run.audience_id, rem.map((m) => [m.em_hash ?? '', m.ph_hash ?? ''])); // exactAck في العميل بيضمن التطابق أو يرمي invalid_response
    } catch (e) {
      const err = e instanceof MetaCapiError ? e : new MetaCapiError('network', true);
      if (err.retryable && job.attempts < 3) throw new Error('meta audience remove failed: ' + err.code);
      return finish('failed', run.families_sent, err.code, run.removed_count ?? 0);
    }
    for (const m of rem) tx.run('UPDATE meta_audience_members SET removed_at = ?3, em_hash = NULL, ph_hash = NULL, updated_at = ?3 WHERE audience_id = ?1 AND member_hash = ?2 AND removed_at IS NULL',
      [run.audience_id, m.member_hash, at], { entity: 'meta_audience_members', entityId: run.audience_id + ':' + m.member_hash, action: 'removed' }); // الـ hashes بتتمسح بعد تأكيد الإزالة (H2 — tombstone بس)
    const removed = (run.removed_count ?? 0) + rem.length;
    if (!remLast) {
      tx.run('UPDATE meta_audience_runs SET removed_count = ?2, updated_at = ?3 WHERE id = ?1 AND status = ?4', [run.id, removed, at, 'running'],
        { entity: 'meta_audience_runs', entityId: run.id, action: 'progress', after: { removed_count: removed } });
      return { cursor: 'rem:' + rem[rem.length - 1]!.member_hash, done: false, processed: rem.length };
    }
    return finish(run.families_sent === 0 ? 'empty' : 'done', run.families_sent, null, removed);
  }
  const [seqRaw, after] = cursor0.split(/:(.*)/s) as [string, string];
  const seq = Number(seqRaw) || 1;
  if (seq === 1) { // فحص مبكر دقيق قبل أي نداء لميتا (H3 + مراجعة R1): الإزالة المحتملة = أعضاء السجل النشطين اللي هاشهم مش في مجموعة المستحقين الحالية — فرق مجموعات مش فرق عدّات، فالاستحقاق الجديد مبيغطيش الإيقاف والأسر بلاقنوات بتتحسب صح
    const activeRows = await env.DB.prepare('SELECT member_hash FROM meta_audience_members WHERE audience_id = ?1 AND removed_at IS NULL').bind(run.audience_id).all<{ member_hash: string }>();
    const actives = [...new Set((activeRows.results ?? []).map((r) => r.member_hash))]; // R1-01: ازدواج صريح — الـ PK بيمنعه، والـ Set بيقفل الحساب على الهويات مش الصفوف
    const activeLedger = actives.length;
    if (activeLedger) {
      const eligibleHashes = new Set<string>();
      let cur = '';
      for (;;) {
        const p = await audienceFamiliesPage(env.DB, run.audience_key, cur, AUDIENCE_BATCH + 1);
        const b = p.slice(0, AUDIENCE_BATCH);
        for (const f of b) {
          if (await adsSuppressed(suppressedAdsHashes, f.email, f.phone)) continue; // نفس شرط الإرسال: هوية مكبوتة مش مستحقة (اللقطة بتتقري من جديد مع كل استدعاء جوب)
          const h = await hashedIdentity({ email: f.email, phoneE164: f.phone });
          if (h.em || h.ph) eligibleHashes.add(await sha256Hex((h.em ?? '') + ':' + (h.ph ?? ''))); // نفس صيغة سطر السجل بالظبط
        }
        if (p.length <= AUDIENCE_BATCH || !b.length) break;
        cur = b[b.length - 1]!.family_id;
      }
      const potential = actives.filter((h) => !eligibleHashes.has(h)).length;
      if (potential > REMOVAL_SAFETY_MAX || (potential > REMOVAL_SAFETY_MIN && potential * 2 > activeLedger)) {
      const infra = tx as typeof tx & { addInfra?: (...stmts: D1PreparedStatement[]) => void };
      infra.addInfra?.(...systemAlertStatements(env.DB, {
        dedupeKey: 'meta_audience_review_required:' + run.id,
        title: `مزامنة جمهور ميتا (${run.audience_key}) وقفت قبل الإرسال: حتى ${potential} إزالة محتملة من أصل ${activeLedger} عضو نشط — مراجعة المالك مطلوبة`,
        actor: tx.actor, now,
      }));
      return finish('failed', 0, 'review_required', 0);
      }
    }
    tx.run(`UPDATE meta_audience_runs SET preflight_active_count = ?2, updated_at = ?3 WHERE id = ?1 AND status = 'running'`, [run.id, activeLedger, at],
      { entity: 'meta_audience_runs', entityId: run.id, action: 'progress', after: { preflight_active_count: activeLedger } }); // اللقطة اللي بتربط مرحلة الإزالة بالفحص المعتمد (R1-02)
  }
  const page = await audienceFamiliesPage(env.DB, run.audience_key, after ?? '', AUDIENCE_BATCH + 1);
  const batch = page.slice(0, AUDIENCE_BATCH), last = page.length <= AUDIENCE_BATCH;
  const rows: { em: string; ph: string; familyId: string; email: string | null; phone: string | null }[] = [];
  for (const f of batch) {
    if (await adsSuppressed(suppressedAdsHashes, f.email, f.phone)) continue; // هوية مكبوتة إعلانيًا (من كارت تاني مشارك) مبتترفعش مهما كانت أعلام الكارت ده
    const h = await hashedIdentity({ email: f.email, phoneE164: f.phone });
    if (h.em || h.ph) rows.push({ em: h.em ?? '', ph: h.ph ?? '', familyId: f.family_id, email: f.email, phone: f.phone }); // الأسرة من غير أي قناة اتصال مبتبوصش محاذاة السجل (H1)
  }
  if (seq === 1 && rows.length === 0 && last) { // ميتا مبتقبلش استبدال بقائمة فاضية: منعملش usersreplace، وبنكمل لمرحلة الإزالة عشان اللي بقاش مستحق يتشال.
    const pending = (await env.DB.prepare('SELECT 1 FROM meta_audience_members WHERE audience_id = ?1 AND removed_at IS NULL AND last_sent_at < ?2 LIMIT 1').bind(run.audience_id, run.started_at).first());
    if (!pending) return finish('empty', 0, null, 0);
    return { cursor: 'rem:', done: false, processed: 0 };
  }
  // تدقيق ٣١ (High LIKELY): سجل الكبت بيتقري تاني قبل الإرسال مباشرة — لقطة بداية الجولة ممكن تفوتها إزالة اتسجلت أثناء الصفحات
  // audit-29 م٨: الإنهاء والتسلسل بيتحسبوا من النداءات الفعلية بس — لو مفيش أي صف مستحق بعد الصفحة دي، الصفحة دي هي الأخيرة (last=true)،
  // والصفحة اللي مبعتتش حاجة مبتزودش التسلسل.
  let finalBatch = last;
  const sendRows: typeof rows = [];
  if (rows.length) {
    const fresh = await readSuppressedAds();
    for (const r of rows) if (!(await adsSuppressed(fresh, r.email, r.phone))) sendRows.push(r);
  }
  if (!finalBatch && sendRows.length) {
    let cur = batch[batch.length - 1]!.family_id, more = false;
    const lookSup = await readSuppressedAds(); // سجل الكبت بيتقري من جديد (مش لقطة بداية الجولة) عشان كبت اتسجل أثناء الصفحة ميطلعش last غلط
    for (let guard = 0; !more && guard < 5000; guard++) {
      const p = await audienceFamiliesPage(env.DB, run.audience_key, cur, AUDIENCE_BATCH + 1);
      const b = p.slice(0, AUDIENCE_BATCH);
      for (const f of b) {
        if (await adsSuppressed(lookSup, f.email, f.phone)) continue;
        const h = await hashedIdentity({ email: f.email, phoneE164: f.phone });
        if (h.em || h.ph) { more = true; break; }
      }
      if (more || p.length <= AUDIENCE_BATCH || !b.length) break;
      cur = b[b.length - 1]!.family_id;
    }
    if (!more) finalBatch = true;
  }
  let ledgerRows = sendRows;
  try {
    if (sendRows.length) { // usersreplace بصفوف فاضية ممنوع حتى في آخر صفحة (ذيل من غير قنوات اتصال) — جلسة ميتا بتنقضي والسجل هو المرجع
      const total = seq === 1 ? await audienceFamiliesCount(env.DB, run.audience_key) : run.families_sent + sendRows.length;
      await client.replaceAudienceBatch(run.audience_id, sendRows.map((r) => [r.em, r.ph]), { id: run.session_id, seq, last: finalBatch, estimatedTotal: Math.max(total, 1) }); // exactAck بيضمن التطابق أو يرمي — مفيش تسجيل جزئي
      // ونافذة الشبكة نفسها بتتقفل: كبت اتسجل أثناء الرفع ← العضو ميتسجلش نشط (removed_at ميتمسحش) وإزالة تعويضية بتتجدول بالدليل
      const after = await readSuppressedAds();
      const late: typeof sendRows = [];
      ledgerRows = [];
      for (const r of sendRows) (await adsSuppressed(after, r.email, r.phone) ? late : ledgerRows).push(r);
      if (late.length) {
        const mhs: string[] = [];
        for (const r of late) {
          const mh = await sha256Hex(r.em + ':' + r.ph);
          mhs.push(mh);
          // تدقيق ٣٢ H1: دليل الرفع (الجمهور + الهاشات) بيتخزن دائم في نفس المعاملة — عامل الإزالة بيشتغل حتى لو مفيش صف سجل يتسترجع منه (أول رفع / tombstone)
          tx.run("INSERT INTO meta_pending_removals (id, audience_id, member_hash, em_hash, ph_hash, reason, created_at) VALUES (?1, ?2, ?3, ?4, ?5, 'suppression_race', ?6) ON CONFLICT (audience_id, member_hash) WHERE completed_at IS NULL DO UPDATE SET status = 'pending', attempts = 0, last_error = NULL, em_hash = COALESCE(excluded.em_hash, meta_pending_removals.em_hash), ph_hash = COALESCE(excluded.ph_hash, meta_pending_removals.ph_hash) WHERE meta_pending_removals.status = 'retry_exhausted'",
            [ulid(), run.audience_id, mh, r.em || null, r.ph || null, at], { entity: 'meta_pending_removals', entityId: run.audience_id, action: 'pending_removal' });
        }
        tx.enqueueJob(AUDIENCE_REMOVE_JOB, { member_hashes: mhs }); // تعويض مجدول: الإزالة بتستنزف السجل المعلق والدفتر معًا
      }
    }
  } catch (e) {
    const err = e instanceof MetaCapiError ? e : new MetaCapiError('network', true);
    if (err.retryable && job.attempts < 3) throw new Error('meta audience sync failed: ' + err.code);
    return finish('failed', run.families_sent, err.code);
  }
  const sent = run.families_sent + ledgerRows.length;
  for (const r of ledgerRows) {
    const mh = await sha256Hex(r.em + ':' + r.ph);
    const identityHashes = JSON.stringify((await suppressionMatchIdentities({ email: r.email, phones: [r.phone] })).map((i) => i.hash));
    // الـ hash المشترك بين أسرتين (نفس الإيميل+التليفون) بيفضل مملوك لأول أسرة — مبيتحولش (قرار بالأشد أمانًا، قابل للعكس بموافقة أحمد).
    // H2: القيد نفسه بيفحص الكبت عند التنفيذ — مفيش مسح removed_at لمكبوت مهما كانت اللقطة قديمة.
    tx.run(LEDGER_UPSERT_SQL, [run.audience_id, mh, run.audience_key, r.em || null, r.ph || null, r.familyId, at, identityHashes],
      { entity: 'meta_audience_members', entityId: run.audience_id + ':' + mh, action: 'ledger_upsert' });
    tx.run(PENDING_IF_SUPPRESSED_SQL, [run.audience_id, mh, run.audience_key, r.em || null, r.ph || null, r.familyId, at, identityHashes, ulid()],
      { entity: 'meta_pending_removals', entityId: run.audience_id, action: 'pending_removal' });
  }
  if (ledgerRows.length) tx.enqueueJob(AUDIENCE_REMOVE_JOB, { drain_pending: true }); // تدقيق ٣٣ H1: فرع الكبت وقت الـ commit بيعمل سجل معلق بشرط في SQL — الجوب بيصحى كل دفعة والمطابقة الدورية بتغطي الباقي
  if (finalBatch) {
    tx.run('UPDATE meta_audience_runs SET families_sent = ?2, updated_at = ?3 WHERE id = ?1 AND status = ?4', [run.id, sent, at, 'running'],
      { entity: 'meta_audience_runs', entityId: run.id, action: 'progress', after: { families_sent: sent } });
    return { cursor: 'rem:', done: false, processed: batch.length };
  }
  tx.run('UPDATE meta_audience_runs SET families_sent = ?2, updated_at = ?3 WHERE id = ?1 AND status = ?4', [run.id, sent, at, 'running'],
    { entity: 'meta_audience_runs', entityId: run.id, action: 'progress', after: { families_sent: sent } });
  return { cursor: (sendRows.length ? seq + 1 : seq) + ':' + batch[batch.length - 1]!.family_id, done: false, processed: batch.length };
}

/** إزالة فورية لأسرة واحدة من كل الجماهير المتظبطة (opt-out/تخفي/دمج) — مش مستنية مزامنة الأسبوع. */
export async function runAudienceRemove(job: JobRecord, ctx: HandlerCtx): Promise<JobBatchResult> {
  const { env, tx, now } = ctx, at = now.toISOString();
  const payload = job.payload as { family_id?: unknown; family_ids?: unknown; member_hash?: unknown; member_hashes?: unknown; remove_attempt?: unknown; drain_pending?: unknown } | null;
  const drainPending = payload?.drain_pending === true;
  const familyIds = Array.isArray(payload?.family_ids) ? (payload!.family_ids as unknown[]).filter((x): x is string => typeof x === 'string') : typeof payload?.family_id === 'string' ? [payload.family_id] : [];
  const memberHash = typeof payload?.member_hash === 'string' ? payload.member_hash : null; // S2b: الـ hash المشترك بيتشال لو أي أسرة بتستخدمه عملت opt-out (الأشد أمانًا)
  const memberHashes = Array.isArray(payload?.member_hashes) ? (payload!.member_hashes as unknown[]).filter((x): x is string => typeof x === 'string') : []; // إعادة محاولة جمهور مسموم: الهاشات اللي فضلت من الجولة اللي فاتت
  const attempt = typeof payload?.remove_attempt === 'number' && Number.isSafeInteger(payload.remove_attempt) ? payload.remove_attempt : 0;
  if (!familyIds.length && !memberHash && !memberHashes.length && !drainPending) return { cursor: 'done', done: true };
  const members = await env.DB.prepare('SELECT audience_id, member_hash, em_hash, ph_hash FROM meta_audience_members WHERE removed_at IS NULL AND (family_id IN (SELECT value FROM json_each(?1)) OR member_hash = ?2 OR member_hash IN (SELECT value FROM json_each(?3)))').bind(JSON.stringify(familyIds), memberHash ?? '', JSON.stringify(memberHashes))
    .all<{ audience_id: string; member_hash: string; em_hash: string | null; ph_hash: string | null }>(); // المصادر المندمجة كمان (M-1)
  // تدقيق ٣٢ H1: سجل الإزالات المعلقة بيتستنزف مهما كانت حالة الدفتر — الدليل محفوظ فيه (الجمهور + الهاشات المرفوعة)
  // تدقيق ٣٣ (b): ترتيب ثابت وحد ٥٠٠ — لو الدفعة كاملة بنجدول جوب استنزاف تاني بعد الجولة دي.
  const PENDING_PAGE = 500;
  const pendingRows = (await env.DB.prepare("SELECT id, audience_id, member_hash, em_hash, ph_hash, attempts FROM meta_pending_removals WHERE completed_at IS NULL AND status = 'pending' ORDER BY created_at, id LIMIT ?1").bind(PENDING_PAGE).all<{ id: string; audience_id: string; member_hash: string; em_hash: string | null; ph_hash: string | null; attempts: number }>()).results;
  // تدقيق ٣٣ (a): عملية إزالة واحدة لكل (جمهور، عضو) — لو الدفتر النشط بيطابق، سجل الإزالة المعلق بيتربط بنفس العملية وبيتقفل معاها (مش بيتساب مفتوح).
  interface Entry { audience_id: string; member_hash: string; em_hash: string | null; ph_hash: string | null; pendings: { id: string; attempts: number; audience_id: string; member_hash: string }[] }
  const entries = new Map<string, Entry>();
  for (const m of members.results ?? []) entries.set(m.audience_id + ':' + m.member_hash, { ...m, pendings: [] });
  for (const p of pendingRows) {
    const k = p.audience_id + ':' + p.member_hash, e = entries.get(k);
    if (e) { e.pendings.push({ id: p.id, attempts: p.attempts, audience_id: p.audience_id, member_hash: p.member_hash }); e.em_hash = p.em_hash ?? e.em_hash; e.ph_hash = p.ph_hash ?? e.ph_hash; } // الدليل المحفوظ في السجل المعلق أولى من هاشات فاضية في الدفتر النشط
    else entries.set(k, { audience_id: p.audience_id, member_hash: p.member_hash, em_hash: p.em_hash, ph_hash: p.ph_hash, pendings: [{ id: p.id, attempts: p.attempts, audience_id: p.audience_id, member_hash: p.member_hash }] });
  }
  const all = [...entries.values()];
  const list = all.filter((m) => m.em_hash || m.ph_hash); // طلب إزالة بدون أي هاش مش بيتبعت ومش بيتعلّم تأكيد
  for (const m of all) if (!m.em_hash && !m.ph_hash) {
    tx.run('UPDATE meta_audience_members SET remove_error = ?3, updated_at = ?4 WHERE audience_id = ?1 AND member_hash = ?2 AND removed_at IS NULL',
      [m.audience_id, m.member_hash, 'no_identity_evidence', at], { entity: 'meta_audience_members', entityId: m.audience_id + ':' + m.member_hash, action: 'remove_failed' });
  }
  if (!list.length) return { cursor: 'done', done: true };
  const s = await readCapi(env.DB);
  const client = s ? await capiClient(env, s) : null;
  if (!client) { // مفيش ربط (أو staging): الأعضاء بيفضلوا نشطين بـ hashesهم والمزامنة الأسبوعية هتلحقهم — والمالك بيتنبه (S5c)
    const infra = tx as typeof tx & { addInfra?: (...stmts: D1PreparedStatement[]) => void };
    infra.addInfra?.(...systemAlertStatements(env.DB, {
      dedupeKey: 'meta_audience_remove_blocked:' + (drainPending ? 'drain:' + at.slice(0, 10) : job.id),
      title: `طلب إزالة خصوصية من جمهور ميتا اتأجل: مفيش ربط شغال و ${list.length} عضو لسه نشطين ببياناتهم المشفرة — المزامنة هتلحقهم بعد الربط`,
      actor: tx.actor, now,
    }));
    return { cursor: 'done', done: true };
  }
  // مراجعة جزء ٢٦ N1: حد استسلام ٣ محاولات والسجل بيتقفل بتنبيه مالك واحد (dedupe على رقم الصف) — بيتطبق على كل فشل (نهائي أو معاد جدولته).
  const gaveUp: { id: string; audience_id: string; member_hash: string; code: string }[] = [];
  const failPending = (p: { id: string; attempts: number; audience_id: string; member_hash: string }, code: string): void => {
    // استنفاد المحاولات ≠ اكتمال الإزالة: الصف بيفضل مفتوح (completed_at فاضي) بحالة retry_exhausted وهاشاته محفوظة لحد تأكيد من ميتا أو إعادة تفعيل من المالك.
    // التحديث مشروط بقيمة المحاولات اللي اتقرت: معالجة متداخلة ببيانات قديمة مبتزودش العدّاد ولا تقفل الصف من غير تنبيه.
    tx.run("UPDATE meta_pending_removals SET attempts = attempts + 1, last_error = ?2, status = CASE WHEN attempts + 1 >= 3 THEN 'retry_exhausted' ELSE status END WHERE id = ?1 AND status = 'pending' AND completed_at IS NULL AND attempts = ?3",
      [p.id, code, p.attempts], { entity: 'meta_pending_removals', entityId: p.id, action: 'remove_failed' });
    if (p.attempts + 1 >= 3) gaveUp.push({ id: p.id, audience_id: p.audience_id, member_hash: p.member_hash, code }); // التنبيه بعد الحلقة: واحد لكل صف، أو ملخص واحد لو كتير
  };
  const byAudience = new Map<string, typeof list>();
  for (const m of list) byAudience.set(m.audience_id, [...(byAudience.get(m.audience_id) ?? []), m]); // S6: الإزالة لجمهور السطر نفسه حتى لو الإعدادات اتغيرت — طلب الخصوصية ميتأجلش
  const deferred: { code: string; hashes: string[] } = { code: '', hashes: [] }; // جمهور مسموم ميحبسش الباقي: نجاحات الجماهير السليمة بتتسجل، والمسموم بيتعاد بجوب جديد بعدّاد (مراجعة جزء ١٥)
  for (const [audId, list] of byAudience) {
    try {
      await client.removeAudienceBatch(audId, list.map((m) => [m.em_hash ?? '', m.ph_hash ?? ''])); // exactAck في العميل بيضمن التطابق أو يرمي invalid_response
    } catch (e) {
      const err = e instanceof MetaCapiError ? e : new MetaCapiError('network', true);
      if (err.retryable && attempt < 3) {
        deferred.code = deferred.code || err.code; deferred.hashes.push(...list.map((m) => m.member_hash)); // إعادة مجدولة بالدليل محفوظ
        for (const m of list) for (const p of m.pendings) failPending(p, err.code); // تدقيق ٣٣ (c): المحاولة المعاد جدولتها بتتعدّ برضه (قبل كده كانت بتتخطى)
        continue;
      }
      for (const m of list) {
        tx.run('UPDATE meta_audience_members SET remove_error = ?3, updated_at = ?4 WHERE audience_id = ?1 AND member_hash = ?2 AND removed_at IS NULL',
          [audId, m.member_hash, err.code, at], { entity: 'meta_audience_members', entityId: audId + ':' + m.member_hash, action: 'remove_failed' });
        for (const p of m.pendings) failPending(p, err.code);
      }
      const infra = tx as typeof tx & { addInfra?: (...stmts: D1PreparedStatement[]) => void };
      infra.addInfra?.(...systemAlertStatements(env.DB, { // S8c: فشل نهائي في إزالة خصوصية = تنبيه مالك
        dedupeKey: 'meta_audience_remove_failed:' + job.id + ':' + audId,
        title: `فشل نهائي في إزالة ${list.length} عضو من جمهور ميتا (${err.code}) — الأعضاء لسه نشطين وتدخل المالك مطلوب`,
        actor: tx.actor, now,
      }));
      continue;
    }
    for (const m of list) {
      tx.run('UPDATE meta_audience_members SET removed_at = ?3, em_hash = NULL, ph_hash = NULL, updated_at = ?3 WHERE audience_id = ?1 AND member_hash = ?2 AND removed_at IS NULL',
        [audId, m.member_hash, at], { entity: 'meta_audience_members', entityId: audId + ':' + m.member_hash, action: 'removed' });
      for (const p of m.pendings) tx.run("UPDATE meta_pending_removals SET completed_at = ?2, status = 'confirmed_removed', em_hash = NULL, ph_hash = NULL WHERE id = ?1 AND completed_at IS NULL",
        [p.id, at], { entity: 'meta_pending_removals', entityId: p.id, action: 'removed' });
    }
  }
  if (gaveUp.length) { // تنبيه مالك لا بيتقفل تلقائيًا: الصف مفتوح بحالة retry_exhausted وهاشاته محفوظة لحد تأكيد ميتا
    const infra = tx as typeof tx & { addInfra?: (...stmts: D1PreparedStatement[]) => void };
    const how = 'للإعادة: المالك يضغط «إعادة إرسال الفاشل» في إعدادات ميتا (POST /meta/capi/retry)';
    if (gaveUp.length <= 5) for (const g of gaveUp) infra.addInfra?.(...systemAlertStatements(env.DB, {
      dedupeKey: 'meta_pending_remove_gave_up:' + g.id,
      title: `إزالة خصوصية معلقة من جمهور ميتا ${g.audience_id} فشلت بعد ٣ محاولات (${g.code}) ولسه مش مؤكدة — العضو (${g.member_hash.slice(0, 12)}) لسه ممكن يكون عند ميتا. ${how}`,
      actor: tx.actor, now,
    }));
    else infra.addInfra?.(...systemAlertStatements(env.DB, {
      dedupeKey: 'meta_pending_remove_gave_up_batch:' + at.slice(0, 13),
      title: `${gaveUp.length} إزالة خصوصية معلقة من جماهير ميتا فشلت بعد ٣ محاولات (آخر خطأ ${gaveUp[0]!.code}) ولسه مش مؤكدة. ${how}`,
      actor: tx.actor, now,
    }));
  }
  if (pendingRows.length >= PENDING_PAGE) tx.enqueueJob(AUDIENCE_REMOVE_JOB, { drain_pending: true }); // (b) فيه تكملة: الدفعة كاملة
  if (deferred.hashes.length) tx.enqueueJob(AUDIENCE_REMOVE_JOB, { member_hashes: deferred.hashes, remove_attempt: attempt + 1 }); // المسموم بس اللي بيتعاد — نجاحات الجولة دي محفوظة
  return { cursor: 'done', done: true };
}

/** opt-out (من أي طريق: البوابة/الإيميل/المالك) ← إزالة فورية من جماهير ميتا. */
export const onOptOutAudience: EventHandler<'family.optOutRequested' | 'family.updated'> = async (event, ctx) => {
  const id = event.payload.familyId;
  if (event.name === 'family.updated') {
    const fields = ((event.payload as { fields?: unknown[] }).fields ?? []) as string[];
    if (!fields.includes('contact_opt_out') && !fields.includes('ads_opt_out')) return;
    const f = await ctx.env.DB.prepare('SELECT contact_opt_out, ads_opt_out FROM families WHERE id = ?1').bind(id).first<{ contact_opt_out: number; ads_opt_out: number }>();
    const opted = (fields.includes('contact_opt_out') && f?.contact_opt_out === 1) || (fields.includes('ads_opt_out') && f?.ads_opt_out === 1);
    if (!opted) return;
  }
  const fam = await ctx.env.DB.prepare(`SELECT f.email, (SELECT c.phone_e164 FROM family_contacts c WHERE c.family_id = f.id AND c.deleted_at IS NULL AND c.phone_e164 IS NOT NULL ORDER BY c.is_primary DESC, c.created_at, c.id LIMIT 1) AS phone FROM families f WHERE f.id = ?1`).bind(id)
    .first<{ email: string | null; phone: string | null }>();
  const h: { em: string | null; ph: string | null } = fam ? await hashedIdentity({ email: fam.email, phoneE164: fam.phone }) : { em: null, ph: null };
  const mh = h.em || h.ph ? await sha256Hex((h.em ?? '') + ':' + (h.ph ?? '')) : null;
  const has = await ctx.env.DB.prepare('SELECT 1 FROM meta_audience_members WHERE removed_at IS NULL AND (family_id = ?1 OR member_hash = ?2) LIMIT 1').bind(id, mh ?? '').first();
  if (has) ctx.tx.enqueueJob(AUDIENCE_REMOVE_JOB, { family_id: id, member_hash: mh }); // S2b: لو الـ hash مشترك بين أسرتين، opt-out أي واحدة بيشيله (الأشد أمانًا، والمزامنة الجاية ترجعه لو التانية مستحقة)
};

/** Cron اليومي: مزامنة أسبوعية تلقائية (يوم الاتنين بتوقيت القاهرة) لأي جمهور متظبط. */
export async function audienceWeekly(ctx: HandlerCtx & { today: string }) {
  if (new Date(ctx.today + 'T12:00:00Z').getUTCDay() !== 1) return;
  const s = await readCapi(ctx.env.DB);
  if (!s?.token_ciphertext) return;
  for (const key of ['paid', 'current'] as const) {
    const id = key === 'paid' ? s.paid_audience_id : s.current_audience_id;
    if (!id) continue;
    const running = await ctx.env.DB.prepare("SELECT 1 FROM meta_audience_runs WHERE audience_key = ?1 AND (status = 'running' OR started_at >= ?2) AND deleted_at IS NULL").bind(key, ctx.today).first();
    if (!running) enqueueAudience(ctx.tx, key, id, ctx.now);
  }
}
