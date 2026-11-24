import { Hono } from 'hono';
import type { Env } from './env';
import { ulid } from '../shared/ulid';

// TODO(task 1): الـ routes هتتسجل عبر ModuleDef + RBAC + audit middleware.
// /api/health هو route الـ scaffold الوحيد: بيثبت إن الـ Worker بيقرا ويكتب في D1.
const HEALTH_KEY = 'system.last_health_check';

export const app = new Hono<{ Bindings: Env }>();

app.get('/api/health', async (c) => {
  const now = new Date().toISOString();
  const value = JSON.stringify({ at: now });
  await c.env.DB.prepare(
    `INSERT INTO settings (id, key, value_json, created_at, created_by, updated_at)
     VALUES (?1, ?2, ?3, ?4, NULL, ?4)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
  )
    .bind(ulid(), HEALTH_KEY, value, now)
    .run();

  const row = await c.env.DB.prepare('SELECT value_json, updated_at FROM settings WHERE key = ?1')
    .bind(HEALTH_KEY)
    .first<{ value_json: string; updated_at: string }>();

  return c.json({ ok: row !== null, env: c.env.APP_ENV, db: { wrote: now, read: row?.updated_at ?? null } });
});

app.notFound((c) => c.json({ error: 'not_found' }, 404));
