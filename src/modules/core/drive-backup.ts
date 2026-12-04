// Ahmed 29 Nov 2026: automatic, encrypted backup copy to the owner's Google Drive, controlled from settings.
// D1 Time Travel stays the primary restore path (point in time, 30 days). This copy is off-site and kept N days.
// Small batches through the jobs table (CPU rule, CLAUDE.md §5); Google is reached only through src/integrations.
import type { DailyHook, HandlerCtx, JobRecord, JobRunner } from '../../contracts/module';
import { readConfigs } from '../../config/read';
import { encryptSecret, fromB64url } from '../../shared/crypto';
import { addDays, cairoToday } from '../../shared/time';
import { ulid } from '../../shared/ulid';
import { resolveDriveConfig } from './drive-link';
import { driveAccessToken, driveBackupFolders, driveFolder, driveTrash, driveUpload } from '../../integrations/google-drive';
import type { Env } from '../../worker/env';

export const DRIVE_BACKUP_JOB = 'core.driveBackup';
export const BACKUP_STATUS_KEY = 'system.backup.drive_status';
export const BACKUP_AAD = 'wahy-drive-backup-v1';
export const BACKUP_KEYS = ['general.backup_drive_enabled', 'general.backup_every_days', 'general.backup_keep_count'] as const;
const ROW_BUDGET = 600, TABLES_PER_BATCH = 25;
export interface BackupStatus { status: 'not_configured' | 'queued' | 'running' | 'done' | 'failed'; date: string | null; started_at: string | null; finished_at: string | null; files: number; rows: number; error: string | null }
interface Cursor { folder: string; t: number; off: number; part: number; rows: number }

export const backupKeyValid = (env: Env) => { try { return typeof env.BACKUP_ENC_KEY === 'string' && fromB64url(env.BACKUP_ENC_KEY).length === 32 && env.BACKUP_ENC_KEY !== env.TOTP_ENC_KEY && env.BACKUP_ENC_KEY !== env.INTEGRATION_ENC_KEY; } catch { return false; } };
export const backupConfigured = async (env: Env) => backupKeyValid(env) && !!(await resolveDriveConfig(env));
export async function readBackupStatus(db: D1Database): Promise<BackupStatus | null> {
  const r = await db.prepare('SELECT value_json FROM settings WHERE key=?1 AND deleted_at IS NULL').bind(BACKUP_STATUS_KEY).first<{ value_json: string }>();
  let s: BackupStatus | null = null;
  try { s = r ? JSON.parse(r.value_json) as BackupStatus : null; } catch { s = null; }
  if (s && (s.status === 'queued' || s.status === 'running')) {
    const j = await db.prepare('SELECT status, error FROM jobs WHERE type=?1 ORDER BY created_at DESC LIMIT 1').bind(DRIVE_BACKUP_JOB).first<{ status: string; error: string | null }>();
    if (j?.status === 'failed') s = { ...s, status: 'failed', error: (j.error ?? 'backup failed').slice(0, 120) };
  }
  return s;
}
function writeStatus(ctx: HandlerCtx, s: BackupStatus) {
  const at = ctx.now.toISOString();
  ctx.tx.run(`INSERT INTO settings (id, key, value_json, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, deleted_at = NULL, updated_at = excluded.updated_at`, [ulid(), BACKUP_STATUS_KEY, JSON.stringify(s), at],
  { entity: 'settings', entityId: BACKUP_STATUS_KEY, action: 'backup_status', after: { status: s.status, date: s.date, files: s.files, rows: s.rows } });
}
const pendingJob = (db: D1Database) => db.prepare("SELECT id FROM jobs WHERE type=?1 AND status IN ('queued','running') LIMIT 1").bind(DRIVE_BACKUP_JOB).first();

/** Queues today's backup when enabled, configured and due. Safe to run twice: a queued or running backup blocks a second one. */
export async function queueDriveBackup(ctx: HandlerCtx, force = false): Promise<'disabled' | 'not_configured' | 'not_due' | 'already_running' | 'queued'> {
  const cfg = await readConfigs(ctx.env.DB, BACKUP_KEYS), today = cairoToday(ctx.now), last = await readBackupStatus(ctx.env.DB);
  if (!force && cfg['general.backup_drive_enabled'] !== 1) return 'disabled';
  if (!(await backupConfigured(ctx.env))) {
    if (last?.status !== 'not_configured') writeStatus(ctx, { status: 'not_configured', date: last?.date ?? null, started_at: null, finished_at: null, files: 0, rows: 0, error: null });
    return 'not_configured';
  }
  if (await pendingJob(ctx.env.DB)) return 'already_running';
  if (!force && last?.status === 'done' && last.date && today < addDays(last.date, cfg['general.backup_every_days'])) return 'not_due';
  ctx.tx.enqueueJob(DRIVE_BACKUP_JOB, { date: today });
  writeStatus(ctx, { status: 'queued', date: today, started_at: ctx.now.toISOString(), finished_at: null, files: 0, rows: 0, error: null });
  return 'queued';
}
export const driveBackupDaily: DailyHook = async (ctx) => { await queueDriveBackup(ctx); };

