import { productionOutboundOnly } from './outbound-guard';
// Ahmed 29 Nov 2026: automatic backup copy to the owner's Google Drive (free; no R2, CLAUDE.md v2.2).
// The only place that talks to Google. Credentials come either from wrangler secrets
//   GDRIVE_CLIENT_ID, GDRIVE_CLIENT_SECRET, GDRIVE_REFRESH_TOKEN (owner OAuth consent, scope drive.file), GDRIVE_FOLDER_ID,
// or (Ahmed 29 Nov 2026) from the settings screen link, stored encrypted in drive_credentials (core/drive-link.ts).
import type { Env } from '../worker/env';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name';
const TIMEOUT_MS = 20_000;
const ID = /^[A-Za-z0-9_-]{10,200}$/;

export interface DriveConfig { clientId: string; clientSecret: string; refreshToken: string; folderId: string }
export function driveConfig(env: Env): DriveConfig | null {
  if (!productionOutboundOnly(env)) return null; // Drive إنتاج-بس: staging مقفول حتى مع السويتش (ولا نسخة على فولدر الإنتاج)
  const c = { clientId: env.GDRIVE_CLIENT_ID ?? '', clientSecret: env.GDRIVE_CLIENT_SECRET ?? '', refreshToken: env.GDRIVE_REFRESH_TOKEN ?? '', folderId: env.GDRIVE_FOLDER_ID ?? '' };
  return c.clientId && c.clientSecret && c.refreshToken && ID.test(c.folderId) ? c : null;
}
async function call(url: string, init: RequestInit): Promise<Record<string, unknown>> {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    // Workers reject redirect: 'error'; 'manual' + refusing 3xx keeps the same guarantee.
    const r = await fetch(url, { ...init, redirect: 'manual', signal: controller.signal });
    if (r.status >= 300 && r.status < 400) { await r.body?.cancel().catch(() => {}); throw new Error('google drive ' + r.status); }
    const text = await r.text();
    if (!r.ok) throw new Error('google drive ' + r.status);
    return text ? JSON.parse(text) as Record<string, unknown> : {};
  } catch (e) {
    // Never echo Google's body: it can contain request details.
    throw new Error(e instanceof Error && /^google drive \d+$/.test(e.message) ? e.message : 'google drive unavailable');
  } finally { clearTimeout(timer); }
}
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export function driveConsentUrl(clientId: string, redirectUri: string, state: string): string {
  return AUTH_URL + '?' + new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: DRIVE_SCOPE, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false', state });
}
/** One-time code from the consent redirect -> long-lived refresh token. */
export async function driveExchangeCode(clientId: string, clientSecret: string, code: string, redirectUri: string): Promise<string> {
  const body = new URLSearchParams({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri, grant_type: 'authorization_code' });
  const r = await call(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  if (typeof r.refresh_token !== 'string' || !r.refresh_token) throw new Error('google drive refresh token missing');
  return r.refresh_token;
}
export async function driveAccessToken(c: DriveConfig): Promise<string> {
  const body = new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, refresh_token: c.refreshToken, grant_type: 'refresh_token' });
  const r = await call(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  if (typeof r.access_token !== 'string' || !r.access_token) throw new Error('google drive token unavailable');
  return r.access_token;
}
const q = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
/** Finds or creates a child folder by exact name (idempotent across retries). */
export async function driveFolder(token: string, parentId: string, name: string): Promise<string> {
  const query = `name='${q(name)}' and '${q(parentId)}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  const found = await call(FILES_URL + '?' + new URLSearchParams({ q: query, fields: 'files(id)', pageSize: '1' }), { headers: { Authorization: 'Bearer ' + token } });
  const first = Array.isArray(found.files) ? found.files[0] as { id?: unknown } | undefined : undefined;
  if (first && typeof first.id === 'string' && ID.test(first.id)) return first.id;
  const made = await call(FILES_URL + '?fields=id', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ name, parents: [parentId], mimeType: 'application/vnd.google-apps.folder' }) });
  if (typeof made.id !== 'string' || !ID.test(made.id)) throw new Error('google drive folder unavailable');
  return made.id;
}
export async function driveUpload(token: string, folderId: string, name: string, content: string): Promise<string> {
  const boundary = 'wahy' + crypto.randomUUID().replace(/-/g, '');
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [folderId] })}\r\n--${boundary}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${content}\r\n--${boundary}--`;
  const r = await call(UPLOAD_URL, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'multipart/related; boundary=' + boundary }, body });
  if (typeof r.id !== 'string') throw new Error('google drive upload unavailable');
  return r.id;
}
/** Backup folders under the root, newest name first (names are wahy-backup-YYYY-MM-DD). */
export async function driveBackupFolders(token: string, parentId: string): Promise<{ id: string; name: string }[]> {
  const query = `'${q(parentId)}' in parents and mimeType='application/vnd.google-apps.folder' and name contains 'wahy-backup-' and trashed=false`;
  const r = await call(FILES_URL + '?' + new URLSearchParams({ q: query, fields: 'files(id,name)', pageSize: '200', orderBy: 'name desc' }), { headers: { Authorization: 'Bearer ' + token } });
  return (Array.isArray(r.files) ? r.files : []).filter((f): f is { id: string; name: string } => !!f && typeof (f as { id?: unknown }).id === 'string' && typeof (f as { name?: unknown }).name === 'string');
}
export async function driveTrash(token: string, id: string): Promise<void> {
  if (!ID.test(id)) throw new Error('google drive id invalid');
  await call(FILES_URL + '/' + id, { method: 'PATCH', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
}
