// routes وحدة teachers → service (مفيش منطق هنا). الصلاحية على كل route في module.ts.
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
const p = (c: C, k: string) => c.req.param(k)!;

export const list: RouteHandler = async (c) => c.json(await s.listTeachers(ctx(c), c.req.query()));
export const mine: RouteHandler = async (c) => c.json(await s.getMine(ctx(c)));
export const get: RouteHandler = async (c) => c.json(await s.getProfile(ctx(c), p(c, 'id')));
export const create: RouteHandler = async (c) => c.json(await s.createTeacher(ctx(c), await body(c)), 201);
export const update: RouteHandler = async (c) => c.json(await s.updateTeacher(ctx(c), p(c, 'id'), await body(c)));
export const suspend: RouteHandler = async (c) => c.json(await s.suspendTeacher(ctx(c), p(c, 'id'), await body(c)));

export const occurrences: RouteHandler = async (c) => c.json(await s.getOccurrences(ctx(c), p(c, 'id'), c.req.query()));
export const addSlot: RouteHandler = async (c) => c.json(await s.addAvailability(ctx(c), p(c, 'id'), await body(c)), 201);
export const updateSlot: RouteHandler = async (c) => c.json(await s.updateAvailability(ctx(c), p(c, 'id'), p(c, 'slotId'), await body(c)));
export const removeSlot: RouteHandler = async (c) => c.json(await s.removeAvailability(ctx(c), p(c, 'id'), p(c, 'slotId'), await body(c)));

export const rates: RouteHandler = async (c) => c.json(await s.listRates(ctx(c), p(c, 'id')));
export const addRate: RouteHandler = async (c) => c.json(await s.addRate(ctx(c), p(c, 'id'), await body(c)), 201);