/** Every user table, schema included, so a restore needs nothing but these files and the key. */
async function tables(db: D1Database): Promise<string[]> {
  return (await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name").all<{ name: string }>()).results.map((r) => r.name);
}
const quote = (name: string) => '"' + name.replace(/"/g, '""') + '"';
async function seal(env: Env, value: unknown) { return encryptSecret(new TextEncoder().encode(JSON.stringify(value)), env.BACKUP_ENC_KEY, BACKUP_AAD); }
const partName = (date: string, part: number) => `wahy-backup-${date}-part-${String(part).padStart(4, '0')}.json.enc`;

export const runDriveBackup: JobRunner = async (job: JobRecord, ctx: HandlerCtx) => {
  const env = ctx.env, db = env.DB, cfg = await resolveDriveConfig(env), payload = job.payload as { date?: unknown } | null;
  const date = typeof payload?.date === 'string' ? payload.date : cairoToday(ctx.now);
  const prev = await readBackupStatus(db);
  if (!cfg || !backupKeyValid(env)) { writeStatus(ctx, { status: 'not_configured', date, started_at: prev?.started_at ?? null, finished_at: null, files: 0, rows: 0, error: null }); return { cursor: null, done: true }; }
  try {
    const token = await driveAccessToken(cfg);
    if (job.cursor === null) {
      const folder = await driveFolder(token, cfg.folderId, 'wahy-backup-' + date);
      const schema = (await db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'view' THEN 2 ELSE 3 END, name").all()).results;
      await driveUpload(token, folder, partName(date, 0), await seal(env, { v: 1, date, part: 0, schema }));
      writeStatus(ctx, { status: 'running', date, started_at: prev?.started_at ?? ctx.now.toISOString(), finished_at: null, files: 1, rows: 0, error: null });
      return { cursor: JSON.stringify({ folder, t: 0, off: 0, part: 1, rows: 0 } satisfies Cursor), done: false, processed: 0 };
    }
    const c = JSON.parse(job.cursor) as Cursor, names = await tables(db), out: Record<string, { offset: number; rows: unknown[] }> = {};
    let budget = ROW_BUDGET, t = c.t, off = c.off, visited = 0, taken = 0;
    while (t < names.length && budget > 0 && visited < TABLES_PER_BATCH) {
      const name = names[t]!;
      let rows = (await db.prepare(`SELECT * FROM ${quote(name)} ORDER BY rowid LIMIT ?1 OFFSET ?2`).bind(budget, off).all()).results as Record<string, unknown>[];
      // الـ BLOB (لوجو الأكاديمية) مبينج JSON.stringify — بيتخزن base64 بعلامة واضحة وبيرجع X'..' في الـ restore.
      if (name === 'academy_assets') rows = rows.map((r) => { const b = r.bytes; const u8 = b instanceof ArrayBuffer ? new Uint8Array(b) : b instanceof Uint8Array ? b : Array.isArray(b) ? Uint8Array.from(b as number[]) : null; let b64: string | null = null; if (u8) { let bin = ''; for (let o = 0; o < u8.byteLength; o += 8192) bin += String.fromCharCode(...u8.subarray(o, o + 8192)); b64 = btoa(bin); } return { ...r, bytes: b64 ? { __blob_b64: b64 } : null }; });
      out[name] = { offset: off, rows }; budget -= rows.length; taken += rows.length; visited++;
      if (rows.length < ROW_BUDGET && budget > 0) { t++; off = 0; } else off += rows.length;
    }
    await driveUpload(token, c.folder, partName(date, c.part), await seal(env, { v: 1, date, part: c.part, tables: out }));
    const finished = t >= names.length, total = c.rows + taken;
    if (finished) {
      const keep = (await readConfigs(db, BACKUP_KEYS))['general.backup_keep_count'];
      for (const f of (await driveBackupFolders(token, cfg.folderId)).slice(keep)) await driveTrash(token, f.id);
    }
    writeStatus(ctx, { status: finished ? 'done' : 'running', date, started_at: prev?.started_at ?? null, finished_at: finished ? ctx.now.toISOString() : null, files: c.part + 1, rows: total, error: null });
    return { cursor: finished ? null : JSON.stringify({ folder: c.folder, t, off, part: c.part + 1, rows: total } satisfies Cursor), done: finished, processed: taken };
  } catch (e) {
    // The batch rolls back; the jobs runner retries and, after the last attempt, opens a system alert. Status reads the job row.
    throw e;
  }
};
