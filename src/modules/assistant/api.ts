// routes المساعد — مفيش منطق هنا. الصلاحية على كل route في module.ts.
import { ApiError } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import type { RouteHandler } from '../../contracts/module';
import { readJsonObject } from '../../shared/body';
import * as s from './service';

type C = Parameters<RouteHandler>[0];
const ctx = (c: C): s.Ctx => {
  if (!c.var.auth) throw new ApiError('unauthorized', REASON_TEXT.sign_in_again, 'sign_in_again');
  return { db: c.env.DB, tx: c.var.tx, auth: c.var.auth, now: new Date() };
};
const p = (c: C, k: string) => c.req.param(k)!;

export const status: RouteHandler = async (c) => c.json(await s.status(ctx(c), c.env));
export const familyDrafts: RouteHandler = async (c) => c.json(await s.familyDrafts(ctx(c), p(c, 'id')));
export const requestDraft: RouteHandler = async (c) => c.json(await s.requestDraft(ctx(c), p(c, 'id')), 202);
export const requestPriority: RouteHandler = async (c) => c.json(await s.requestPriority(ctx(c), p(c, 'id')), 202);
export const draft: RouteHandler = async (c) => c.json(await s.draftView(ctx(c), p(c, 'id')));
export const closeDraft: RouteHandler = async (c) => c.json(await s.closeDraft(ctx(c), p(c, 'id'), await readJsonObject(c.req.raw)));
export const weeklySummary: RouteHandler = async (c) => c.json({ summary: await s.latestWeeklySummary(c.env.DB) });
export const chatList: RouteHandler = async (c) => c.json(await s.chatList(ctx(c)));
export const chatAsk: RouteHandler = async (c) => c.json(await s.chatAsk(ctx(c), await readJsonObject(c.req.raw)), 202);
export const chatClear: RouteHandler = async (c) => c.json(await s.chatClear(ctx(c)));
