// routes وحدة families → service (مفيش منطق هنا). الصلاحية على كل route في module.ts.
import { ApiError } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import type { RouteHandler } from '../../contracts/module';
import { readJsonObject } from '../../shared/body';
import * as s from './service';
import { listLost } from './queries';

type C = Parameters<RouteHandler>[0];

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
const body = (c: C) => readJsonObject(c.req.raw);
const ctx = (c: C): s.Ctx => {
  if (!c.var.auth) throw new ApiError('unauthorized', REASON_TEXT.sign_in_again, 'sign_in_again');
  return { db: c.env.DB, tx: c.var.tx, auth: c.var.auth, now: new Date() };
};
const p = (c: C, k: string) => c.req.param(k)!;

export const list: RouteHandler = async (c) => c.json(await s.listFamilies(ctx(c), c.req.query()));
export const lost: RouteHandler = async (c) => {
  const x = ctx(c);
  return c.json(await listLost(x.db, x.auth, x.now, c.req.query()));
};
export const lookup: RouteHandler = async (c) => c.json(await s.lookupPhone(ctx(c), c.req.query('phone')));
export const names: RouteHandler = async (c) => c.json(await s.familyNames(ctx(c), c.req.query('ids')));
export const get: RouteHandler = async (c) => c.json(await s.getCard(ctx(c), p(c, 'id')));
export const create: RouteHandler = async (c) => c.json(await s.createFamily(ctx(c), await body(c)), 201);
export const update: RouteHandler = async (c) => c.json(await s.updateFamily(ctx(c), p(c, 'id'), await body(c)));
export const backfillOptOutSuppression: RouteHandler = async (c) => c.json(await s.backfillOptOutSuppression(ctx(c)));
export const optOut: RouteHandler = async (c) => c.json(await s.setOptOut(ctx(c), p(c, 'id'), await body(c)));

export const addContact: RouteHandler = async (c) => c.json(await s.addContact(ctx(c), p(c, 'id'), await body(c)), 201);
export const updateContact: RouteHandler = async (c) => c.json(await s.updateContact(ctx(c), p(c, 'id'), p(c, 'contactId'), await body(c)));
export const removeContact: RouteHandler = async (c) => c.json(await s.removeContact(ctx(c), p(c, 'id'), p(c, 'contactId'), await body(c)));

export const addChild: RouteHandler = async (c) => c.json(await s.addChild(ctx(c), p(c, 'id'), await body(c)), 201);
export const updateChild: RouteHandler = async (c) => c.json(await s.updateChild(ctx(c), p(c, 'id'), p(c, 'childId'), await body(c)));
export const removeChild: RouteHandler = async (c) => c.json(await s.removeChild(ctx(c), p(c, 'id'), p(c, 'childId'), await body(c)));

export const answer: RouteHandler = async (c) => c.json(await s.answerQuestion(ctx(c), p(c, 'id'), await body(c)));
export const objection: RouteHandler = async (c) => c.json(await s.addObjection(ctx(c), p(c, 'id'), await body(c)), 201);

export const createReferral: RouteHandler = async (c) => c.json({ referral: await s.createReferral(ctx(c), await body(c)) }, 201);
export const rewardReferral: RouteHandler = async (c) => c.json({ referral: await s.setReferralReward(ctx(c), p(c, 'id'), await body(c)) });

export const preapprovedList: RouteHandler = async (c) => c.json({ messages: await s.listPreapproved(c.env.DB) });
export const preapprovedCreate: RouteHandler = async (c) => c.json({ message: await s.createPreapproved(ctx(c), await body(c)) }, 201);
export const preapprovedUpdate: RouteHandler = async (c) => c.json({ message: await s.updatePreapproved(ctx(c), p(c, 'id'), await body(c)) });

export const merge: RouteHandler = async (c) => c.json(await s.mergeFamilies(ctx(c), p(c, 'id'), await body(c)));
export const anonymize: RouteHandler = async (c) => c.json(await s.anonymizeFamily(ctx(c), p(c, 'id'), await body(c)));

// ===== المرحلة ٢ =====
import * as p2 from './phase2';
export const prioritySuggestion: RouteHandler = async (c) => c.json(await p2.decidePrioritySuggestion(ctx(c), p(c, 'id'), await body(c)));
export const referralAsks: RouteHandler = async (c) => c.json(await p2.listReferralAsks(ctx(c), p(c, 'id')));
export const referralAskCreate: RouteHandler = async (c) => c.json(await p2.recordReferralAsk(ctx(c), p(c, 'id'), c.req.raw.body ? await body(c) : {}), 201);
export const referralAskOutcome: RouteHandler = async (c) => c.json(await p2.referralAskOutcome(ctx(c), p(c, 'id'), p(c, 'askId'), await body(c)));
export const consents: RouteHandler = async (c) => c.json(await p2.listConsents(ctx(c), p(c, 'id')));
export const consentCreate: RouteHandler = async (c) => c.json(await p2.recordConsent(ctx(c), p(c, 'id'), await body(c)), 201);
export const consentWithdraw: RouteHandler = async (c) => c.json(await p2.withdrawConsent(ctx(c), p(c, 'id'), p(c, 'consentId')));
export const testimonials: RouteHandler = async (c) => c.json(await p2.availableTestimonials(c.env.DB, c.req.query('scope')));
