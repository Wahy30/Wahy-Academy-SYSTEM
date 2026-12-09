// REST → service (مفيش منطق هنا). الصلاحية على كل route في module.ts، والتحقق من الدور في الـ service/connection.
import { ApiError } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import type { RouteHandler } from '../../contracts/module';
import { readJsonObject } from '../../shared/body';
import * as s from './service';
export { gmailClientSave, gmailLinkStart, gmailLinkFinish, gmailUnlink, gmailTest, stagingAllowlistSave } from './connection';
export { unsubscribe } from './service';
import { gmailStatus } from './connection';

type C = Parameters<RouteHandler>[0];
const ctx = (c: C): s.Ctx => { if (!c.var.auth) throw new ApiError('unauthorized', REASON_TEXT.sign_in_again, 'sign_in_again'); return { db: c.env.DB, tx: c.var.tx, auth: c.var.auth, now: new Date() }; };
const owner = (c: C) => {
  const a = c.var.auth, p = a?.principal;
  if (!a || a.permission !== 'settings.manage' || a.scope !== 'all' || p?.kind !== 'user' || p.role !== 'owner') throw new ApiError('forbidden', REASON_TEXT.not_permitted, 'not_permitted');
};

export const gmailConnection: RouteHandler = async (c) => { owner(c); c.header('Cache-Control', 'no-store'); return c.json(await gmailStatus(c.env)); };
export const templatesList: RouteHandler = async (c) => c.json(await s.listTemplates(ctx(c)));
export const templateUpdate: RouteHandler = async (c) => c.json(await s.updateTemplate(ctx(c), c.req.param('key') ?? '', await readJsonObject(c.req.raw)));
