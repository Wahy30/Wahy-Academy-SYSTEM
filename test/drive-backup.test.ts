// Ahmed 29 Nov 2026: Google Drive backup copy. Google is simulated in memory; no network, fictional data only.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { b64url, decryptSecret } from '../src/shared/crypto';
import { BACKUP_AAD, BACKUP_STATUS_KEY, DRIVE_BACKUP_JOB, queueDriveBackup, readBackupStatus, runDriveBackup } from '../src/modules/core/drive-backup';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/core/module';
import type { JobRecord } from '../src/contracts/module';
import { req, resetFamilies } from './support/families-harness';

const KEY = b64url(crypto.getRandomValues(new Uint8Array(32)));
// منطق النسخ نفسه بيتجرب كأنه إنتاج (Drive بقى إنتاج-بس — حارس staging ليه اختباره في staging-outbound-guard)
const configured = { ...env, APP_ENV: 'production' as const, GDRIVE_CLIENT_ID: 'fake-client', GDRIVE_CLIENT_SECRET: 'fake-secret', GDRIVE_REFRESH_TOKEN: 'fake-refresh', GDRIVE_FOLDER_ID: 'rootFolder000001', BACKUP_ENC_KEY: KEY };
type File = { id: string; name: string; parent: string; folder: boolean; body: string; trashed: boolean };
let files: File[] = [], calls: string[] = [];
function fakeDrive() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input)), method = init?.method ?? 'GET'; calls.push(method + ' ' + url.host + url.pathname);
    const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (url.host === 'oauth2.googleapis.com') return json({ access_token: 'fake-access' });
    if (url.pathname.startsWith('/upload/')) {
      const body = String(init?.body), meta = JSON.parse(body.split('\r\n\r\n')[1]!.split('\r\n')[0]!), content = body.split('\r\n\r\n')[2]!.split('\r\n--')[0]!;
      const f = { id: 'file' + String(files.length).padStart(10, '0'), name: meta.name, parent: meta.parents[0], folder: false, body: content, trashed: false }; files.push(f); return json({ id: f.id, name: f.name });
    }
    if (method === 'PATCH') { const id = url.pathname.split('/').pop()!; files.find((f) => f.id === id)!.trashed = true; return json({}); }
    if (method === 'POST') { const m = JSON.parse(String(init?.body)); const f = { id: 'fold' + String(files.length).padStart(10, '0'), name: m.name, parent: m.parents[0], folder: true, body: '', trashed: false }; files.push(f); return json({ id: f.id }); }
    const q = url.searchParams.get('q') ?? '', parent = /'([^']+)' in parents/.exec(q)![1], exact = /^name='([^']+)'/.exec(q)?.[1];
    const list = files.filter((f) => f.folder && !f.trashed && f.parent === parent && (exact ? f.name === exact : f.name.includes('wahy-backup-'))).sort((a, b) => b.name.localeCompare(a.name));
    return json({ files: list.map((f) => ({ id: f.id, name: f.name })) });
  });
}
const tx = (now: Date) => new TxImpl({ db: env.DB, module: def, actor: 'cron:test', now: () => now });
async function runAll(now: Date, e = configured) {
  const job = await env.DB.prepare("SELECT * FROM jobs WHERE type=?1 AND status IN ('queued','running') ORDER BY created_at DESC LIMIT 1").bind(DRIVE_BACKUP_JOB).first<any>();
  let rec: JobRecord = { id: job.id, type: job.type, cursor: null, payload: JSON.parse(job.payload_json), progress: 0, attempts: 0 }, n = 0;
  for (;;) {
    const t = tx(now), r = await runDriveBackup(rec, { env: e, tx: t, now });
    await t.commit(); n++;
    await env.DB.prepare("UPDATE jobs SET cursor=?2, status=?3, updated_at=?4 WHERE id=?1").bind(rec.id, r.cursor, r.done ? 'done' : 'running', now.toISOString()).run();
    if (r.done) return n;
    rec = { ...rec, cursor: r.cursor };
    if (n > 500) throw new Error('backup did not finish');
  }
}
const setting = (key: string, v: number) => env.DB.prepare(`INSERT INTO settings (id, key, value_json, created_at, updated_at) VALUES (?1, ?1, ?2, ?3, ?3) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`).bind(key, String(v), new Date().toISOString()).run();

