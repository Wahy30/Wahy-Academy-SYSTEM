import { ApiError } from '../../contracts/api';
import { REASON_TEXT } from '../../shared/reason-text';
import type { RouteHandler } from '../../contracts/module';
import * as s from './service';
import { decisionMetrics as readDecisionMetrics } from './decision-route';
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { weeklyReport, monthlyReport } from './period-reports';
import { readSystemHealth } from './system-health';

type C = Parameters<RouteHandler>[0];
const ctx = (c: C): s.Ctx => {
  if (!c.var.auth) throw new ApiError('unauthorized', REASON_TEXT.sign_in_again, 'sign_in_again');
  return { db: c.env.DB, auth: c.var.auth };
};
export const funnel: RouteHandler = async (c) => c.json(await s.funnel(ctx(c), c.req.queries()));
export const funnelFamilies: RouteHandler = async (c) => c.json(await s.funnelFamilies(ctx(c), c.req.queries()));
export const hours: RouteHandler = async (c) => c.json(await s.hours(ctx(c), c.req.queries()));
export const stopReasons: RouteHandler = async (c) => c.json(await s.stopReasons(ctx(c), c.req.queries()));
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export const acquisition: RouteHandler = async (c) => { c.header('Cache-Control','no-store'); return c.json(await s.acquisition(ctx(c), c.req.queries())); };
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export const decisionMetrics: RouteHandler = async (c) => { c.header('Cache-Control','no-store'); return c.json(await readDecisionMetrics(ctx(c), c.req.queries())); };
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export const weekly: RouteHandler = async (c) => { c.header('Cache-Control','no-store'); return c.json(await weeklyReport(ctx(c), c.req.queries())); };
export const monthly: RouteHandler = async (c) => { c.header('Cache-Control','no-store'); return c.json(await monthlyReport(ctx(c), c.req.queries())); };
export const systemHealth: RouteHandler=async c=>{c.header('Cache-Control','no-store');return c.json(await readSystemHealth(ctx(c),new URL(c.req.url).searchParams));};
// المرحلة ٣
import { adsReport } from './ads';
export const ads: RouteHandler = async (c) => { c.header('Cache-Control','no-store'); return c.json(await adsReport(ctx(c), c.req.queries())); };
import { marketingRevenue } from './marketing-revenue';
import { marketingAds } from './marketing-ads';
export const marketingRevenueRoute: RouteHandler = async (c) => { c.header('Cache-Control','no-store'); return c.json(await marketingRevenue(ctx(c), c.req.queries())); };
export const marketingAdsRoute: RouteHandler = async (c) => { c.header('Cache-Control','no-store'); return c.json(await marketingAds(ctx(c), c.req.queries())); };
export const revenueSeries: RouteHandler = async (c) => { c.header('Cache-Control','no-store'); return c.json(await s.revenueSeries(ctx(c), c.req.queries())); };
