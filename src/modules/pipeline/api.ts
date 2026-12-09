// routes وحدة pipeline → service (مفيش منطق هنا). الصلاحية على كل route في module.ts.
import { ApiError } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import type { RouteHandler } from '../../contracts/module';
import { readJsonObject } from '../../shared/body';
import * as s from './service';

type C = Parameters<RouteHandler>[0];

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
const body = (c: C) => readJsonObject(c.req.raw);
const ctx = (c: C): s.Ctx => {
  if (!c.var.auth) throw new ApiError('unauthorized', REASON_TEXT.sign_in_again, 'sign_in_again');
  return { db: c.env.DB, tx: c.var.tx, auth: c.var.auth, now: new Date() };
};

export const board: RouteHandler = async (c) => c.json(await s.getBoard(ctx(c), c.req.query()));
export const history: RouteHandler = async (c) => c.json(await s.getHistory(ctx(c), c.req.param('id')!));
export const move: RouteHandler = async (c) => c.json(await s.moveCard(ctx(c), c.req.param('id')!, await body(c)));
export const cacheCheck: RouteHandler = async (c) => c.json(await s.cacheCheck(ctx(c), c.req.query()));