beforeEach(async () => {
  await resetFamilies(); files = []; calls = [];
  await env.DB.prepare("DELETE FROM settings WHERE key IN ('general.backup_drive_enabled','general.backup_every_days','general.backup_keep_count',?1)").bind(BACKUP_STATUS_KEY).run();
  await env.DB.prepare('DELETE FROM jobs WHERE type=?1').bind(DRIVE_BACKUP_JOB).run();
});
afterEach(() => vi.restoreAllMocks());

describe('google drive backup', () => {
  it('stays off by default and never calls Google', async () => {
    const spy = fakeDrive(), now = new Date('2026-12-01T03:00:00Z'), t = tx(now);
    expect(await queueDriveBackup({ env: configured, tx: t, now })).toBe('disabled'); await t.commit();
    expect(spy).not.toHaveBeenCalled();
  });
  it('enabled without secrets records "not configured" and queues nothing', async () => {
    await setting('general.backup_drive_enabled', 1);
    const now = new Date('2026-12-01T03:00:00Z'), t = tx(now);
    expect(await queueDriveBackup({ env, tx: t, now })).toBe('not_configured'); await t.commit();
    expect((await readBackupStatus(env.DB))?.status).toBe('not_configured');
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM jobs WHERE type=?1').bind(DRIVE_BACKUP_JOB).first('n')).toBe(0);
  });
  it('copies the schema and every row of every table, encrypted, then is not due again the same day', async () => {
    fakeDrive(); await setting('general.backup_drive_enabled', 1);
    const now = new Date('2026-12-01T03:00:00Z');
    let t = tx(now); expect(await queueDriveBackup({ env: configured, tx: t, now })).toBe('queued'); await t.commit();
    t = tx(now); expect(await queueDriveBackup({ env: configured, tx: t, now })).toBe('already_running'); await t.commit();
    await runAll(now);
    const folder = files.find((f) => f.folder)!;
    expect(folder.name).toBe('wahy-backup-2026-12-01');
    const parts = files.filter((f) => !f.folder && f.parent === folder.id);
    expect(parts[0]!.name).toBe('wahy-backup-2026-12-01-part-0000.json.enc');
    for (const p of parts) expect(p.body).toMatch(/^v1\./);
    const opened = await Promise.all(parts.map(async (p) => JSON.parse(new TextDecoder().decode(await decryptSecret(p.body, KEY, BACKUP_AAD)))));
    expect(opened[0].schema.some((s: { name: string }) => s.name === 'families')).toBe(true);
    const rows: Record<string, unknown[]> = {};
    for (const o of opened.slice(1)) for (const [name, v] of Object.entries(o.tables as Record<string, { rows: unknown[] }>)) (rows[name] ??= []).push(...v.rows);
    const tables = (await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all<{ name: string }>()).results;
    for (const { name } of tables) {
      if (name === 'settings' || name === 'jobs' || name === 'audit_log') continue; // written by the backup itself while it runs
      const count = await env.DB.prepare(`SELECT COUNT(*) AS n FROM "${name}"`).first<number>('n');
      expect(rows[name]?.length ?? 0, name).toBe(count);
    }
    expect(rows.users!.length).toBeGreaterThan(0);
    expect((await readBackupStatus(env.DB))).toMatchObject({ status: 'done', date: '2026-12-01', files: parts.length });
    t = tx(now); expect(await queueDriveBackup({ env: configured, tx: t, now })).toBe('not_due'); await t.commit();
    const next = new Date('2026-12-02T03:00:00Z'); t = tx(next);
    expect(await queueDriveBackup({ env: configured, tx: t, now: next })).toBe('queued'); await t.commit();
  });
  it('keeps only the configured number of backup folders', async () => {
    fakeDrive(); await setting('general.backup_drive_enabled', 1); await setting('general.backup_keep_count', 2);
    for (const day of ['2026-12-01', '2026-12-02', '2026-12-03']) {
      const now = new Date(day + 'T03:00:00Z'), t = tx(now);
      expect(await queueDriveBackup({ env: configured, tx: t, now })).toBe('queued'); await t.commit();
      await runAll(now);
    }
    expect(files.filter((f) => f.folder && !f.trashed).map((f) => f.name).sort()).toEqual(['wahy-backup-2026-12-02', 'wahy-backup-2026-12-03']);
  });
  it('status route shows which secrets are missing without exposing values; owner-only; manual run needs secrets', async () => {
    const r = await req('GET', '/settings/backup', 'owner');
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ enabled: false, configured: false, every_days: 1, keep_count: 14 });
    expect(r.json.missing).toContain('BACKUP_ENC_KEY');
    for (const role of ['admin', 'sales', 'marketing', 'coordinator', 'teacher'] as const) expect((await req('GET', '/settings/backup', role)).status).toBe(403); // QA-I39: owner-only
    expect((await req('POST', '/settings/backup/run', 'owner', {})).status).toBe(409);
    const ok = await req('GET', '/settings/backup', 'owner', undefined, { APP_ENV: 'production', GDRIVE_CLIENT_ID: 'x', GDRIVE_CLIENT_SECRET: 'y', GDRIVE_REFRESH_TOKEN: 'z', GDRIVE_FOLDER_ID: 'rootFolder000001', BACKUP_ENC_KEY: KEY });
    expect(ok.json).toMatchObject({ configured: true, missing: [] });
    expect(JSON.stringify(ok.json)).not.toMatch(/rootFolder|"x"|"y"|"z"/);
  });
  it('owner-only backup (walkthrough rule): admin cannot run a backup or change backup settings', async () => {
    expect((await req('POST', '/settings/backup/run', 'admin', {})).status).toBe(403);
    for (const key of ['general.backup_drive_enabled', 'general.backup_every_days', 'general.backup_keep_count']) {
      expect((await req('PATCH', '/settings/config/' + key, 'admin', { value: 1, expected_value: 0, reason: 'محاولة إدارة' })).status).toBe(403);
    }
    // المالك يقدر يغيّرها عادي
    expect((await req('PATCH', '/settings/config/general.backup_every_days', 'owner', { value: 2, expected_value: 1, reason: 'تغيير المالك' })).status).toBe(200);
    expect((await req('PATCH', '/settings/config/general.backup_every_days', 'owner', { value: 1, expected_value: 2, reason: 'رجوع للافتراضي' })).status).toBe(200);
  });
});

