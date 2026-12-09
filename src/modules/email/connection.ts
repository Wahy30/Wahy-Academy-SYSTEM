// المرحلة ٤ — ربط Gmail الأكاديمية من شاشة الإعدادات (قاعدة v2.3)، بنفس شكل ربط Google Drive (core/drive-link.ts):
// ١) المالك بيحط OAuth client (id + secret) وعنوان الإرسال. ٢) «اربط Gmail» بيفتح صفحة موافقة جوجل (gmail.send بس).
// ٣) جوجل بيرجع بكود مرة واحدة ← بيتشفر ويتسلم لـ job (مفيش اتصال بجوجل جوه طلب المستخدم) يبدله بـ refresh token.
// عنوان الرجوع (أصل الموقع) بيتحفظ ويتستخدم كمان لعمل لينكات إلغاء الاشتراك ودخول البوابة في الإيميلات.
import { ApiError } from '../../contracts/api';
import type { ApiErrorReason } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import { stagingOutboundAllowed } from '../../integrations/outbound-guard';
import type { HandlerCtx, JobBatchResult, JobRecord, RouteHandler } from '../../contracts/module';
import type { Env } from '../../worker/env';
import { ulid } from '../../shared/ulid';
import { b64url, randomBytes, sha256Hex } from '../../shared/crypto';
import { readJsonObject } from '../../shared/body';
import { integrationKeyAvailable, openIntegrationValue, sealIntegrationValue } from '../../integrations/credential-crypto';
import { EMAIL_RE, gmailClient, gmailConsentUrl, gmailExchangeCode, GmailError, type Fetcher, type GmailClient } from '../../integrations/gmail';
import { ACTIVE_USER_WITH_ROLE_SQL, getUserRef } from '../core/queries';

export const GMAIL_LINK_JOB = 'email.link';
export const GMAIL_TEST_JOB = 'email.test';
const ID = 'gmail', P = 'gmail', STATE_MS = 15 * 60_000;
const CLIENT_ID = /^[0-9]{6,30}-[a-z0-9]{10,64}\.apps\.googleusercontent\.com$/;
const SECRET = /^[A-Za-z0-9_-]{10,100}$/;
const CODE = /^[A-Za-z0-9/_.-]{10,512}$/;
const STATE = /^[A-Za-z0-9_-]{43}$/;

export interface GmailRow {
  revision: string; client_id: string; client_secret_ciphertext: string; from_address: string | null; from_name: string | null; redirect_uri: string | null;
  state_hash: string | null; state_user_id: string | null; state_expires_at: string | null; code_ciphertext: string | null; link_job_id: string | null;
  refresh_token_ciphertext: string | null; linked_at: string | null; test_job_id: string | null; test_status: string | null; test_error: string | null; tested_at: string | null; last_error: string | null;
}
export const readGmail = (db: D1Database) => db.prepare('SELECT * FROM gmail_credentials WHERE id=?1').bind(ID).first<GmailRow>();
const SAME = 'SELECT 1 FROM gmail_credentials WHERE id=?1 AND revision=?2 AND link_job_id IS ?3 AND state_hash IS ?4';
const same = (r: GmailRow) => [ID, r.revision, r.link_job_id, r.state_hash];
const invalid = (m = 'invalid gmail link', reason: ApiErrorReason, field?: string): never => { throw new ApiError('validation', m, reason, field); };
const conflict = (m = 'gmail link changed; reload'): never => { throw new ApiError('conflict', m, 'record_changed'); };

let injected: Fetcher | undefined;
/** fetch وهمي للتيستات — local من غيره مفيش اتصال خالص. */
export function setGmailFetcher(f: Fetcher | undefined) { injected = f; }

type C = Parameters<RouteHandler>[0];
async function owner(c: C): Promise<string> {
  const a = c.var.auth, p = a?.principal;
  if (!a || a.permission !== 'settings.manage' || a.scope !== 'all' || !p || p.kind !== 'user' || p.role !== 'owner') throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  const u = await getUserRef(c.env.DB, p.userId);
  if (!u?.active || u.role !== 'owner') throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  c.var.tx.assert(ACTIVE_USER_WITH_ROLE_SQL, [p.userId, 'owner']);
  return p.userId;
}
const keyReady = (env: Env) => { if (!integrationKeyAvailable(env)) throw new ApiError('conflict', 'encryption key unavailable on the server (INTEGRATION_ENC_KEY)', 'integration_not_configured'); };
const body = async (c: C, keys: string[]) => { const b = await readJsonObject(c.req.raw); if (Object.keys(b).some((k) => !keys.includes(k))) invalid('unexpected fields', 'field_unknown'); return b as Record<string, unknown>; };

