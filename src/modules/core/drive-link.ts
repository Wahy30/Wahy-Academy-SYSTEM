// Ahmed 29 Nov 2026: "عايز الربط يتم من شاشة الاعدادات". Link the owner's Google Drive from the settings screen.
// 1) The owner pastes the OAuth client (id + secret) of a free Google Cloud project once.
// 2) "اربط Google Drive" opens Google's consent page; Google sends the browser back to the site with a one-time code.
// 3) The code is sealed and handed to a job (no provider call inside the user's request); the job swaps it for a
//    refresh token and makes the "Wahy Academy Backups" folder. The backup then reads the link from here.
// Wrangler secrets (GDRIVE_*) still win when all four are set.
import { ApiError } from '../../contracts/api';
import type { ApiErrorReason } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import { productionOutboundOnly } from '../../integrations/outbound-guard';
import type { JobRunner, RouteHandler } from '../../contracts/module';
import type { Env } from '../../worker/env';
import { ulid } from '../../shared/ulid';
import { b64url, randomBytes, sha256Hex } from '../../shared/crypto';
import { readJsonObject } from '../../shared/body';
import { integrationKeyAvailable, openIntegrationValue, sealIntegrationValue } from '../../integrations/credential-crypto';
import { driveAccessToken, driveConfig, driveConsentUrl, driveExchangeCode, driveFolder, type DriveConfig } from '../../integrations/google-drive';
import { ACTIVE_USER_WITH_ROLE_SQL, getUserRef } from './queries';

export const DRIVE_LINK_JOB = 'core.driveLink';
export const DRIVE_ROOT_FOLDER = 'Wahy Academy Backups';
const ID = 'gdrive', P = 'gdrive', STATE_MS = 15 * 60_000;
const CLIENT_ID = /^[0-9]{6,30}-[a-z0-9]{10,64}\.apps\.googleusercontent\.com$/;
const SECRET = /^[A-Za-z0-9_-]{10,100}$/;
const CODE = /^[A-Za-z0-9/_.-]{10,512}$/;
const STATE = /^[A-Za-z0-9_-]{43}$/;

type Row = { revision: string; client_id: string; client_secret_ciphertext: string; redirect_uri: string | null; state_hash: string | null; state_user_id: string | null; state_expires_at: string | null; code_ciphertext: string | null; link_job_id: string | null; refresh_token_ciphertext: string | null; folder_id: string | null; linked_at: string | null; last_error: string | null };
const read = (db: D1Database) => db.prepare('SELECT * FROM drive_credentials WHERE id=?1').bind(ID).first<Row>();
const SAME = 'SELECT 1 FROM drive_credentials WHERE id=?1 AND revision=?2 AND link_job_id IS ?3 AND state_hash IS ?4';
const same = (r: Row) => [ID, r.revision, r.link_job_id, r.state_hash];
const invalid = (m = 'invalid google drive link', reason: ApiErrorReason, field?: string): never => { throw new ApiError('validation', m, reason, field); };
const conflict = (m = 'google drive link changed; reload'): never => { throw new ApiError('conflict', m, 'record_changed'); };

type C = Parameters<RouteHandler>[0];
async function owner(c: C): Promise<string> {
  const a = c.var.auth, p = a?.principal;
  if (!a || a.permission !== 'settings.manage' || a.scope !== 'all' || !p || p.kind !== 'user' || p.role !== 'owner') throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  const u = await getUserRef(c.env.DB, p.userId);
  if (!u?.active || u.role !== 'owner') throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
  c.var.tx.assert(ACTIVE_USER_WITH_ROLE_SQL, [p.userId, 'owner']);
  return p.userId;
}
const keyReady = (env: Env) => { if (!integrationKeyAvailable(env)) throw new ApiError('internal', REASON_TEXT.integration_not_configured, 'integration_not_configured'); };
const body = async (c: C, keys: string[]) => { const b = await readJsonObject(c.req.raw); if (Object.keys(b).some((k) => !keys.includes(k))) invalid(undefined, 'field_unknown'); return b as Record<string, unknown>; };

/** Status for the settings card. Never returns a secret; the client id is public by design. */
export async function driveLinkStatus(env: Env) {
  if (driveConfig(env)) return { source: 'secrets' as const, client_saved: true, client_id: null, linked: true, linking: false, error: null, linked_at: null };
  const r = await read(env.DB);
  if (!r) return { source: null, client_saved: false, client_id: null, linked: false, linking: false, error: null, linked_at: null };
  const job = r.link_job_id && r.code_ciphertext ? await env.DB.prepare("SELECT status FROM jobs WHERE id=?1 AND type=?2").bind(r.link_job_id, DRIVE_LINK_JOB).first<{ status: string }>() : null;
  const linking = !!job && (job.status === 'queued' || job.status === 'running');
  return { source: r.refresh_token_ciphertext ? 'screen' as const : null, client_saved: true, client_id: r.client_id, linked: !!r.refresh_token_ciphertext, linking, error: linking ? null : r.last_error, linked_at: r.linked_at };
}

