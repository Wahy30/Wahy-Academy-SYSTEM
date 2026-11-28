// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// T02-07: daily Google Drive backup export. One file per day, resumable upload, batched by the jobs runner.
import type { HandlerCtx, JobBatchResult, JobRecord } from '../../contracts/module';
import type { GoogleDriveClient } from '../../integrations/google-drive';
import { isIsoDate } from '../../shared/time';
import { ulid } from '../../shared/ulid';
import { BACKUP_CHUNK_BYTES, BACKUP_EXCLUDED_TABLES, BACKUP_EXPORT_JOB, BACKUP_PAGE_ROWS } from './keys';

type Ctx = HandlerCtx;
export interface DriveExportConfig { client: GoogleDriveClient }
const configured = (c?: DriveExportConfig): c is DriveExportConfig => typeof c?.client?.createSession === 'function' && typeof c.client?.uploadChunk === 'function';

interface ExportCursor {
  t: number;            // current table index
  r: number;            // last exported rowid of the current table
  s: number;            // bytes uploaded so far
  n: number;            // rows exported so far
  tables: string[];     // fixed table list for this run
  file: string;         // Drive file name
  session: string;      // resumable upload URL
  pending: string;      // base64 of the partial trailing chunk (< BACKUP_CHUNK_BYTES)
}
const enc = new TextEncoder(), dec = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
const b64encode = (b: Uint8Array): string => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
const b64decode = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function parseCursor(raw: string | null): ExportCursor | null {
  if (raw === null) return null;
  let v: unknown;
  try { v = JSON.parse(raw); } catch { throw new Error('invalid backup cursor'); }
  const c = v as Partial<ExportCursor>;
  if (!c || typeof c !== 'object' || !Number.isSafeInteger(c.t) || c.t! < 0 || !Number.isSafeInteger(c.r) || c.r! < 0
    || !Number.isSafeInteger(c.s) || c.s! < 0 || !Number.isSafeInteger(c.n) || c.n! < 0
    || !Array.isArray(c.tables) || c.tables.length < 1 || c.tables.length > 500 || c.tables.some((x) => typeof x !== 'string')
    || typeof c.file !== 'string' || typeof c.session !== 'string' || typeof c.pending !== 'string') throw new Error('invalid backup cursor');
  return c as ExportCursor;
}

