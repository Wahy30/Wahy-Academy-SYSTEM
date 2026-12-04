// Ahmed 29 Nov 2026: link Google Drive from the settings screen. Google is simulated; fictional values only.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildRuntime } from '../src/worker/registry';
import { MODULES } from '../src/worker/modules';
import { runJobBatch } from '../src/worker/jobs';
import { b64url } from '../src/shared/crypto';
import { DRIVE_LINK_JOB, DRIVE_ROOT_FOLDER, resolveDriveConfig } from '../src/modules/core/drive-link';
import { call } from './support/harness';
import { resetFamilies } from './support/families-harness';
import type { Env } from '../src/worker/env';

const rt = buildRuntime(MODULES);
const KEY = b64url(new Uint8Array(32).fill(41)), BKEY = b64url(new Uint8Array(32).fill(42));
// منطق الربط بيتجرب كإنتاج (Drive إنتاج-بس بعد Dot 14 — الحارس ليه اختباره)
const e: Env = { ...env, APP_ENV: 'production', INTEGRATION_ENC_KEY: KEY, BACKUP_ENC_KEY: BKEY, GDRIVE_CLIENT_ID: undefined, GDRIVE_CLIENT_SECRET: undefined, GDRIVE_REFRESH_TOKEN: undefined, GDRIVE_FOLDER_ID: undefined };
const CLIENT = '123456789-fictionalclientabc.apps.googleusercontent.com', SECRET = 'GOCSPX-fictional-secret-1';
const req = (method: string, path: string, body?: unknown, over: Partial<Parameters<typeof call>[3]> = {}) => call(rt, method, '/api/settings/backup' + path, { role: 'owner', body, envOverride: e, ...over });
const row = () => env.DB.prepare("SELECT * FROM drive_credentials WHERE id='gdrive'").first<Record<string, string | null>>();
let google: { token: number; exchange: (body: URLSearchParams) => Response };
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } });
function fakeGoogle() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input)), b = new URLSearchParams(String(init?.body ?? ''));
    expect(['oauth2.googleapis.com', 'www.googleapis.com']).toContain(url.host); // no call can escape the stub
    expect(init?.redirect).toBe('manual'); // Workers throw on redirect: 'error'
    if (url.host === 'oauth2.googleapis.com' && b.get('grant_type') === 'authorization_code') return google.exchange(b);
    if (url.host === 'oauth2.googleapis.com') { google.token++; return json({ access_token: 'fake-access' }); }
    if (url.pathname === '/drive/v3/files' && (init?.method ?? 'GET') === 'GET') return json({ files: [] });
    if (url.pathname === '/drive/v3/files') { expect(JSON.parse(String(init?.body))).toMatchObject({ name: DRIVE_ROOT_FOLDER, parents: ['root'] }); return json({ id: 'rootFolderFictional01' }); }
    throw new Error('unexpected ' + url);
  });
}
async function startAndReturn() {
  expect((await req('POST', '/google/client', { client_id: CLIENT, client_secret: SECRET })).status).toBe(200);
  const s = await req('POST', '/google/start', { redirect_uri: 'https://wahy.test/' }, {});
  expect(s.status).toBe(200);
  const url = new URL(((await s.json()) as { url: string }).url);
  expect(url.host).toBe('accounts.google.com');
  expect(url.searchParams.get('client_id')).toBe(CLIENT);
  expect(url.searchParams.get('redirect_uri')).toBe('https://wahy.test/');
  expect(url.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/drive.file');
  expect(url.searchParams.get('access_type')).toBe('offline');
  return url.searchParams.get('state')!;
}
const finish = (state: string, code = '4/fictional-code-abc') => req('POST', '/google/finish', { code, state }, {});

beforeEach(async () => {
  await resetFamilies();
  await env.DB.batch([env.DB.prepare('DELETE FROM drive_credentials'), env.DB.prepare('DELETE FROM jobs WHERE type=?1').bind(DRIVE_LINK_JOB)]);
  google = { token: 0, exchange: (b) => { expect(b.get('code')).toBe('4/fictional-code-abc'); expect(b.get('client_secret')).toBe(SECRET); return json({ refresh_token: 'fictional-refresh', access_token: 'x' }); } };
});
afterEach(() => vi.restoreAllMocks());

it('owner links Drive from the screen: client, consent, code -> job -> refresh token + folder; backup uses it', async () => {
  const spy = fakeGoogle();
  const state = await startAndReturn();
  expect(spy).not.toHaveBeenCalled();
  const f = await finish(state);
  expect(f.status).toBe(200);
  // Google is called by the job started after the reply (or by the Cron), never by the request itself.
  const r1 = (await row())!;
  expect(JSON.stringify(r1)).not.toContain('fictional-code');
  expect(JSON.stringify(r1)).not.toContain(SECRET);
  await runJobBatch(e, rt, r1.link_job_id!);
  expect((await env.DB.prepare('SELECT status FROM jobs WHERE id=?1').bind(r1.link_job_id).first<{ status: string }>())!.status).toBe('done');
  const r2 = (await row())!;
  expect(r2.folder_id).toBe('rootFolderFictional01');
  expect(r2.code_ciphertext).toBeNull();
  expect(r2.linked_by).toBe('u_owner');
  expect(JSON.stringify(r2)).not.toContain('fictional-refresh');
  expect(await resolveDriveConfig(e)).toEqual({ clientId: CLIENT, clientSecret: SECRET, refreshToken: 'fictional-refresh', folderId: 'rootFolderFictional01' });
  const st = await (await req('GET', '')).json() as { configured: boolean; link: { linked: boolean; source: string } };
  expect(st.configured).toBe(true);
  expect(st.link).toMatchObject({ linked: true, source: 'screen' });
  const logs = JSON.stringify((await env.DB.prepare('SELECT * FROM audit_log').all()).results) + JSON.stringify((await env.DB.prepare('SELECT * FROM jobs').all()).results);
  for (const s of [SECRET, 'fictional-refresh', 'fictional-code', state]) expect(logs).not.toContain(s);
  expect((await req('POST', '/google/unlink', {})).status).toBe(200);
  expect(await resolveDriveConfig(e)).toBeNull();
});

it('owner only; wrong, reused or expired state is refused; return address must be this site', async () => {
  for (const role of ['admin', 'marketing', 'sales', 'teacher', 'coordinator'] as const) expect((await req('POST', '/google/client', { client_id: CLIENT, client_secret: SECRET }, { role })).status).toBe(403);
  expect((await req('POST', '/google/client', { client_id: 'not-a-client', client_secret: SECRET })).status).toBe(400);
  const state = await startAndReturn();
  expect((await req('POST', '/google/start', { redirect_uri: 'https://evil.invalid/' }, {})).status).toBe(400);
  expect((await finish(b64url(new Uint8Array(32).fill(1)))).status).toBe(409);
  expect((await finish(state)).status).toBe(200);
  expect((await finish(state)).status).toBe(409); // single use
  const s2 = await startAndReturn();
  await env.DB.prepare("UPDATE drive_credentials SET state_expires_at='2000-01-01T00:00:00.000Z'").run();
  expect((await finish(s2)).status).toBe(409);
});

it('a refused code is recorded once for the screen, never retried, and leaves backup unlinked', async () => {
  const spy = fakeGoogle();
  google.exchange = () => json({ error: 'invalid_grant' }, 400);
  const state = await startAndReturn();
  await finish(state);
  const id = (await row())!.link_job_id!;
  await runJobBatch(e, rt, id);
  expect((await env.DB.prepare('SELECT status FROM jobs WHERE id=?1').bind(id).first<{ status: string }>())!.status).toBe('done');
  const r = (await row())!;
  expect(r.code_ciphertext).toBeNull();
  expect(r.refresh_token_ciphertext).toBeNull();
  expect(r.last_error).toContain('جوجل رفض');
  expect(spy).toHaveBeenCalledTimes(1);
  const st = await (await req('GET', '')).json() as { configured: boolean; link: { error: string | null } };
  expect(st.configured).toBe(false);
  expect(st.link.error).toContain('جوجل رفض');
});