/** Backup credentials: wrangler secrets first, then the screen link. Null when neither is complete or the key changed. */
export async function resolveDriveConfig(env: Env): Promise<DriveConfig | null> {
  if (!productionOutboundOnly(env)) return null; // Drive إنتاج-بس (Dot 14)
  const fromEnv = driveConfig(env);
  if (fromEnv) return fromEnv;
  const r = await read(env.DB);
  if (!r?.refresh_token_ciphertext || !r.folder_id) return null;
  try {
    return { clientId: r.client_id, clientSecret: await openIntegrationValue(env, P, 'client_secret:' + r.revision, r.client_secret_ciphertext), refreshToken: await openIntegrationValue(env, P, 'refresh:' + r.revision, r.refresh_token_ciphertext), folderId: r.folder_id };
  } catch { return null; }
}

/** Step 1: save (or replace) the OAuth client. A new client always needs a new consent. */
export const driveClientSave: RouteHandler = async (c) => {
  await owner(c); keyReady(c.env);
  const b = await body(c, ['client_id', 'client_secret']);
  const clientId = typeof b.client_id === 'string' ? b.client_id.trim() : '', secret = typeof b.client_secret === 'string' ? b.client_secret.trim() : '';
  if (!CLIENT_ID.test(clientId)) invalid('client id should look like 1234-abc.apps.googleusercontent.com', 'field_invalid_format', 'client_id');
  if (!SECRET.test(secret)) invalid('invalid client secret', 'field_invalid_format', 'client_secret');
  const old = await read(c.env.DB), revision = ulid(), at = new Date().toISOString(), tx = c.var.tx;
  const sealed = await sealIntegrationValue(c.env, P, 'client_secret:' + revision, secret);
  if (old) {
    tx.assert(SAME, same(old));
    tx.run('UPDATE drive_credentials SET revision=?2, client_id=?3, client_secret_ciphertext=?4, redirect_uri=NULL, state_hash=NULL, state_user_id=NULL, state_expires_at=NULL, code_ciphertext=NULL, link_job_id=NULL, refresh_token_ciphertext=NULL, folder_id=NULL, linked_at=NULL, linked_by=NULL, last_error=NULL, updated_at=?5 WHERE id=?1',
      [ID, revision, clientId, sealed, at], { entity: 'drive_credentials', entityId: ID, action: 'replace_client', before: { client_id: old.client_id, linked: !!old.refresh_token_ciphertext }, after: { client_id: clientId, linked: false } });
  } else {
    tx.assert('SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM drive_credentials WHERE id=?1)', [ID]);
    tx.run('INSERT INTO drive_credentials (id, revision, client_id, client_secret_ciphertext, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)',
      [ID, revision, clientId, sealed, at], { entity: 'drive_credentials', entityId: ID, action: 'save_client', after: { client_id: clientId, linked: false } });
  }
  await tx.commit();
  return c.json(await driveLinkStatus(c.env));
};

/** Step 2: a fresh one-time state, and the Google consent URL to open. The return address is this site only. */
export const driveLinkStart: RouteHandler = async (c) => {
  const userId = await owner(c); keyReady(c.env);
  const b = await body(c, ['redirect_uri']), origin = c.req.header('Origin') ?? '';
  const redirect = typeof b.redirect_uri === 'string' ? b.redirect_uri : '';
  if (!origin || redirect !== origin + '/' || !/^(https:\/\/[a-z0-9.-]+|http:\/\/localhost(:\d+)?)\/$/.test(redirect)) invalid('invalid return address', 'field_invalid_format', 'redirect');
  const r = await read(c.env.DB);
  if (!r) return conflict('save the Google client first');
  const state = b64url(randomBytes(32)), now = new Date(), tx = c.var.tx;
  tx.assert(SAME, same(r));
  tx.run('UPDATE drive_credentials SET redirect_uri=?2, state_hash=?3, state_user_id=?4, state_expires_at=?5, last_error=NULL, updated_at=?6 WHERE id=?1',
    [ID, redirect, await sha256Hex(state), userId, new Date(now.getTime() + STATE_MS).toISOString(), now.toISOString()], { entity: 'drive_credentials', entityId: ID, action: 'start_link', after: { redirect_uri: redirect } });
  await tx.commit();
  return c.json({ url: driveConsentUrl(r.client_id, redirect, state) });
};

