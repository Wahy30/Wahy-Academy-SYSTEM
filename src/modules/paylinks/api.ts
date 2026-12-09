// REST → service (مفيش منطق هنا). الصلاحية على كل route في module.ts، والتحقق من الدور/النطاق في الـ service.
import { ApiError } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import type { RouteHandler } from '../../contracts/module';
import { readJsonObject } from '../../shared/body';
import * as s from './service';

type C = Parameters<RouteHandler>[0];
const ctx = (c: C): s.Ctx => { if (!c.var.auth) throw new ApiError('unauthorized', REASON_TEXT.sign_in_again, 'sign_in_again'); return { db: c.env.DB, tx: c.var.tx, auth: c.var.auth, now: new Date() }; };
const secure = (run: RouteHandler): RouteHandler => async (c) => { c.header('Cache-Control', 'no-store'); return run(c); };
const empty = async (c: C) => { if (c.req.raw.body && Object.keys(await readJsonObject(c.req.raw)).length) throw new ApiError('validation', REASON_TEXT.client_out_of_date, 'client_out_of_date'); };

export const connectionGet = secure(async (c) => c.json(await s.connectionStatus(ctx(c), c.env)));
export const connectionSave = secure(async (c) => c.json(await s.saveConnection(ctx(c), c.env, await readJsonObject(c.req.raw))));
export const connectionTest = secure(async (c) => { await empty(c); return c.json(await s.queueTest(ctx(c), c.env), 202); });
export const connectionDisconnect = secure(async (c) => { await empty(c); return c.json(await s.disconnect(ctx(c), c.env)); });
export const familyLinks = secure(async (c) => c.json(await s.listForFamily(ctx(c), c.req.param('familyId') ?? '')));
export const create = secure(async (c) => c.json(await s.createLink(ctx(c), await readJsonObject(c.req.raw)), 202));
export const forceClose = secure(async (c) => c.json(await s.forceCloseLink(ctx(c), c.req.param('id') ?? '', await readJsonObject(c.req.raw))));
export const cancel = secure(async (c) => { await empty(c); return c.json(await s.cancelLink(ctx(c), c.req.param('id') ?? ''), 202); });
