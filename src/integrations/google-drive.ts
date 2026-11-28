// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Google Drive backup transport (T02-07). OAuth refresh-token flow + resumable upload.
// Fail closed on any malformed response; no token or file content in errors.
import type { Env } from '../worker/env';

export interface DriveUploadSession {
  uploadUrl: string;
}
export interface GoogleDriveClient {
  /** Start a resumable upload for a new file in the configured folder. */
  createSession(fileName: string): Promise<DriveUploadSession>;
  /**
   * Upload one chunk. Non-final chunks MUST be multiples of 256 KiB and pass total=null.
   * The final chunk declares the real total and returns the new file id.
   */
  uploadChunk(session: DriveUploadSession, chunk: Uint8Array, start: number, total: number | null, final: boolean): Promise<{ fileId?: string }>;
}
export interface GoogleDriveConfig {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  folderId: string;
}

const bad = (): never => { throw Error('google drive backup unavailable'); };

export function driveConfig(env: Env): GoogleDriveConfig | null {
  const id = env.GOOGLE_OAUTH_CLIENT_ID, secret = env.GOOGLE_OAUTH_CLIENT_SECRET,
    token = env.GOOGLE_OAUTH_REFRESH_TOKEN, folder = env.GOOGLE_DRIVE_FOLDER_ID;
  const ok = (v: unknown, max: number): v is string => typeof v === 'string' && v.length >= 1 && v.length <= max && !/[\r\n]/.test(v);
  if (!ok(id, 256) || !ok(secret, 256) || !ok(token, 2048) || !ok(folder, 256)) return null;
  return { clientId: id, clientSecret: secret, refreshToken: token, folderId: folder };
}
/** Live upload only on real deployments, explicitly enabled, with full config. */
export const driveBackupReady = (env: Env): boolean =>
  (env.APP_ENV === 'staging' || env.APP_ENV === 'production') && env.BACKUP_DRIVE_ENABLED === 'true' && driveConfig(env) !== null;

async function readSmallJson(response: Response): Promise<Record<string, unknown>> {
  if (!response.body) return bad();
  const reader = response.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
  let length = 0, body = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 64 * 1024) { void reader.cancel().catch(() => {}); return bad(); }
      body += decoder.decode(value, { stream: true });
    }
  } finally { reader.releaseLock(); }
  let v: unknown;
  try { v = JSON.parse(body + decoder.decode()); } catch { return bad(); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return bad();
  return v as Record<string, unknown>;
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 15000);
  try { return await fetch(url, { ...init, redirect: 'error', signal: controller.signal }); }
  catch { return bad(); }
  finally { clearTimeout(timer); }
}

export function liveDriveClient(config: GoogleDriveConfig): GoogleDriveClient {
  let cached: { token: string; expiresAt: number } | null = null;
  const accessToken = async (): Promise<string> => {
    if (cached && cached.expiresAt > Date.now() + 60000) return cached.token;
    const response = await fetchWithTimeout('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({
        client_id: config.clientId, client_secret: config.clientSecret,
        refresh_token: config.refreshToken, grant_type: 'refresh_token',
      }).toString(),
    });
    if (!response.ok) return bad();
    const r = await readSmallJson(response);
    const token = r.access_token, expires = r.expires_in;
    if (typeof token !== 'string' || token.length < 8 || token.length > 4096 || /[\r\n]/.test(token)) return bad();
    if (typeof expires !== 'number' || !Number.isFinite(expires) || expires < 60 || expires > 86400) return bad();
    cached = { token, expiresAt: Date.now() + expires * 1000 };
    return token;
  };
  return {
    async createSession(fileName) {
      if (!/^wahy-backup-[0-9]{4}-[0-9]{2}-[0-9]{2}\.sql$/.test(fileName)) return bad();
      const token = await accessToken();
      const response = await fetchWithTimeout('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-type': 'application/sql' },
        body: JSON.stringify({ name: fileName, parents: [config.folderId] }),
      });
      if (!response.ok) return bad();
      const uploadUrl = response.headers.get('location');
      if (!uploadUrl || !uploadUrl.startsWith('https://www.googleapis.com/upload/drive/v3/files')) return bad();
      return { uploadUrl };
    },
    async uploadChunk(session, chunk, start, total, isFinal) {
      if (chunk.byteLength < 1) return bad();
      if (!isFinal && (total !== null || chunk.byteLength % 262144 !== 0)) return bad();
      if (isFinal && (typeof total !== 'number' || !Number.isSafeInteger(total) || total < start + chunk.byteLength)) return bad();
      const token = await accessToken();
      const range = 'bytes ' + start + '-' + (start + chunk.byteLength - 1) + '/' + (isFinal ? String(total) : '*');
      const response = await fetchWithTimeout(session.uploadUrl, {
        method: 'PUT',
        headers: { authorization: 'Bearer ' + token, 'content-range': range, 'content-type': 'application/sql' },
        body: chunk as unknown as BodyInit,
      });
      if (!isFinal) {
        // 308 Resume Incomplete is the only acceptable non-final answer.
        if (response.status !== 308) return bad();
        return {};
      }
      if (!response.ok) return bad();
      const r = await readSmallJson(response);
      const id = r.id;
      if (typeof id !== 'string' || id.length < 1 || id.length > 256) return bad();
      return { fileId: id };
    },
  };
}
