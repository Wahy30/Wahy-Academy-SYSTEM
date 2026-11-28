// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildRuntime } from '../src/worker/registry';
import { MODULES } from '../src/worker/modules';
import { runDaily } from '../src/worker/cron';
import { runJobBatch, MAX_JOB_ATTEMPTS } from '../src/worker/jobs';
import { createBackupModule } from '../src/modules/backup/module';
import { BACKUP_EXPORT_JOB, BACKUP_CHUNK_BYTES } from '../src/modules/backup/keys';
import type { GoogleDriveClient, DriveUploadSession } from '../src/integrations/google-drive';
import { ulid } from '../src/shared/ulid';

const now = new Date('2026-01-15T03:00:00.000Z'), day = '2026-01-15', local = { ...env, APP_ENV: 'local' as const };
class FakeDriveClient implements GoogleDriveClient {
  sessions: string[] = [];
  uploads: Array<{ chunk: Uint8Array; start: number; total: number | null; final: boolean }> = [];
  constructor(private readonly failOnCall?: number) {}
  async createSession(fileName: string): Promise<DriveUploadSession> {
    this.sessions.push(fileName);
    return { uploadUrl: 'https://fake.invalid/upload/' + ulid() };
  }
  async uploadChunk(_s: DriveUploadSession, chunk: Uint8Array, start: number, total: number | null, final: boolean) {
    if (this.failOnCall === this.uploads.length) throw new Error('fictional sensitive upstream error');
    this.uploads.push({ chunk, start, total, final });
    return final ? { fileId: 'drv_fake_file' } : {};
  }
  content(): string {
    return new TextDecoder().decode(Uint8Array.from(this.uploads.flatMap((u) => [...u.chunk])));
  }
}
function runtime(client?: FakeDriveClient) {
  const rt = buildRuntime(MODULES.map((m) => (m.def.name === 'backup' ? createBackupModule(client ? { drive: { client } } : undefined) : m)));
  rt.daily = rt.daily.filter((h) => h.module.def.name === 'backup');
  return rt;
}
const jobs = () => env.DB.prepare('SELECT id,status,cursor,progress,attempts,error FROM jobs WHERE type=?1').bind(BACKUP_EXPORT_JOB).all<{ id: string; status: string; cursor: string | null; progress: number; attempts: number; error: string | null }>();
const exports_ = () => env.DB.prepare('SELECT day,file_name,drive_file_id,tables_count,rows_total,bytes_total,created_by FROM backup_exports ORDER BY created_at').all<Record<string, unknown>>();
const count = async (sql: string, ...args: unknown[]) => (await env.DB.prepare(sql).bind(...args).first<{ n: number }>())!.n;
const audits = () => count("SELECT COUNT(*) AS n FROM audit_log WHERE entity='backup_exports' AND action='create'");
async function queue(rt: ReturnType<typeof runtime>) {
  expect((await runDaily(local, rt, now)).failed).toEqual([]);
  const j = (await jobs()).results;
  expect(j).toHaveLength(1);
  return j[0]!.id;
}
async function drain(rt: ReturnType<typeof runtime>, id: string, max = 60) {
  let r = '';
  for (let i = 0; i < max && r !== 'done'; i++) { r = await runJobBatch(local, rt, id, new Date(now.getTime() + (i + 1) * 60000)); expect(r === 'advanced' || r === 'done').toBe(true); }
  expect(r).toBe('done');
}
async function seedBig(prefix: string, rows: number) {
  const at = now.toISOString();
  await env.DB.batch(Array.from({ length: rows }, (_, i) => env.DB.prepare("INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,?2,?3,?4,?4)")
    .bind(ulid(), prefix + i, '"' + 'x'.repeat(180) + i + '"', at)));
}
beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM backup_exports'),
    env.DB.prepare("DELETE FROM settings WHERE key GLOB 'bkp_fx_*'"),
    env.DB.prepare('DELETE FROM jobs WHERE type=?1').bind(BACKUP_EXPORT_JOB),
  ]);
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network forbidden'));
});
afterEach(() => { try { expect(globalThis.fetch).not.toHaveBeenCalled(); } finally { vi.restoreAllMocks(); } });

