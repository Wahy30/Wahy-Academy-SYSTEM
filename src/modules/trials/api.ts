// routes وحدة trials → service (مفيش منطق هنا). الصلاحية على كل route في module.ts.
import { REASON_TEXT } from '../../shared/reason-text';
import { ApiError } from '../../contracts/api';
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
const p = (c: C, k: string) => c.req.param(k)!;

export const list: RouteHandler = async (c) => c.json(await s.list(ctx(c), c.req.query()));
export const slots: RouteHandler = async (c) => c.json(await s.slots(ctx(c), c.req.query()));
export const get: RouteHandler = async (c) => c.json(await s.getOne(ctx(c), p(c, 'id')));
export const book: RouteHandler = async (c) => c.json(await s.book(ctx(c), await body(c)), 201);
export const rebook: RouteHandler = async (c) => c.json(await s.rebook(ctx(c), p(c, 'id'), await body(c)), 201);
export const attendance: RouteHandler = async (c) => c.json(await s.attendance(ctx(c), p(c, 'id'), await body(c)));
export const group: RouteHandler = async (c) => c.json(await s.group(ctx(c), p(c, 'id'), await body(c)));
export const report: RouteHandler = async (c) => c.json(await s.report(ctx(c), p(c, 'id'), await body(c)));
export const offer: RouteHandler = async (c) => c.json(await s.offer(ctx(c), p(c, 'id'), await body(c)));
export const cancel: RouteHandler = async (c) => c.json(await s.cancel(ctx(c), p(c, 'id'), await body(c)));