async function exportTables(db: D1Database): Promise<string[]> {
  const rows = (await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%' ORDER BY name").all<{ name: string }>()).results;
  return rows.map((r) => r.name).filter((n) => !BACKUP_EXCLUDED_TABLES.includes(n));
}

function sqlValue(v: unknown): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') { if (!Number.isFinite(v)) throw new Error('non-finite number in backup'); return String(v); }
  if (typeof v === 'string') return "'" + v.replace(/'/g, "''") + "'";
  if (v instanceof ArrayBuffer) return "X'" + [...new Uint8Array(v)].map((x) => x.toString(16).padStart(2, '0')).join('') + "'";
  if (ArrayBuffer.isView(v)) return "X'" + [...new Uint8Array(v.buffer, v.byteOffset, v.byteLength)].map((x) => x.toString(16).padStart(2, '0')).join('') + "'";
  throw new Error('unsupported column type in backup');
}

const TABLE_NAME = /^[a-z_0-9]+$/;

async function readPage(db: D1Database, table: string, afterRowid: number): Promise<{ columns: string[]; rows: unknown[][]; lastRowid: number }> {
  if (!TABLE_NAME.test(table)) throw new Error('invalid backup table');
  const rs = await db.prepare('SELECT rowid AS __rid, * FROM "' + table + '" WHERE rowid > ?1 ORDER BY rowid LIMIT ' + BACKUP_PAGE_ROWS).bind(afterRowid).all<Record<string, unknown>>();
  const results = rs.results;
  const columns = results.length ? Object.keys(results[0]!).filter((k) => k !== '__rid') : [];
  const rows = results.map((r) => columns.map((k) => r[k]));
  return { columns, rows, lastRowid: results.length ? Number(results[results.length - 1]!.__rid) : afterRowid };
}

const JOB_KEY = "SELECT 1 FROM jobs WHERE type='" + BACKUP_EXPORT_JOB + "' AND status IN ('queued','running')";

/** Cron اليومي: صفّي job التصدير مرة واحدة لو الربط متظبط. */
export const scheduleDriveExport = async (ctx: Ctx & { today: string }, config?: DriveExportConfig): Promise<'not configured' | 'queued' | 'already queued'> => {
  if (!configured(config)) return 'not configured';
  if (ctx.tx.actor !== 'cron:daily') throw new Error('invalid backup scheduler');
  if (await ctx.env.DB.prepare(JOB_KEY).first()) return 'already queued';
  ctx.tx.assert('SELECT 1 WHERE NOT EXISTS(' + JOB_KEY + ')', []);
  ctx.tx.enqueueJob(BACKUP_EXPORT_JOB, { day: ctx.today });
  return 'queued';
};

/** دفعة تصدير واحدة: صفحات ١٠٠ صف لحد ما يتبني chunk كامل (أو البيانات تخلص)، وبعدها رفع chunk واحد. */
export const runDriveExport = async (job: JobRecord, ctx: Ctx, config?: DriveExportConfig): Promise<JobBatchResult> => {
  if (!configured(config)) return { cursor: 'not configured', done: true, processed: 0 };
  if (ctx.tx.actor !== 'job:' + BACKUP_EXPORT_JOB || job.type !== BACKUP_EXPORT_JOB) throw new Error('invalid backup job');
  const payload = job.payload as { day?: unknown } | null;
  if (!payload || !isIsoDate(payload.day)) throw new Error('invalid backup day');
  const day = payload.day as string;
  let c = parseCursor(job.cursor);
  if (c === null) {
    const tables = await exportTables(ctx.env.DB);
    const file = 'wahy-backup-' + day + '.sql';
    let session: { uploadUrl: string };
    try { session = await config.client.createSession(file); } catch { throw new Error('backup upload failed'); }
    if (typeof session?.uploadUrl !== 'string' || !session.uploadUrl.startsWith('https://')) throw new Error('backup upload failed');
    c = { t: 0, r: 0, s: 0, n: 0, tables, file, session: session.uploadUrl, pending: '' };
  }
  const sessionRef = { uploadUrl: c.session };
  let pending = b64decode(c.pending);
  let processed = 0;
  while (pending.byteLength < BACKUP_CHUNK_BYTES && c.t < c.tables.length) {
    const table = c.tables[c.t]!;
    const page = await readPage(ctx.env.DB, table, c.r);
    if (page.rows.length === 0) { c.t += 1; c.r = 0; continue; }
    const lines: string[] = [];
    if (c.r === 0) lines.push('-- table: ' + table + '\n');
    for (const row of page.rows) lines.push('INSERT INTO "' + table + '" VALUES(' + row.map(sqlValue).join(',') + ');\n');
    const text = lines.join('');
    const merged = new Uint8Array(pending.byteLength + enc.encode(text).byteLength);
    merged.set(pending, 0); merged.set(enc.encode(text), pending.byteLength);
    pending = merged;
    c.r = page.lastRowid; c.n += page.rows.length; processed += page.rows.length;
    if (page.rows.length < BACKUP_PAGE_ROWS) { c.t += 1; c.r = 0; }
  }
  const finished = c.t >= c.tables.length;
  if (!finished && pending.byteLength < BACKUP_CHUNK_BYTES) return { cursor: JSON.stringify(c), done: false, processed };
  if (!finished) {
    const chunk = pending.slice(0, BACKUP_CHUNK_BYTES), rest = pending.slice(BACKUP_CHUNK_BYTES);
    try { await config.client.uploadChunk(sessionRef, chunk, c.s, null, false); } catch { throw new Error('backup upload failed'); }
    c.s += chunk.byteLength; pending = rest; c.pending = b64encode(pending);
    return { cursor: JSON.stringify(c), done: false, processed };
  }
  // Final chunk: whatever remains (can be a non-multiple).
  if (pending.byteLength < 1) pending = enc.encode('-- (empty export)\n');
  const total = c.s + pending.byteLength;
  let fileId: string | undefined;
  try { fileId = (await config.client.uploadChunk(sessionRef, pending, c.s, total, true)).fileId; } catch { throw new Error('backup upload failed'); }
  if (!fileId) throw new Error('backup upload failed');
  const id = ulid(), at = ctx.now.toISOString();
  ctx.tx.run(
    'INSERT INTO backup_exports(id,day,file_name,drive_file_id,tables_count,rows_total,bytes_total,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)',
    [id, day, c.file, fileId, c.tables.length, c.n, total, at, ctx.tx.actor],
    { entity: 'backup_exports', entityId: id, action: 'create', after: { day, file_name: c.file, drive_file_id: fileId, tables_count: c.tables.length, rows_total: c.n, bytes_total: total } },
  );
  return { cursor: 'uploaded', done: true, processed };
};
