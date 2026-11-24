import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildRuntime } from '../src/worker/registry';
import { MODULES } from '../src/worker/modules';
import { writeTarget } from '../src/worker/tx';
import { call, count, resetTables, testRuntime } from './support/harness';

const rt = testRuntime();

describe('مهمة ١ — audit: كل كتابة بتسجل سطر', () => {
  beforeEach(resetTables);

  it('الكتابة عن طريق tx بتسجل audit بمين وإيه وبعد، في نفس الـ batch', async () => {
    const res = await call(rt, 'POST', '/api/demo/items', { role: 'sales', body: { name: 'أسرة' } });
    const { id } = await res.json<{ id: string }>();
    const a = await env.DB.prepare("SELECT user_id, actor, action, after_json, request_id FROM audit_log WHERE entity = 'demo_items' AND entity_id = ?1").bind(id).first<Record<string, string>>();
    expect(a).toMatchObject({ user_id: 'u_sales', actor: 'user:u_sales', action: 'create' });
    expect(JSON.parse(a!.after_json)).toEqual({ name: 'أسرة' });
    expect(a!.request_id).toBeTruthy();
  });

  it('الـ handler بيكتب audit باسم الـ handler', async () => {
    const res = await call(rt, 'POST', '/api/demo/items', { role: 'sales', body: { name: 'x' } });
    const { eventId } = await res.json<{ eventId: string }>();
    expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'demo_effects' AND entity_id = ?1 AND actor = 'handler:listener.onCreated'", eventId)).toBe(1);
  });

  it('طلب كتابة نجح من غير ما يكتب عن طريق tx ← سطر audit على مستوى الطلب', async () => {
    const before = await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'request' AND action = 'POST /api/demo/noop'");
    expect((await call(rt, 'POST', '/api/demo/noop', { role: 'admin' })).status).toBe(200);
    expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'request' AND action = 'POST /api/demo/noop' AND user_id = 'u_admin'")).toBe(before + 1);
  });

  it('الطلب المرفوض مبيكتبش حاجة', async () => {
    const before = await count("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'POST /api/demo/noop'");
    expect((await call(rt, 'POST', '/api/demo/noop', { role: 'teacher' })).status).toBe(403);
    expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'POST /api/demo/noop'")).toBe(before);
  });

  it('وحدة بتكتب في جدول مش بتاعها ← 500 ومفيش حاجة اتكتبت', async () => {
    expect((await call(rt, 'POST', '/api/demo/foreign', { role: 'sales' })).status).toBe(500);
    expect(await count('SELECT COUNT(*) AS n FROM demo_effects')).toBe(0);
  });

  it('GET مبيكتبش', async () => {
    expect((await call(rt, 'GET', '/api/demo/write-on-get', { role: 'sales' })).status).toBe(500);
    expect(await count('SELECT COUNT(*) AS n FROM demo_items')).toBe(0);
  });

  it('writeTarget بيعرف الجدول', () => {
    expect(writeTarget('INSERT INTO families (id) VALUES (?)')).toBe('families');
    expect(writeTarget('  update  "tasks" SET x=1')).toBe('tasks');
    expect(writeTarget('DELETE FROM jobs WHERE 1')).toBe('jobs');
    expect(writeTarget('INSERT OR IGNORE INTO settings VALUES (1)')).toBe('settings');
    expect(writeTarget('WITH x AS (SELECT 1) INSERT INTO t SELECT * FROM x')).toBeNull();
    expect(writeTarget('SELECT 1')).toBeNull();
  });
});

describe('مهمة ١ — audit_log append-only', () => {
  beforeEach(resetTables);

  it('UPDATE و DELETE على audit_log بيترفضوا من الداتابيز نفسها', async () => {
    await call(rt, 'POST', '/api/demo/noop', { role: 'admin' });
    await expect(env.DB.prepare("UPDATE audit_log SET action = 'x'").run()).rejects.toThrow(/append-only/);
    await expect(env.DB.prepare('DELETE FROM audit_log').run()).rejects.toThrow(/append-only/);
  });

  it('مفيش route في السيستم بيعدل أو يمسح من audit_log', () => {
    const real = buildRuntime(MODULES);
    for (const { module, route } of real.routes) {
      if (route.method !== 'GET') expect(route.path).not.toMatch(/audit/i);
      if (module.def.name !== 'core') expect(module.def.tables).not.toContain('audit_log');
    }
  });

  it('tx.run مبيقبلش يكتب في audit_log أو events حتى من core', async () => {
    const { TxImpl } = await import('../src/worker/tx');
    const tx = new TxImpl({ db: env.DB, module: { name: 'core', tables: ['audit_log', 'events'], emits: [] }, actor: 'cron:test' });
    expect(() => tx.run("UPDATE audit_log SET action='x'", [], { entity: 'a', entityId: 'b', action: 'c' })).toThrow(/infrastructure-only/);
    expect(() => tx.run("DELETE FROM events", [], { entity: 'a', entityId: 'b', action: 'c' })).toThrow(/infrastructure-only/);
  });
});
