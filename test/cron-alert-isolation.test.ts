// External audit #17: a failed alert write must not stop later independent daily hooks.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ModuleImpl } from '../src/contracts/module';
import { handleScheduled, CRON_DAILY } from '../src/worker/cron';
import { ulid } from '../src/shared/ulid';
import { count, resetTables, testRuntime } from './support/harness';

const armed = { v: false };
const mod: ModuleImpl = {
  def: { name: 'alertiso', routes: [], tables: ['demo_rows'], emits: [], handles: {} },
  api: {},
  handlers: {},
  daily: {
    async a() { armed.v = true; throw new Error('first hook fails'); },
    async b(ctx) { ctx.tx.run('INSERT INTO demo_rows (id, n) VALUES (?1, 7)', [ulid()], { entity: 'demo_rows', entityId: 'b', action: 'create' }); },
  },
};
beforeEach(async () => { await resetTables(); await env.DB.exec('CREATE TABLE IF NOT EXISTS demo_rows (id TEXT PRIMARY KEY, n INTEGER NOT NULL)'); await env.DB.exec('DELETE FROM demo_rows'); });
it('alert write failure for hook a does not stop hook b', async () => {
  const rt = testRuntime([mod]);
  const real = env.DB;
  const db = new Proxy(real, { get(t, k) { if (k === 'batch') return async (s: D1PreparedStatement[]) => { if (armed.v) { armed.v = false; throw new Error('alert write down'); } return t.batch(s); }; const v = (t as unknown as Record<string | symbol, unknown>)[k]; return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v; } });
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  await handleScheduled(CRON_DAILY, { ...env, DB: db } as typeof env, rt, new Date('2026-11-25T03:00:00Z'));
  expect(await count('SELECT COUNT(*) AS n FROM demo_rows WHERE n = 7')).toBe(1);
  expect(spy).toHaveBeenCalledWith('cron_alert_write_failed', expect.any(String), expect.any(String));
  spy.mockRestore();
});