/** للشاشة: من غير أي سر. Client ID عام بطبيعته. */
export async function gmailStatus(env: Env) {
  const r = await readGmail(env.DB);
  const counts = (await env.DB.prepare('SELECT status, COUNT(*) AS n FROM email_log WHERE deleted_at IS NULL GROUP BY status').all<{ status: string; n: number }>()).results;
  const emails = Object.fromEntries(counts.map((x) => [x.status, x.n])) as Record<string, number>;
  const allowlist_extra0 = await stagingAllowlistExtra(env.DB);
  if (!r) return { key_available: integrationKeyAvailable(env), client_saved: false, client_id: null, from_address: null, from_name: null, linked: false, linking: false, error: null, linked_at: null, test_status: 'not_tested', test_error: null, tested_at: null, emails, allowlist_extra: allowlist_extra0 };
  const allowlist_extra = await stagingAllowlistExtra(env.DB);
  const job = r.link_job_id && r.code_ciphertext ? await env.DB.prepare('SELECT status FROM jobs WHERE id=?1 AND type=?2').bind(r.link_job_id, GMAIL_LINK_JOB).first<{ status: string }>() : null;
  const linking = !!job && (job.status === 'queued' || job.status === 'running');
  return {
    key_available: integrationKeyAvailable(env), client_saved: true, client_id: r.client_id, from_address: r.from_address, from_name: r.from_name,
    linked: !!r.refresh_token_ciphertext, linking, error: linking ? null : r.last_error, linked_at: r.linked_at,
    test_status: r.test_status ?? 'not_tested', test_error: r.test_error, tested_at: r.tested_at, emails, allowlist_extra,
  };
}

/** أصل الموقع (من عنوان الرجوع اللي اتربط بيه) — لعمل اللينكات في الإيميلات. */
export async function siteOrigin(db: D1Database): Promise<string | null> {
  const r = await readGmail(db);
  if (!r?.redirect_uri) return null;
  try { return new URL(r.redirect_uri).origin; } catch { return null; }
}

// قائمة سماح مستلمي staging (تعليمات أحمد ٣ ديسمبر): staging يبعت حقيقي بس للعناوين دي (+ أي إضافات في settings المفتاح
// email.staging_allowlist_extra كـ JSON array). أي عنوان تاني — أولياء حقيقيين أو كروت example.com/.test — ممنوع، والقرار بيتاخد
// على العنوان النهائي لحظة الإرسال في كل مسار (طابور المتابعات، رابط دخول البوابة، اختبار الإعدادات، استعادة كلمة السر، إعادات المحاولة).
export const STAGING_EMAIL_ALLOWLIST = ['admin@wahyacademy.online', 'ahmedprofservices@gmail.com', 'dev.ahmed.2000@gmail.com'];
async function stagingAllowlistExtra(db: D1Database): Promise<string[]> {
  const extra = await db.prepare('SELECT value_json FROM settings WHERE key = ?1 AND deleted_at IS NULL').bind('email.staging_allowlist_extra').first<{ value_json: string }>();
  try { const p = extra ? JSON.parse(extra.value_json) : []; return Array.isArray(p) ? p.filter((x): x is string => typeof x === 'string') : []; } catch { return []; }
}
async function stagingAllowlist(db: D1Database): Promise<Set<string>> {
  const extra = await db.prepare('SELECT value_json FROM settings WHERE key = ?1 AND deleted_at IS NULL').bind('email.staging_allowlist_extra').first<{ value_json: string }>();
  let more: string[] = [];
  try { const p = extra ? JSON.parse(extra.value_json) : []; if (Array.isArray(p)) more = p.filter((x): x is string => typeof x === 'string').map((x) => x.trim().toLowerCase()).filter((x) => EMAIL_RE.test(x)); } catch { /* قيمة معطوبة = مفيش إضافات */ }
  return new Set([...STAGING_EMAIL_ALLOWLIST, ...more]);
}
function allowlistWrap(client: GmailClient, db: D1Database): GmailClient {
  return {
    async send(m) {
      // قراءة جديدة لكل رسالة: لو السماح اتسحب في نص دفعة، الرسايل اللي بعدها بتتمنع فورًا.
      const allow = await stagingAllowlist(db);
      const to = (m.to ?? '').trim().toLowerCase();
      if (!allow.has(to)) throw new GmailError('recipient_not_allowed', false); // منع نهائي — المسجل يسبب staging_recipient_not_allowed وبيقفل، مفيش sent ولا retry
      return client.send(m);
    },
  };
}

