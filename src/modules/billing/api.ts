import { ApiError } from '../../contracts/api';
import type { RouteHandler } from '../../contracts/module';
import * as s from './service';
import { readJson } from './validation';
type C=Parameters<RouteHandler>[0];
function ctx(c:C):s.Ctx{if(!c.var.auth)throw new ApiError('unauthorized','login required');return {db:c.env.DB,tx:c.var.tx,auth:c.var.auth,now:new Date()};}
export const record:RouteHandler=async c=>c.json(await s.record(ctx(c),await readJson(c.req.raw)));
export const invoices:RouteHandler=async c=>c.json(await s.list(ctx(c),'invoices',c.req.queries()));
export const payments:RouteHandler=async c=>c.json(await s.list(ctx(c),'payments',c.req.queries()));
