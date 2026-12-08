// أدوات اختبار مهمة ١: وحدات تجريبية + resolver وهمي للدخول (لحد مهمة ٢).
import type { Env } from '../../src/worker/env';
import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import type { Principal } from '../../src/contracts/api';
import type { ModuleImpl } from '../../src/contracts/module';
import type { Role } from '../../src/contracts/types';
import type { Permission } from '../../src/contracts/permissions';
import { createApp } from '../../src/worker/app';
import { buildRuntime, type Runtime } from '../../src/worker/registry';
import { MODULES } from '../../src/worker/modules';
import { ulid } from '../../src/shared/ulid';

export const ORIGIN = 'https://wahy.test';

/** x-test-role: <role> ← مستخدم · x-test-token: perm1,perm2 ← service token. */
export async function fakeResolver(req: Request): Promise<Principal | null> {
  const role = req.headers.get('x-test-role');
  // 8 ديسمبر 2026: بعض المسارات (المرتجع) بتطلب ٣ أشخاص مختلفين، فالتست محتاج يحدّد المستخدم نفسه مش الدور بس.
  const explicitUser = req.headers.get('x-test-user');
  if (role) return { kind: 'user', userId: explicitUser ?? `u_${role}`, role: role as Role };
  const tok = req.headers.get('x-test-token');
  if (tok !== null) return { kind: 'service', tokenId: 't_test', scopes: tok.split(',').filter(Boolean) as Permission[] };
  return null;
}

/** سلوك الـ handler التجريبي — الاختبار بيتحكم فيه. */
export const listenerControl = { failTimes: 0, calls: 0, alwaysFail: false };

/** وحدة demo: بتكتب demo_items وبتطلع family.created في نفس الـ batch. */
export const demo: ModuleImpl = {
  def: {
    name: 'demo',
    routes: [
      { method: 'POST', path: '/demo/items', handler: 'create', permission: 'families.write' },
      { method: 'POST', path: '/demo/items-bad', handler: 'createBad', permission: 'families.write' },
      { method: 'POST', path: '/demo/foreign', handler: 'writeForeign', permission: 'families.write' },
      { method: 'POST', path: '/demo/noop', handler: 'noop', permission: 'families.write' },
      { method: 'POST', path: '/demo/commit-then-throw', handler: 'commitThenThrow', permission: 'families.write' },
      { method: 'POST', path: '/demo/commit-then-400', handler: 'commitThen400', permission: 'families.write' },
      { method: 'GET', path: '/demo/items', handler: 'list', permission: 'families.read' },
      { method: 'GET', path: '/demo/write-on-get', handler: 'writeOnGet', permission: 'families.read' },
    ],
    tables: ['demo_items'],
    emits: ['family.created'],
    handles: {},
  },
  api: {
    async create(c) {
      const id = ulid();
      const { name } = await c.req.json<{ name: string }>();
      c.var.tx.run('INSERT INTO demo_items (id, name) VALUES (?1, ?2)', [id, name], { entity: 'demo_items', entityId: id, action: 'create', after: { name } });
      const eventId = c.var.tx.emit('family.created', { familyId: id });
      await c.var.tx.commit();
      return c.json({ id, eventId }, 201);
    },
    async createBad(c) {
      // التغيير + الحدث + كتابة بتفشل (NOT NULL) ← الـ batch كله يترفض.
      const id = ulid();
      c.var.tx.run('INSERT INTO demo_items (id, name) VALUES (?1, ?2)', [id, 'ok'], { entity: 'demo_items', entityId: id, action: 'create' });
      c.var.tx.emit('family.created', { familyId: id });
      c.var.tx.run('INSERT INTO demo_items (id, name) VALUES (?1, NULL)', [ulid()], { entity: 'demo_items', entityId: 'x', action: 'create' });
      await c.var.tx.commit();
      return c.json({ id });
    },
    async writeForeign(c) {
      c.var.tx.run("INSERT INTO demo_effects (id, event_id) VALUES ('x', 'y')", [], { entity: 'demo_effects', entityId: 'x', action: 'create' });
      await c.var.tx.commit();
      return c.json({});
    },
    async commitThenThrow(c) {
      const id = c.req.header('x-test-id')!;
      c.var.tx.run('INSERT INTO demo_items (id, name) VALUES (?1, ?2)', [id, 'x'], { entity: 'demo_items', entityId: id, action: 'create' });
      await c.var.tx.commit();
      throw new Error('after commit');
    },
    async commitThen400(c) {
      const id = c.req.header('x-test-id')!;
      c.var.tx.run('INSERT INTO demo_items (id, name) VALUES (?1, ?2)', [id, 'x'], { entity: 'demo_items', entityId: id, action: 'create' });
      await c.var.tx.commit();
      return c.json({ error: { code: 'validation', message: 'late' } }, 400);
    },
    async noop(c) {
      return c.json({ ok: true });
    },
    async list(c) {
      const r = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM demo_items').first<{ n: number }>();
      return c.json({ n: r!.n, scope: c.var.auth?.scope });
    },
    async writeOnGet(c) {
      c.var.tx.run("INSERT INTO demo_items (id, name) VALUES ('g', 'g')", [], { entity: 'demo_items', entityId: 'g', action: 'create' });
      await c.var.tx.commit();
      return c.json({});
    },
  },
};