describe('fake daily Drive backup export (T02-07)', () => {
  it('unconfigured local/staging/production never enqueue or call Drive; injected fake is local-only', async () => {
    const log = vi.spyOn(console, 'info'), client = new FakeDriveClient();
    await runDaily(local, runtime(), now);
    await runDaily({ ...local, APP_ENV: 'staging' }, runtime(client), now);
    await runDaily({ ...local, APP_ENV: 'production' }, runtime(client), now);
    expect(log).toHaveBeenCalledWith('backup daily export: not configured');
    expect(client.sessions).toEqual([]);
    expect((await jobs()).results).toEqual([]);
    expect((await exports_()).results).toEqual([]);
  });
  it('daily enqueue is idempotent, job uploads one final chunk for small data and records the export + audit', async () => {
    await env.DB.prepare("INSERT INTO users(id,name,username,password_hash,role,active,created_at,updated_at) VALUES('u_bkp_fx','Fake User','u_bkp_fx','x','admin',1,?1,?1)").bind(now.toISOString()).run();
    const client = new FakeDriveClient(), rt = runtime(client), before = await audits(), id = await queue(rt);
    expect(await queue(rt)).toBe(id);
    expect(await runJobBatch(local, rt, id, now)).toBe('done');
    expect(await runJobBatch(local, rt, id, now)).toBe('skipped');
    expect(client.sessions).toEqual(['wahy-backup-' + day + '.sql']);
    expect(client.uploads).toHaveLength(1);
    const up = client.uploads[0]!;
    expect(up.final).toBe(true);
    expect(up.start).toBe(0);
    expect(up.total).toBe(up.chunk.byteLength);
    const text = client.content();
    expect(text).toContain('-- table: users');
    expect(text).toMatch(/INSERT INTO "users" VALUES\('u_bkp_fx'/);
    await env.DB.prepare("DELETE FROM users WHERE id='u_bkp_fx'").run();
    expect((await jobs()).results[0]).toMatchObject({ status: 'done', cursor: 'uploaded' });
    const ex = (await exports_()).results;
    expect(ex).toHaveLength(1);
    expect(ex[0]).toMatchObject({ day, file_name: 'wahy-backup-' + day + '.sql', drive_file_id: 'drv_fake_file', bytes_total: up.total, created_by: 'job:' + BACKUP_EXPORT_JOB });
    expect(ex[0]!.rows_total as number).toBeGreaterThan(0);
    expect(await audits() - before).toBe(1);
  });
  it('excluded infra and credential tables are never in the dump', async () => {
    const client = new FakeDriveClient(), rt = runtime(client), id = await queue(rt);
    await drain(rt, id);
    const text = client.content();
    for (const t of ['integration_credentials', 'api_tokens', 'user_sessions', 'login_attempts', 'tx_guards', 'jobs', 'events', 'event_handlers_done', 'audit_log', 'audit_redactions', 'notification_queue', 'backup_exports']) {
      expect(text).not.toContain('INSERT INTO "' + t + '"');
      expect(text).not.toContain('-- table: ' + t);
    }
  });
  it('large data resumes across batches: non-final chunks are exact multiples of 256 KiB and the content is complete', async () => {
    await seedBig('bkp_fx_', 2000);
    const client = new FakeDriveClient(), rt = runtime(client), id = await queue(rt);
    await drain(rt, id);
    expect(client.uploads.length).toBeGreaterThan(1);
    let start = 0;
    for (const [i, u] of client.uploads.entries()) {
      const last = i === client.uploads.length - 1;
      expect(u.final).toBe(last);
      expect(u.start).toBe(start);
      if (!last) { expect(u.chunk.byteLength % BACKUP_CHUNK_BYTES).toBe(0); expect(u.total).toBeNull(); }
      else expect(u.total).toBe(start + u.chunk.byteLength);
      start += u.chunk.byteLength;
    }
    const text = client.content();
    for (const i of [0, 999, 1999]) expect(text).toContain('bkp_fx_' + i);
    const ex = (await exports_()).results;
    expect(ex).toHaveLength(1);
    expect(ex[0]!.bytes_total).toBe(start);
  });
  it('Drive failure keeps retries clean: no export row, no audit, opaque error, existing failed-job task', async () => {
    const client = new FakeDriveClient(0), rt = runtime(client), before = await audits(), id = await queue(rt);
    for (let i = 0; i < MAX_JOB_ATTEMPTS; i++) expect(await runJobBatch(local, rt, id, new Date(now.getTime() + i * 300000))).toBe(i === MAX_JOB_ATTEMPTS - 1 ? 'failed' : 'error');
    expect((await jobs()).results[0]).toMatchObject({ status: 'failed', attempts: MAX_JOB_ATTEMPTS });
    expect((await jobs()).results[0]!.error).not.toContain('fictional sensitive');
    expect((await exports_()).results).toEqual([]);
    expect(await audits()).toBe(before);
    expect(await count('SELECT COUNT(*) AS n FROM tasks WHERE dedupe_key=?1', 'job_failed:' + id)).toBe(1);
  });
});