/** client جاهز للإرسال (jobs بس). null لو مش مربوط أو المفتاح اتغير. على staging الـ client ملفوف بقائمة السماح. */
export async function gmailSender(env: Env): Promise<{ client: GmailClient; fromAddress: string; fromName: string | null } | null> {
  const r = await readGmail(env.DB);
  if (!r?.refresh_token_ciphertext || !r.from_address || !integrationKeyAvailable(env)) return null;
  if (env.APP_ENV === 'local' && !injected) return null;
  if (!stagingOutboundAllowed(env, !!injected)) return null; // fail-closed خارج الإنتاج، مفيش إرسال Gmail حقيقي
  try {
    const clientSecret = await openIntegrationValue(env, P, 'client_secret:' + r.revision, r.client_secret_ciphertext);
    const refreshToken = await openIntegrationValue(env, P, 'refresh:' + r.revision, r.refresh_token_ciphertext);
    const client = gmailClient({ clientId: r.client_id, clientSecret, refreshToken }, injected);
    return { client: env.APP_ENV === 'staging' ? allowlistWrap(client, env.DB) : client, fromAddress: r.from_address, fromName: r.from_name };
  } catch { return null; }
}

/** خطوة ١: حفظ (أو استبدال) الـ OAuth client وعنوان الإرسال. client جديد = موافقة جديدة. */
export const gmailClientSave: RouteHandler = async (c) => {
  await owner(c); keyReady(c.env);
  const b = await body(c, ['client_id', 'client_secret', 'from_address', 'from_name']);
  const old = await readGmail(c.env.DB);
  const clientId = typeof b.client_id === 'string' ? b.client_id.trim() : old?.client_id ?? '';
  const replace = b.client_secret !== undefined || (b.client_id !== undefined && clientId !== old?.client_id);
  const secret = typeof b.client_secret === 'string' ? b.client_secret.trim() : '';
  if (!CLIENT_ID.test(clientId)) invalid('client id should look like 1234-abc.apps.googleusercontent.com', 'field_invalid_format', 'client_id');
  if ((replace || !old) && !SECRET.test(secret)) invalid('invalid client secret', 'field_invalid_format', 'client_secret');
  const from = b.from_address === undefined ? old?.from_address ?? null : typeof b.from_address === 'string' ? b.from_address.trim().toLowerCase() : '';
  if (!from || !EMAIL_RE.test(from) || from.length > 120) invalid('from address must be the Gmail address you will link', 'field_invalid_format', 'from');
  const name = b.from_name === undefined ? old?.from_name ?? null : typeof b.from_name === 'string' && b.from_name.trim() ? b.from_name.trim() : null;
  if (name !== null && (name.length > 60 || /[\r\n<>"]/.test(name))) invalid('invalid sender name', 'field_invalid_format', 'name');
  const revision = ulid(), at = new Date().toISOString(), tx = c.var.tx;
  if (old && !replace) {
    // عنوان/اسم الإرسال بس — الربط بيفضل زي ما هو (نفس الـ revision عشان القيم المشفرة).
    tx.assert(SAME, same(old));
    tx.run('UPDATE gmail_credentials SET from_address=?2, from_name=?3, updated_by=?4, updated_at=?5 WHERE id=?1', [ID, from, name, tx.actor, at],
      { entity: 'gmail_credentials', entityId: ID, action: 'update_sender', after: { from_address: from, from_name: name } });
  } else {
    const sealed = await sealIntegrationValue(c.env, P, 'client_secret:' + revision, secret);
    if (old) {
      tx.assert(SAME, same(old));
      tx.run(`UPDATE gmail_credentials SET revision=?2, client_id=?3, client_secret_ciphertext=?4, from_address=?5, from_name=?6, redirect_uri=NULL, state_hash=NULL, state_user_id=NULL, state_expires_at=NULL,
                code_ciphertext=NULL, link_job_id=NULL, refresh_token_ciphertext=NULL, linked_at=NULL, test_job_id=NULL, test_status=NULL, test_error=NULL, last_error=NULL, updated_by=?7, updated_at=?8 WHERE id=?1`,
        [ID, revision, clientId, sealed, from, name, tx.actor, at], { entity: 'gmail_credentials', entityId: ID, action: 'replace_client', before: { client_id: old.client_id, linked: !!old.refresh_token_ciphertext }, after: { client_id: clientId, from_address: from, linked: false } });
    } else {
      tx.assert('SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM gmail_credentials WHERE id=?1)', [ID]);
      tx.run('INSERT INTO gmail_credentials (id, revision, client_id, client_secret_ciphertext, from_address, from_name, updated_by, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)',
        [ID, revision, clientId, sealed, from, name, tx.actor, at], { entity: 'gmail_credentials', entityId: ID, action: 'save_client', after: { client_id: clientId, from_address: from, linked: false } });
    }
  }
  await tx.commit();
  return c.json(await gmailStatus(c.env));
};

/** خطوة ٢: state جديد مرة واحدة + لينك موافقة جوجل. الرجوع على نفس الموقع بس. */
export const gmailLinkStart: RouteHandler = async (c) => {
  const userId = await owner(c); keyReady(c.env);
  const b = await body(c, ['redirect_uri']), origin = c.req.header('Origin') ?? '';
  const redirect = typeof b.redirect_uri === 'string' ? b.redirect_uri : '';
  if (!origin || redirect !== origin + '/' || !/^(https:\/\/[a-z0-9.-]+|http:\/\/localhost(:\d+)?)\/$/.test(redirect)) invalid('invalid return address', 'field_invalid_format', 'redirect');
  const r = await readGmail(c.env.DB);
  if (!r) return conflict('save the Google client first');
  const state = b64url(randomBytes(32)), now = new Date(), tx = c.var.tx;
  tx.assert(SAME, same(r));
  tx.run('UPDATE gmail_credentials SET redirect_uri=?2, state_hash=?3, state_user_id=?4, state_expires_at=?5, last_error=NULL, updated_at=?6 WHERE id=?1',
    [ID, redirect, await sha256Hex(state), userId, new Date(now.getTime() + STATE_MS).toISOString(), now.toISOString()], { entity: 'gmail_credentials', entityId: ID, action: 'start_link', after: { redirect_uri: redirect } });
  await tx.commit();
  return c.json({ url: gmailConsentUrl(r.client_id, redirect, state) });
};

/** خطوة ٣: رجعنا من جوجل. الكود بيتشفر ويتسلم للـ job. */
export const gmailLinkFinish: RouteHandler = async (c) => {
  const userId = await owner(c); keyReady(c.env);
  const b = await body(c, ['code', 'state']);
  const code = typeof b.code === 'string' ? b.code : '', state = typeof b.state === 'string' ? b.state : '';
  if (!CODE.test(code) || !STATE.test(state)) invalid(undefined, 'link_invalid');
  const r = await readGmail(c.env.DB), now = new Date();
  if (!r?.state_hash || r.state_hash !== await sha256Hex(state) || r.state_user_id !== userId || !r.state_expires_at || r.state_expires_at <= now.toISOString()) return conflict('this Google link expired; press the link button again');
  const tx = c.var.tx, sealed = await sealIntegrationValue(c.env, P, 'code:' + r.revision, code);
  tx.assert(SAME, same(r));
  const job = tx.enqueueJob(GMAIL_LINK_JOB, { revision: r.revision });
  tx.run('UPDATE gmail_credentials SET state_hash=NULL, state_expires_at=NULL, code_ciphertext=?2, link_job_id=?3, last_error=NULL, updated_at=?4 WHERE id=?1',
    [ID, sealed, job, now.toISOString()], { entity: 'gmail_credentials', entityId: ID, action: 'finish_link', after: { job } });
  await tx.commit();
  return c.json({ ...(await gmailStatus(c.env)), linking: true });
};

/** فصل: بننسى الـ refresh token. الـ client بيفضل محفوظ لإعادة الربط بسرعة. الإيميلات المستنية بتتخطى وقت الإرسال (not_configured). */
export const gmailUnlink: RouteHandler = async (c) => {
  await owner(c);
  await body(c, []);
  const r = await readGmail(c.env.DB);
  if (!r?.refresh_token_ciphertext) return c.json(await gmailStatus(c.env));
  const tx = c.var.tx;
  tx.assert(SAME, same(r));
  tx.run('UPDATE gmail_credentials SET refresh_token_ciphertext=NULL, linked_at=NULL, code_ciphertext=NULL, link_job_id=NULL, test_status=NULL, test_error=NULL, test_job_id=NULL, updated_at=?2 WHERE id=?1',
    [ID, new Date().toISOString()], { entity: 'gmail_credentials', entityId: ID, action: 'unlink', before: { linked: true }, after: { linked: false } });
  await tx.commit();
  return c.json(await gmailStatus(c.env));
};

/** اختبار: إيميل تجربة لعنوان الإرسال نفسه (صلاحية gmail.send مبتسمحش بأي قراءة). */
export const gmailTest: RouteHandler = async (c) => {
  await owner(c);
  await body(c, []);
  const r = await readGmail(c.env.DB);
  if (!r?.refresh_token_ciphertext) return conflict('link Gmail first');
  if (r.test_status === 'testing') return c.json(await gmailStatus(c.env), 202);
  const tx = c.var.tx;
  tx.assert(SAME, same(r));
  const job = tx.enqueueJob(GMAIL_TEST_JOB, { revision: r.revision });
  tx.run("UPDATE gmail_credentials SET test_job_id=?2, test_status='testing', test_error=NULL, updated_at=?3 WHERE id=?1", [ID, job, new Date().toISOString()],
    { entity: 'gmail_credentials', entityId: ID, action: 'test_connection', after: { job } });
  await tx.commit();
  return c.json(await gmailStatus(c.env), 202);
};

const reason = (e: unknown) => {
  const code = e instanceof GmailError ? e.code : e instanceof Error && e.message === 'integration credential unavailable' ? 'key' : 'unexpected';
  if (code === 'unauthorized' || code === 'invalid_grant') return 'جوجل رفض الربط (الكود خلص أو بيانات العميل غلط). دوس الربط تاني.';
  if (code === 'refresh_token_missing') return 'جوجل مرجعش تصريح دائم. دوس الربط تاني ووافق على كل الصلاحيات.';
  if (code === 'scope_missing') return 'صلاحية إرسال الإيميل متوافقش عليها. دوس الربط تاني ووافق عليها.';
  if (code === 'permission') return 'Gmail API مش مفعّل في مشروع جوجل، أو الحساب مش مضاف كمستخدم تجربة.';
  return 'جوجل مش متاح دلوقتي. جرّب تاني بعد شوية. (' + code + ')';
};

/** محاولة واحدة: الكود بيشتغل مرة واحدة، فالفشل بيتسجل للشاشة بدل إعادة المحاولة. */
export async function runGmailLink(job: JobRecord, ctx: HandlerCtx): Promise<JobBatchResult> {
  const p = job.payload as { revision?: unknown } | null, env = ctx.env;
  const r = await readGmail(env.DB);
  if (!r || r.revision !== p?.revision || r.link_job_id !== job.id || !r.code_ciphertext || !r.redirect_uri) return { cursor: 'superseded', done: true };
  const at = ctx.now.toISOString();
  // #38/t24: the staging outbound guard applies to the OAuth exchange too — never send the client secret or code to Google on staging.
  if (!stagingOutboundAllowed(env, !!injected)) {
    ctx.tx.assert(SAME, same(r));
    ctx.tx.run('UPDATE gmail_credentials SET code_ciphertext=NULL, last_error=?2, updated_at=?3 WHERE id=?1',
      [ID, 'الاتصال الخارجي مقفول على staging (STAGING_OUTBOUND_ENABLED مش متظبطة قصدًا).', at], { entity: 'gmail_credentials', entityId: ID, action: 'link_failed', after: { error: 'staging_outbound_blocked' } });
    return { cursor: 'failed', done: true };
  }
  try {
    if (env.APP_ENV === 'local' && !injected) throw new GmailError('network', false);
    const secret = await openIntegrationValue(env, P, 'client_secret:' + r.revision, r.client_secret_ciphertext);
    const code = await openIntegrationValue(env, P, 'code:' + r.revision, r.code_ciphertext);
    const refresh = await gmailExchangeCode(r.client_id, secret, code, r.redirect_uri, injected);
    const sealed = await sealIntegrationValue(env, P, 'refresh:' + r.revision, refresh);
    ctx.tx.assert(SAME, same(r));
    ctx.tx.run('UPDATE gmail_credentials SET refresh_token_ciphertext=?2, linked_at=?3, code_ciphertext=NULL, last_error=NULL, updated_at=?3 WHERE id=?1',
      [ID, sealed, at], { entity: 'gmail_credentials', entityId: ID, action: 'linked', after: { linked: true } });
    return { cursor: 'linked', done: true };
  } catch (e) {
    ctx.tx.assert(SAME, same(r));
    ctx.tx.run('UPDATE gmail_credentials SET code_ciphertext=NULL, last_error=?2, updated_at=?3 WHERE id=?1',
      [ID, reason(e), at], { entity: 'gmail_credentials', entityId: ID, action: 'link_failed', after: { error: reason(e) } });
    return { cursor: 'failed', done: true };
  }
}

/** مسار مُدقّق لإضافة مستلمي QA على staging (Dot: المفتاح كان بيتكتب من غير مسار). المالك بس، before/after في التدقيق. */
export const stagingAllowlistSave: RouteHandler = async (c) => {
  await owner(c);
  const b = await body(c, ['addresses']);
  const list: unknown = b.addresses;
  if (!Array.isArray(list) || list.length > 20 || list.some((x: unknown) => typeof x !== 'string' || !EMAIL_RE.test((x as string).trim().toLowerCase()) || (x as string).trim().length > 120)) invalid('expected up to 20 valid email addresses', 'field_invalid_format', 'recipients');
  const clean = [...new Set((list as string[]).map((x) => x.trim().toLowerCase()))];
  const db = c.env.DB, at = new Date().toISOString(), tx = c.var.tx;
  const beforeRow = await db.prepare('SELECT value_json FROM settings WHERE key = ?1 AND deleted_at IS NULL').bind('email.staging_allowlist_extra').first<{ value_json: string }>();
  const before = beforeRow ? JSON.parse(beforeRow.value_json) : [];
  tx.run('INSERT INTO settings(id,key,value_json,created_at,created_by,updated_at) VALUES(?1,?2,?3,?4,?5,?4) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at,deleted_at=NULL',
    [ulid(), 'email.staging_allowlist_extra', JSON.stringify(clean), at, tx.actor],
    { entity: 'settings', entityId: 'email.staging_allowlist_extra', action: 'update', before: { addresses: before }, after: { addresses: clean } });
  return c.json({ addresses: clean });
};

export async function runGmailTest(job: JobRecord, ctx: HandlerCtx): Promise<JobBatchResult> {
  const p = job.payload as { revision?: unknown } | null;
  const r = await readGmail(ctx.env.DB);
  if (!r || r.revision !== p?.revision || r.test_job_id !== job.id) return { cursor: 'superseded', done: true };
  let status: 'connected' | 'failed' = 'failed', error: string | null = null;
  const s = await gmailSender(ctx.env);
  if (!s) error = 'مش مربوط';
  else {
    try {
      await s.client.send({ fromAddress: s.fromAddress, fromName: s.fromName, to: s.fromAddress, subject: 'Wahy system: email test', text: 'This is a test email from the Wahy system settings. No action needed.' });
      status = 'connected';
    } catch (e) { error = e instanceof GmailError && e.code === 'recipient_not_allowed' ? 'staging_recipient_not_allowed' : reason(e); } // نفس سبب باقي المسارات
  }
  ctx.tx.assert('SELECT 1 FROM gmail_credentials WHERE id=?1 AND revision=?2 AND test_job_id=?3', [ID, r.revision, job.id]);
  ctx.tx.run('UPDATE gmail_credentials SET test_status=?2, test_error=?3, tested_at=?4, updated_at=?4 WHERE id=?1', [ID, status, error, ctx.now.toISOString()],
    { entity: 'gmail_credentials', entityId: ID, action: 'test_result', after: { status, error } });
  return { cursor: status, done: true };
}
