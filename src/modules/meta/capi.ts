// المرحلة ٣ (CLAUDE.md §١٠ ميتا): CAPI (مؤهل/تجربة محجوزة/تجربة حضرت/دفع) + الجماهير (المدفوعين للمشابه، الحاليين للاستبعاد).
// - الربط من شاشة الإعدادات (قاعدة v2.3): التوكن مشفر، write-only، للمالك بس، والاختبار job بعد الطلب.
// - الـ handlers بتكتب سطر في meta_events بس (queued) بمفتاح ثابت ← نفس الحدث لو اتعاد مبيتكتبش تاني.
// - الإرسال job بعد الطلب (Cron كل ٥ دقايق بيشغله): بيتأكد وقت الإرسال من opt-out والإخفاء والدمج، وبيشفر الرقم والإيميل وقتها.
// - فشل نهائي (أو ٥ محاولات) ← failed + مهمة تنبيه للإدارة (مرة في اليوم).
import { ApiError, type Authorization } from '../../contracts/api';
import { stagingOutboundAllowed } from '../../integrations/outbound-guard';
import type { EventHandler, HandlerCtx, HandlerTx, JobBatchResult, JobRecord, PeriodicHook, Tx } from '../../contracts/module';
import type { Env } from '../../worker/env';
import { ulid } from '../../shared/ulid';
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

const invalid = (m: string): never => { throw new ApiError('validation', m); };

