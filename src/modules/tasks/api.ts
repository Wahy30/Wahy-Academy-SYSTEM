// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Thin adapters, following pipeline/api.ts; all authorization and SQL in the owning service/queries.
import { ApiError } from '../../contracts/api';
import type { RouteHandler } from '../../contracts/module';
import * as s from './read-service';
type C=Parameters<RouteHandler>[0];
const ctx=(c:C):s.Ctx=>{
  if(!c.var.auth)throw new ApiError('unauthorized','login required');
  return {db:c.env.DB,auth:c.var.auth};
};
export const list:RouteHandler=async c=>c.json(await s.list(ctx(c),new URL(c.req.url).searchParams));
export const detail:RouteHandler=async c=>c.json(await s.detail(ctx(c),c.req.param('id')!,new URL(c.req.url).searchParams));
