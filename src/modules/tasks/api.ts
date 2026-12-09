// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Thin adapters, following pipeline/api.ts; all authorization and SQL in the owning service/queries.
import { ApiError } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import type { RouteHandler } from '../../contracts/module';
import * as s from './read-service';
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import * as w from './write-service';
import { readJsonObject } from '../../shared/body';
type C=Parameters<RouteHandler>[0];
const ctx=(c:C):s.Ctx=>{
  if(!c.var.auth)throw new ApiError('unauthorized', REASON_TEXT.sign_in_again, 'sign_in_again');
  return {db:c.env.DB,auth:c.var.auth};
};
export const list:RouteHandler=async c=>c.json(await s.list(ctx(c),new URL(c.req.url).searchParams));
export const detail:RouteHandler=async c=>c.json(await s.detail(ctx(c),c.req.param('id')!,new URL(c.req.url).searchParams));

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
const writeCtx=(c:C):w.WriteCtx=>{
  if(new URL(c.req.url).searchParams.size)throw new ApiError('validation', REASON_TEXT.query_invalid, 'query_invalid');
  return {...ctx(c),tx:c.var.tx,now:new Date()};
};
export const create:RouteHandler=async c=>c.json(await w.createManualTask(writeCtx(c),await readJsonObject(c.req.raw)),201);
export const assign:RouteHandler=async c=>c.json(await w.assignTask(writeCtx(c),c.req.param('id')!,await readJsonObject(c.req.raw)));
export const complete:RouteHandler=async c=>c.json(await w.completeTask(writeCtx(c),c.req.param('id')!,await readJsonObject(c.req.raw)));
export const reschedule:RouteHandler=async c=>c.json(await w.rescheduleTask(writeCtx(c),c.req.param('id')!,await readJsonObject(c.req.raw)));