async function owner(ctx: CapiCtx, write = false) {
  const p = ctx.auth.principal;
  if (ctx.auth.permission !== 'settings.manage' || ctx.auth.scope !== 'all' || p.kind !== 'user' || p.role !== 'owner') throw new ApiError('forbidden', 'owner required');
  const u = await getUserRef(ctx.db, p.userId);
  if (!u?.active || u.role !== 'owner') throw new ApiError('forbidden', 'owner required');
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
  if (typeof v !== 'string' || !/^[0-9]{1,32}$/.test(v.trim())) return invalid(field + ' must be a numeric ID');
  return v.trim();
};
export async function saveCapi(ctx: CapiCtx, env: Env, input: Record<string, unknown>) {
  await owner(ctx, true);
  if (Object.keys(input).some((k) => !ALLOWED.includes(k))) invalid('unexpected fields');
  if (!integrationKeyAvailable(env)) throw new ApiError('conflict', 'encryption key unavailable on the server (INTEGRATION_ENC_KEY)');
  const old = await readCapi(ctx.db);
  let token: string | undefined;
  if (input.access_token !== undefined && input.access_token !== null && input.access_token !== '') {
    const t = input.access_token;
    if (typeof t !== 'string' || t.trim().length < 8 || t.length > 4096 || !/^[A-Za-z0-9._~+/-]+=*$/.test(t.trim())) invalid('access_token invalid');
    token = (t as string).trim();
  }
  if (!old?.token_ciphertext && !token) invalid('access_token required');
  const dataset = numericId(input.dataset_id, 'dataset_id', old?.dataset_id ?? null);
  if (!dataset) invalid('dataset_id required');
  const waba = numericId(input.waba_id, 'waba_id', old?.waba_id ?? null);
  const paidAud = numericId(input.paid_audience_id, 'paid_audience_id', old?.paid_audience_id ?? null);
  const curAud = numericId(input.current_audience_id, 'current_audience_id', old?.current_audience_id ?? null);
  if (paidAud && paidAud === curAud) invalid('the two audiences must be different');
  let version = old?.graph_version ?? META_CAPI_DEFAULT_VERSION;
  if (input.graph_version !== undefined) { if (!validGraphVersion(input.graph_version)) invalid('graph_version like v21.0'); version = input.graph_version as string; }
  let code = old?.test_event_code ?? null;
  if (input.test_event_code !== undefined) {
    if (input.test_event_code === null || input.test_event_code === '') code = null;
    else if (typeof input.test_event_code === 'string' && /^[A-Za-z0-9_]{4,40}$/.test(input.test_event_code.trim())) code = input.test_event_code.trim();
    else invalid('test_event_code invalid');
  }
  const flag = (v: unknown, prev: number, f: string) => { if (v === undefined) return prev; if (typeof v !== 'boolean') invalid(f + ' must be true/false'); return v ? 1 : 0; };
  const enabled = flag(input.capi_enabled, old?.capi_enabled ?? 0, 'capi_enabled');
  const adsOnly = flag(input.ads_only, old?.ads_only ?? 1, 'ads_only');
  const revision = ulid(), at = ctx.now.toISOString();
  let cipher = old?.token_ciphertext ?? null;
  try { if (token) cipher = await sealIntegrationValue(env, ID, 'token:' + revision, token); } catch { throw new ApiError('internal', 'meta connection unavailable'); }
  // التوكن متشفر بـ AAD فيه الـ revision ← لو مفيش توكن جديد لازم نعيد تشفير القديم بالـ revision الجديد.
  if (!token && old?.token_ciphertext) {
    try { cipher = await sealIntegrationValue(env, ID, 'token:' + revision, await openIntegrationValue(env, ID, 'token:' + old.revision, old.token_ciphertext)); }
    catch { throw new ApiError('internal', 'meta connection unavailable'); }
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
  if (!s?.token_ciphertext || !s.dataset_id) throw new ApiError('conflict', 'save the token and dataset first');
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
  const n = await ctx.db.prepare("SELECT COUNT(*) AS n FROM meta_events WHERE status = 'failed' AND deleted_at IS NULL").first<{ n: number }>();
  if (n?.n) {
    ctx.tx.run("UPDATE meta_events SET status = 'queued', attempts = 0, next_attempt_at = NULL, last_error = NULL, updated_at = ?1 WHERE status = 'failed' AND deleted_at IS NULL",
      [ctx.now.toISOString()], { entity: 'meta_events', entityId: 'failed', action: 'retry', after: { rows: n.n } });
    ctx.tx.enqueueJob(CAPI_SEND_JOB, {});
    await ctx.tx.commit();
  }
  return view(env, ctx.db, await readCapi(ctx.db));
}

/** طلب مزامنة جمهور (المالك أو الإدارة من الشاشة) — الشغل نفسه job بدفعات. */
export async function queueAudienceSync(ctx: CapiCtx, env: Env, key: unknown) {
  await owner(ctx, true);
  if (key !== 'paid' && key !== 'current') invalid('audience must be paid or current');
  const s = await readCapi(ctx.db);
  const audienceId = key === 'paid' ? s?.paid_audience_id : s?.current_audience_id;
  if (!s?.token_ciphertext || !audienceId) throw new ApiError('conflict', 'save the token and the audience ID first');
  const running = await ctx.db.prepare("SELECT 1 FROM meta_audience_runs WHERE audience_key = ?1 AND status = 'running' AND deleted_at IS NULL").bind(key).first();
  if (running) throw new ApiError('conflict', 'a sync for this audience is already running');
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
  if (!stagingOutboundAllowed(env)) return null; // staging: fail-closed، مفيش CAPI/audience حقيقي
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
  if (!q?.n) return;
  tx.run("UPDATE meta_events SET status = 'skipped', skip_reason = 'family_anonymized', updated_at = ?2 WHERE status = 'queued' AND family_id IN (SELECT value FROM json_each(?1))",
    [JSON.stringify(ids), now.toISOString()], { entity: 'meta_events', entityId: id, action: 'anonymize', after: { rows: q.n } });
};
async function mergedFamilyIds(db: D1Database, id: string): Promise<string[]> {
  const r = await db.prepare(`SELECT id FROM families WHERE id IN ${FAMILY_AND_MERGED_SQL}`).bind(id).all<{ id: string }>();
  return [id, ...r.results.map((x) => x.id).filter((x) => x !== id)];
}

// ===== كل ٥ دقايق: لو فيه أحداث مستنية والربط شغال ← job إرسال (واحد بس في نفس الوقت) =====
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
interface RunRow { id: string; audience_key: AudienceKey; audience_id: string; job_id: string; session_id: number; status: string; families_sent: number }
/** دفعة: ٢٠٠ أسرة بالترتيب (cursor = آخر id + رقم الدفعة). أول دفعة بتبدأ session الاستبدال، والأخيرة بتقفله. */
export async function runAudienceSync(job: JobRecord, ctx: HandlerCtx): Promise<JobBatchResult> {
  const { env, tx, now } = ctx, at = now.toISOString();
  const runId = (job.payload as { run_id?: unknown } | null)?.run_id;
  const run = typeof runId === 'string' ? await env.DB.prepare('SELECT * FROM meta_audience_runs WHERE id = ?1').bind(runId).first<RunRow>() : null;
  if (!run || run.job_id !== job.id || run.status !== 'running') return { cursor: 'superseded', done: true };
  const finish = (status: 'done' | 'failed' | 'empty' | 'superseded', sent: number, error: string | null): JobBatchResult => {
    tx.run(`UPDATE meta_audience_runs SET status = ?2, families_sent = ?3, error = ?4, finished_at = ?5, updated_at = ?5 WHERE id = ?1 AND status = 'running'`,
      [run.id, status, sent, error, at], { entity: 'meta_audience_runs', entityId: run.id, action: status, after: { families_sent: sent, error } });
    return { cursor: status, done: true };
  };
  const s = await readCapi(env.DB);
  const current = run.audience_key === 'paid' ? s?.paid_audience_id : s?.current_audience_id;
  if (!s || current !== run.audience_id) return finish('superseded', run.families_sent, null);
  const client = await capiClient(env, s);
  if (!client) return finish('failed', run.families_sent, 'not_configured');
  const [seqRaw, after] = (job.cursor ?? '1:').split(/:(.*)/s) as [string, string];
  const seq = Number(seqRaw) || 1;
  const page = await audienceFamiliesPage(env.DB, run.audience_key, after ?? '', AUDIENCE_BATCH + 1);
  const batch = page.slice(0, AUDIENCE_BATCH), last = page.length <= AUDIENCE_BATCH;
  const rows: [string, string][] = [];
  for (const f of batch) {
    const h = await hashedIdentity({ email: f.email, phoneE164: f.phone });
    if (h.em || h.ph) rows.push([h.em ?? '', h.ph ?? '']);
  }
  if (seq === 1 && rows.length === 0 && last) return finish('empty', 0, null); // ميتا مبتقبلش استبدال بقائمة فاضية — الجمهور بيفضل زي ما هو.
  try {
    if (rows.length || last) {
      const total = seq === 1 ? await audienceFamiliesCount(env.DB, run.audience_key) : run.families_sent + rows.length;
      await client.replaceAudienceBatch(run.audience_id, rows, { id: run.session_id, seq, last, estimatedTotal: Math.max(total, 1) });
    }
  } catch (e) {
    const err = e instanceof MetaCapiError ? e : new MetaCapiError('network', true);
    if (err.retryable && job.attempts < 3) throw new Error('meta audience sync failed: ' + err.code);
    return finish('failed', run.families_sent, err.code);
  }
  const sent = run.families_sent + rows.length;
  if (last) return finish('done', sent, null);
  tx.run('UPDATE meta_audience_runs SET families_sent = ?2, updated_at = ?3 WHERE id = ?1 AND status = ?4', [run.id, sent, at, 'running'],
    { entity: 'meta_audience_runs', entityId: run.id, action: 'progress', after: { families_sent: sent } });
  return { cursor: (seq + 1) + ':' + batch[batch.length - 1]!.family_id, done: false, processed: batch.length };
}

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
