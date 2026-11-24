// routes وحدة core → service (مفيش منطق هنا).
import type { RouteHandler } from '../../contracts/module';
import { recordHealthCheck } from './service';

/** GET /api/health — عام، قراءة بس (مبيكتبش في D1). */
export const health: RouteHandler = async (c) => {
  const row = await c.env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>();
  return c.json({ ok: row?.ok === 1, env: c.env.APP_ENV });
};

/** POST /api/system/health-check — المالك والإدارة: الـ API بيكتب ويقرا في D1 (ومتسجل في audit). */
export const healthCheck: RouteHandler = async (c) => {
  const db = await recordHealthCheck(c.env.DB, c.var.tx, new Date());
  return c.json({ ok: db.read === db.wrote, env: c.env.APP_ENV, db });
};
