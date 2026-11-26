import { ApiError } from '../../contracts/api';
import type { RouteHandler } from '../../contracts/module';
import * as s from './service';
import { csvRows, invalid, normalize, readBody } from './validation';
type C=Parameters<RouteHandler>[0];
const ctx=(c:C):s.Ctx=>{
  if(!c.var.auth) throw new ApiError('unauthorized','login required');
  return {db:c.env.DB,tx:c.var.tx,auth:c.var.auth,now:new Date()};
};
export const list:RouteHandler=async c=>c.json(await s.list(ctx(c),c.req.queries()));
export const manual:RouteHandler=async c=>{
  const x=ctx(c); s.requireScope(x.auth,'adSpend.manage');
  const raw=await readBody(c.req.raw,'application/json');
  let data:unknown;
  try { data=JSON.parse(raw); } catch { return invalid('invalid JSON'); }
  return c.json(await s.ingest(x,[normalize(data,1)]));
};
export const importCsv:RouteHandler=async c=>{
  const x=ctx(c); s.requireScope(x.auth,'adSpend.manage');
  return c.json(await s.ingest(x,csvRows(await readBody(c.req.raw,'text/csv'))));
};