/** وحدة listener: بتسمع family.created وبتكتب demo_effects (وحدة تانية = حدث، مش نداء service). */
export const listener: ModuleImpl = {
  def: { name: 'listener', routes: [], tables: ['demo_effects'], emits: [], handles: { 'family.created': 'onCreated' } },
  api: {},
  handlers: {
    async onCreated(event, ctx) {
      listenerControl.calls++;
      if (listenerControl.alwaysFail || listenerControl.failTimes > 0) {
        listenerControl.failTimes--;
        throw new Error('boom');
      }
      ctx.tx.run('INSERT INTO demo_effects (id, event_id) VALUES (?1, ?2)', [ulid(), event.id], {
        entity: 'demo_effects',
        entityId: event.id,
        action: 'create',
      });
    },
  },
};

export function testRuntime(extra: ModuleImpl[] = []): Runtime {
  return buildRuntime([...MODULES, demo, listener, ...extra]);
}

export async function setupDemoTables() {
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS demo_items (id TEXT PRIMARY KEY, name TEXT NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS demo_effects (id TEXT PRIMARY KEY, event_id TEXT NOT NULL)'),
  ]);
}

/** audit_log append-only فمبيتمسحش — الاختبارات بتعد بفلتر. */
export async function resetTables() {
  listenerControl.failTimes = 0;
  listenerControl.calls = 0;
  listenerControl.alwaysFail = false;
  await setupDemoTables();
  await env.DB.batch(
    ['demo_effects', 'demo_items', 'event_handlers_done', 'events', 'jobs', 'tasks'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
  );
}

export async function call(rt: Runtime, method: string, path: string, opts: { role?: Role; user?: string; token?: string; body?: unknown; origin?: string | null; headers?: Record<string, string>; envOverride?: Partial<Env> } = {}) {
  const app = createApp(rt, { resolvePrincipal: fakeResolver });
  const headers = new Headers({ 'content-type': 'application/json' });
  for (const [k, v] of Object.entries(opts.headers ?? {})) headers.set(k, v);
  if (opts.role) headers.set('x-test-role', opts.role);
  if (opts.user) headers.set('x-test-user', opts.user);
  if (opts.token !== undefined) headers.set('x-test-token', opts.token);
  const origin = opts.origin === undefined ? ORIGIN : opts.origin;
  if (origin !== null && method !== 'GET') headers.set('Origin', origin);
  const ctx = createExecutionContext();
  const res = await app.fetch(
    new Request(ORIGIN + path, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }),
    { ...env, ...opts.envOverride },
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return res;
}

export const count = async (sql: string, ...params: unknown[]) =>
  (await env.DB.prepare(sql).bind(...params).first<{ n: number }>())!.n;

/** teacher_suspensions append-only (trigger) — الاختبارات بس بتشيل الـ trigger مؤقتًا عشان تفضّي الجدول. */
export async function clearTeacherSuspensions() {
  const trg = await env.DB.prepare("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'teacher_suspensions_no_delete'").first<{ sql: string }>();
  await env.DB.batch([
    env.DB.prepare('DROP TRIGGER IF EXISTS teacher_suspensions_no_delete'),
    env.DB.prepare('DELETE FROM teacher_suspensions'),
    ...(trg ? [env.DB.prepare(trg.sql)] : []),
  ]);
}
