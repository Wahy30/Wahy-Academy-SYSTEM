// routes وحدة pipeline → service (مفيش منطق هنا). الصلاحية على كل route في module.ts.
import { ApiError } from '../../contracts/api';
import type { RouteHandler } from '../../contracts/module';
import * as s from './service';

type C = Parameters<RouteHandler>[0];

const body = async (c: C): Promise<Record<string, unknown>> => {
  const b: unknown = await c.req.json().catch(() => null);
  return b && typeof b === 'object' && !Array.isArray(b) ? (b as Record<string, unknown>) : {};
};
const ctx = (c: C): s.Ctx => {
  if (!c.var.auth) throw new ApiError('unauthorized', 'login required');
  return { db: c.env.DB, tx: c.var.tx, auth: c.var.auth, now: new Date() };
};

export const board: RouteHandler = async (c) => c.json(await s.getBoard(ctx(c), c.req.query()));
export const history: RouteHandler = async (c) => c.json(await s.getHistory(ctx(c), c.req.param('id')!));
export const move: RouteHandler = async (c) => c.json(await s.moveCard(ctx(c), c.req.param('id')!, await body(c)));
export const cacheCheck: RouteHandler = async (c) => c.json(await s.cacheCheck(ctx(c), c.req.query()));
