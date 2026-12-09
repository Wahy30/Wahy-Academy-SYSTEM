// routes وحدة teachers → service (مفيش منطق هنا). الصلاحية على كل route في module.ts.
import { REASON_TEXT } from '../../shared/reason-text';
import { ApiError } from '../../contracts/api';
import type { RouteHandler } from '../../contracts/module';
import { readJsonObject } from '../../shared/body';
import * as s from './service';

type C = Parameters<RouteHandler>[0];

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
const body = (c: C) => readJsonObject(c.req.raw);
// QA 7 ديسمبر 2026: حذف فترة إتاحة من غير body مسموح (وميطلبش content-type). الجسم لو اتبعت بيتحقق عادي،
// ولو اتبعت غلط الرسالة بتقول المشكلة الحقيقية بدل «invalid JSON or UTF-8» اللي كانت مضللة.
const optionalBody = async (c: C) => (c.req.raw.body === null ? {} : body(c));
const ctx = (c: C): s.Ctx => {
  if (!c.var.auth) throw new ApiError('unauthorized', REASON_TEXT.sign_in_again, 'sign_in_again');
  return { db: c.env.DB, tx: c.var.tx, auth: c.var.auth, now: new Date() };
};
const p = (c: C, k: string) => c.req.param(k)!;

export const list: RouteHandler = async (c) => c.json(await s.listTeachers(ctx(c), c.req.query()));
export const mine: RouteHandler = async (c) => c.json(await s.getMine(ctx(c)));
export const get: RouteHandler = async (c) => c.json(await s.getProfile(ctx(c), p(c, 'id')));
export const create: RouteHandler = async (c) => c.json(await s.createTeacher(ctx(c), await body(c)), 201);
export const update: RouteHandler = async (c) => c.json(await s.updateTeacher(ctx(c), p(c, 'id'), await body(c)));
export const suspend: RouteHandler = async (c) => c.json(await s.suspendTeacher(ctx(c), p(c, 'id'), await body(c)));
export const suspensions: RouteHandler = async (c) => c.json(await s.listTeacherSuspensions(ctx(c), p(c, 'id')));

export const occurrences: RouteHandler = async (c) => c.json(await s.getOccurrences(ctx(c), p(c, 'id'), c.req.query()));
export const defaultJoinUrl: RouteHandler = async (c) => c.json(await s.setDefaultJoinUrl(ctx(c), p(c, 'id'), await body(c)));
export const addSlot: RouteHandler = async (c) => c.json(await s.addAvailability(ctx(c), p(c, 'id'), await body(c)), 201);
export const updateSlot: RouteHandler = async (c) => c.json(await s.updateAvailability(ctx(c), p(c, 'id'), p(c, 'slotId'), await body(c)));
export const removeSlot: RouteHandler = async (c) => c.json(await s.removeAvailability(ctx(c), p(c, 'id'), p(c, 'slotId'), await optionalBody(c)));

export const hours: RouteHandler = async (c) => c.json(await s.getHours(ctx(c), p(c, 'id'), c.req.queries()));
export const rates: RouteHandler = async (c) => c.json(await s.listRates(ctx(c), p(c, 'id')));
export const addRate: RouteHandler = async (c) => c.json(await s.addRate(ctx(c), p(c, 'id'), await body(c)), 201);