/** Step 3: the browser is back from Google. Check the state, seal the code, and let the job finish the link. */
export const driveLinkFinish: RouteHandler = async (c) => {
  const userId = await owner(c); keyReady(c.env);
  const b = await body(c, ['code', 'state']);
  const code = typeof b.code === 'string' ? b.code : '', state = typeof b.state === 'string' ? b.state : '';
  if (!CODE.test(code) || !STATE.test(state)) invalid(undefined, 'link_invalid');
  const r = await read(c.env.DB), now = new Date();
  if (!r?.state_hash || r.state_hash !== await sha256Hex(state) || r.state_user_id !== userId || !r.state_expires_at || r.state_expires_at <= now.toISOString()) return conflict('this Google link expired; press the link button again');
  const tx = c.var.tx, sealed = await sealIntegrationValue(c.env, P, 'code:' + r.revision, code);
  tx.assert(SAME, same(r));
  const job = tx.enqueueJob(DRIVE_LINK_JOB, { revision: r.revision });
  tx.run('UPDATE drive_credentials SET state_hash=NULL, state_expires_at=NULL, code_ciphertext=?2, link_job_id=?3, last_error=NULL, updated_at=?4 WHERE id=?1',
    [ID, sealed, job, now.toISOString()], { entity: 'drive_credentials', entityId: ID, action: 'finish_link', after: { job } });
  await tx.commit();
  return c.json({ ...(await driveLinkStatus(c.env)), linking: true });
};

/** Unlink: forget the refresh token (the files stay in Drive). The client stays saved for a quick relink. */
export const driveUnlink: RouteHandler = async (c) => {
  await owner(c);
  await body(c, []);
  const r = await read(c.env.DB);
  if (!r?.refresh_token_ciphertext) return c.json(await driveLinkStatus(c.env));
  const tx = c.var.tx;
  tx.assert(SAME, same(r));
  tx.run('UPDATE drive_credentials SET refresh_token_ciphertext=NULL, folder_id=NULL, linked_at=NULL, linked_by=NULL, code_ciphertext=NULL, link_job_id=NULL, updated_at=?2 WHERE id=?1',
    [ID, new Date().toISOString()], { entity: 'drive_credentials', entityId: ID, action: 'unlink', before: { linked: true }, after: { linked: false } });
  await tx.commit();
  return c.json(await driveLinkStatus(c.env));
};

const reason = (e: unknown) => {
  const m = e instanceof Error ? e.message : '';
  if (m === 'google drive 400' || m === 'google drive 401') return 'جوجل رفض الربط (الكود خلص أو بيانات العميل غلط). دوس الربط تاني.';
  if (m === 'google drive refresh token missing') return 'جوجل مرجعش تصريح دائم. دوس الربط تاني ووافق على كل الصلاحيات.';
  if (m === 'google drive 403') return 'Google Drive API مش مفعّل في مشروع جوجل، أو الحساب مش مضاف كمستخدم تجربة.';
  // Fixed internal tokens only (never Google's text), so a failure can be traced.
  const code = /^(google drive [a-z0-9 ]{1,40}|integration credential unavailable)$/.test(m) ? m : 'unexpected';
  return 'جوجل مش متاح دلوقتي. دوس الربط تاني بعد شوية. (' + code + ')';
};
/** Single attempt: the code works once, so a failure is recorded for the screen instead of retried. */
export const runDriveLink: JobRunner = async (job, ctx) => {
  const p = job.payload as { revision?: unknown } | null, env = ctx.env;
  if (job.type !== DRIVE_LINK_JOB || typeof p?.revision !== 'string') throw new Error('invalid drive link job');
  if (!productionOutboundOnly(env)) return { cursor: 'outbound_blocked_staging', done: true }; // no Google calls from staging
  const r = await read(env.DB);
  if (!r || r.revision !== p.revision || r.link_job_id !== job.id || !r.code_ciphertext || !r.redirect_uri) return { cursor: 'superseded', done: true };
  const at = ctx.now.toISOString();
  try {
    const secret = await openIntegrationValue(env, P, 'client_secret:' + r.revision, r.client_secret_ciphertext);
    const code = await openIntegrationValue(env, P, 'code:' + r.revision, r.code_ciphertext);
    const refresh = await driveExchangeCode(r.client_id, secret, code, r.redirect_uri);
    const token = await driveAccessToken({ clientId: r.client_id, clientSecret: secret, refreshToken: refresh, folderId: '' });
    const folder = await driveFolder(token, 'root', DRIVE_ROOT_FOLDER);
    const sealed = await sealIntegrationValue(env, P, 'refresh:' + r.revision, refresh);
    ctx.tx.assert(SAME, same(r));
    ctx.tx.run('UPDATE drive_credentials SET refresh_token_ciphertext=?2, folder_id=?3, linked_at=?4, linked_by=state_user_id, code_ciphertext=NULL, last_error=NULL, updated_at=?4 WHERE id=?1',
      [ID, sealed, folder, at], { entity: 'drive_credentials', entityId: ID, action: 'linked', after: { linked: true, folder } });
    return { cursor: 'linked', done: true };
  } catch (e) {
    ctx.tx.assert(SAME, same(r));
    ctx.tx.run('UPDATE drive_credentials SET code_ciphertext=NULL, last_error=?2, updated_at=?3 WHERE id=?1',
      [ID, reason(e), at], { entity: 'drive_credentials', entityId: ID, action: 'link_failed', after: { error: reason(e) } });
    return { cursor: 'failed', done: true };
  }
};