// Dot على 87748b6: الـ backup كان بيرمي بايتات الـ BLOB — لوجو الأكاديمية بيتخزن base64 بعلامة __blob_b64.
it('academy_assets BLOB bytes survive the backup as marked base64', async () => {
  fakeDrive(); await setting('general.backup_drive_enabled', 1);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 250]);
  const at = new Date().toISOString();
  await env.DB.prepare("INSERT INTO academy_assets (id, kind, mime, bytes, byte_size, created_at, created_by, updated_by, updated_at) VALUES ('01LOGOTEST0000000000000001', 'logo', 'image/png', ?1, ?2, ?3, 'u_owner', 'u_owner', ?3)").bind(png.buffer, png.byteLength, at).run();
  const now = new Date('2026-12-01T03:00:00Z');
  let t = tx(now); expect(await queueDriveBackup({ env: configured, tx: t, now })).toBe('queued'); await t.commit();
  await runAll(now);
  const folder = files.find((f) => f.folder)!;
  const parts = files.filter((f) => !f.folder && f.parent === folder.id);
  const opened = await Promise.all(parts.map(async (p) => JSON.parse(new TextDecoder().decode(await decryptSecret(p.body, KEY, BACKUP_AAD)))));
  const rows: Record<string, unknown[]> = {};
  for (const o of opened.slice(1)) for (const [name, v] of Object.entries(o.tables as Record<string, { rows: unknown[] }>)) (rows[name] ??= []).push(...v.rows);
  const row = (rows.academy_assets as Record<string, unknown>[]).find((r) => r.id === '01LOGOTEST0000000000000001')!;
  const marked = row.bytes as { __blob_b64: string };
  expect(typeof marked.__blob_b64).toBe('string');
  expect(Uint8Array.from(atob(marked.__blob_b64), (ch) => ch.charCodeAt(0))).toEqual(png);
});
