// Claude's ruling (relayed by the parent): marketing's ad-only metrics surface /reports/marketing-ads.
// Per campaign and fixed month at k (settings, floor 10): ad-only cost metrics + first-month ROAS (1 decimal)
// + hours per dollar; no CAC/sales-cost/salary/commission/margin/LTV field; under-k shows small_sample with no
// number, totals included; closed month needs complete spend day coverage like full CAC. Fictional data only.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { sha256Hex } from '../src/shared/crypto';
import { computeStage } from '../src/modules/pipeline/queries';
import { createCard, req, resetFamilies } from './support/families-harness';

let seq = 900;
const clicked = '2026-10-10T12:00:00.000Z';
async function adFamily(campaign: string, ad: string, account: 'usd' | 'egp', at = clicked) {
  const c = await createCard('+1310555' + String(++seq).padStart(4, '0'));
  await env.DB.prepare(`INSERT INTO ads_attribution (id, family_id, campaign_id, campaign_name, adset_id, ad_id, ad_account, clicked_at, touch, created_at, updated_at) VALUES (?1, ?2, ?3, 'Fake campaign ' || ?3, '50', ?4, ?5, ?6, 'first', ?6, ?6)`)
    .bind(ulid(), c.family.id, campaign, ad, account, at).run();
  return c.family.id;
}
async function qualify(f: string) {
  const cur = await computeStage(env.DB, f);
  expect((await req('POST', '/pipeline/families/' + f + '/move', 'admin', { to_stage_key: 'qualified', expected_last_history_id: cur.last_history_id })).status).toBe(200);
}
async function pay(f: string, amount: number, currency: 'USD' | 'EGP', at = '2026-10-12T10:00:00.000Z') {
  const id = ulid();
  await env.DB.prepare(`INSERT INTO payments (id, family_id, kind, amount, currency, paid_at, idempotency_key_hash, request_hash, created_at, updated_at) VALUES (?1, ?2, 'payment', ?3, ?4, ?5, ?6, ?7, ?5, ?5)`)
    .bind(id, f, amount, currency, at, await sha256Hex('i' + id), await sha256Hex('r' + id)).run();
}
async function spend(account: 'usd' | 'egp', campaign: string, ad: string, minor: number, conversations: number, leads: number, date = '2026-10-10') {
  await env.DB.prepare(`INSERT INTO ad_spend_daily (id, date, account, campaign_id, adset_id, ad_id, spend, spend_charged, currency, impressions, conversations, leads, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, '50', ?5, ?6, ?7, ?8, 1000, ?9, ?10, ?11, ?11)`)
    .bind(ulid(), date, account, campaign, ad, account === 'egp' ? Math.round(minor / 1.2) : minor, account === 'egp' ? minor : null, account.toUpperCase(), conversations, leads, new Date().toISOString()).run();
}
// شهر 2026-10 مقفول: التغطية الكاملة لازمة لكل حساب (زي الـ CAC الكامل) — صف صفري لكل يوم بلا حملة.
async function fullCoverage() {
  const rows = [];
  for (const account of ['usd', 'egp']) for (let d = 1; d <= 31; d++) {
    rows.push(env.DB.prepare(`INSERT INTO ad_spend_daily (id, date, account, campaign_id, adset_id, ad_id, spend, spend_charged, currency, impressions, conversations, leads, created_at, updated_at) VALUES (?1, ?2, ?3, '0', '', '', 0, ?4, ?5, 0, 0, 0, ?6, ?6)`)
      .bind(ulid(), '2026-10-' + String(d).padStart(2, '0'), account, account === 'egp' ? 0 : null, account.toUpperCase(), new Date().toISOString()));
  }
  await env.DB.batch(rows);
}
async function setK(v: unknown) {
  await env.DB.prepare("DELETE FROM settings WHERE key='reports.small_sample_k'").run();
  if (v !== null) await env.DB.prepare("INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,'reports.small_sample_k',?2,?3,?3)").bind(ulid(), JSON.stringify(v), new Date().toISOString()).run();
}
const view = (role: any, q = 'month=2026-10') => req('GET', '/reports/marketing-ads?' + q, role);

beforeEach(async () => {
  await env.DB.batch(['payment_allocations', 'invoice_lines', 'payments', 'invoices', 'ad_spend_daily'].map((t) => env.DB.prepare('DELETE FROM ' + t)));
  await env.DB.prepare("DELETE FROM settings WHERE key='reports.small_sample_k'").run();
  const id = ulid(); // exchange_rates append-only: صف جديد بمعرّف جديد في كل اختبار
  await env.DB.prepare("INSERT INTO exchange_rates (id, from_currency, to_currency, effective_date, rate_scaled, rate_scale, idempotency_key_hash, created_at, created_by) VALUES (?1, 'USD', 'EGP', '2026-10-01', 50000000, 1000000, ?2, '2026-10-01T00:00:00Z', 'u_admin')").bind(id, 'erk' + id).run();
  await resetFamilies();
});

describe('marketing ad-only metrics (/reports/marketing-ads)', () => {
  it('computes the six ad-only metrics at k=20, keeps every forbidden cost field out, and totals agree', async () => {
    const fams = [];
    for (let i = 0; i < 25; i++) fams.push(await adFamily('900', '1', 'usd'));
    for (let i = 0; i < 22; i++) await qualify(fams[i]!);
    for (let i = 0; i < 21; i++) await pay(fams[i]!, 10000, 'USD');
    await spend('usd', '900', '1', 310000, 25, 22);
    await fullCoverage();
    const r = await view('marketing');
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ month: '2026-10', k: 20, closed: true, level: 'campaign', currency: 'USD' });
    const row = r.json.rows.find((x: any) => x.campaign_id === '900');
    expect(row.counts).toMatchObject({ conversations: { value: 25 }, qualified: { value: 22 }, paid_families: { value: 21 } });
    expect(row.metrics.cost_per_conversation.value).toBe(12400);
    expect(row.metrics.cost_per_qualified_lead.value).toBe(Math.round(310000 / 22));
    expect(row.metrics.cost_per_paying_family_ads_only.value).toBe(Math.round(310000 / 21));
    expect(row.metrics.roas_first_month.value).toBe(0.7); // 210000/310000 = 0.677 → 0.7 (خانة واحدة)
    expect(row.metrics.cost_per_trial_booked).toMatchObject({ value: null, small_sample: true }); // 0 < k
    expect(row.spend.usd_minor).toBe(310000);
    expect(r.json.total.metrics.hours_added_per_dollar.value).toBe(0); // 0 ساعات ÷ 3100 دولار
    expect(r.json.total.counts.conversations.value).toBe(25);
    const text = JSON.stringify(r.json).toLowerCase();
    for (const banned of ['cac', 'sales_cost', 'ltv', 'margin', 'commission', 'salary', 'payback']) expect(text).not.toContain(banned);
  });

  it('hides a small campaign and suppresses any total that would expose it', async () => {
    const big = [];
    for (let i = 0; i < 25; i++) big.push(await adFamily('901', '1', 'usd'));
    for (const f of big) await pay(f, 10000, 'USD');
    const small = [];
    for (let i = 0; i < 5; i++) small.push(await adFamily('902', '2', 'usd'));
    for (let i = 0; i < 3; i++) await pay(small[i]!, 10000, 'USD');
    await spend('usd', '901', '1', 100000, 25, 0); await spend('usd', '902', '2', 100000, 5, 0);
    await fullCoverage();
    const r = await view('marketing');
    expect(r.status).toBe(200);
    const a = r.json.rows.find((x: any) => x.campaign_id === '901'), b = r.json.rows.find((x: any) => x.campaign_id === '902');
    expect(a.counts.conversations.value).toBe(25);
    expect(a.metrics.cost_per_paying_family_ads_only.value).toBe(4000);
    expect(b.counts.conversations).toEqual({ value: null, small_sample: true });
    expect(b.counts.paid_families).toEqual({ value: null, small_sample: true });
    expect(b.metrics.cost_per_conversation).toMatchObject({ value: null, small_sample: true });
    expect(b.metrics.roas_first_month).toMatchObject({ value: null, small_sample: true });
    // حملة واحدة بس مخفية ← الإجمالي بيتخفي عشان ميكشفهاش بالطرح.
    expect(r.json.total.counts.conversations).toEqual({ value: null, small_sample: true });
    expect(r.json.total.counts.paid_families).toEqual({ value: null, small_sample: true });
    expect(r.json.total.metrics.roas_first_month).toMatchObject({ value: null, small_sample: true });
  });

  it('role matrix: marketing/admin/owner read it, others 403; marketing stays 403 on the full ads report and decision-metrics', async () => {
    await fullCoverage();
    for (const role of ['marketing', 'admin', 'owner']) expect((await view(role)).status).toBe(200);
    for (const role of ['sales', 'coordinator', 'teacher']) expect((await view(role)).status).toBe(403);
    expect((await req('GET', '/reports/ads?from=2026-10-01&to=2026-11-01', 'marketing')).status).toBe(403);
    expect((await req('GET', '/reports/decision-metrics?month=2026-10', 'marketing')).status).toBe(403);
  });

  it('k comes from settings with a hard floor of 10; invalid values fall back to 20', async () => {
    const fams = [];
    for (let i = 0; i < 12; i++) fams.push(await adFamily('903', '1', 'usd'));
    await spend('usd', '903', '1', 60000, 12, 0);
    await fullCoverage();
    const row = (j: any) => j.rows.find((x: any) => x.campaign_id === '903');
    expect(row((await view('marketing')).json).counts.conversations).toEqual({ value: null, small_sample: true }); // 12 < 20
    await setK(10);
    expect((await view('marketing')).json.k).toBe(10);
    expect(row((await view('marketing')).json).counts.conversations.value).toBe(12);
    await setK(5); // تحت الأرضية 10 ← بترجع لـ 10
    expect((await view('marketing')).json.k).toBe(10);
    expect(row((await view('marketing')).json).counts.conversations.value).toBe(12);
    await setK(25); // فوق الافتراضي مسموح
    expect(row((await view('marketing')).json).counts.conversations).toEqual({ value: null, small_sample: true });
    await setK('junk');
    expect((await view('marketing')).json.k).toBe(20);
    expect(row((await view('marketing')).json).counts.conversations).toEqual({ value: null, small_sample: true }); // 12 < 20
  });

  it('suppresses hours per dollar when fewer than k families contribute the added hours', async () => {
    const t = await req('POST', '/teachers', 'admin', { name: 'Fake Teacher Hours', gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600 });
    expect(t.status).toBe(201);
    const sub = async (phone: string) => {
      const f = await createCard(phone);
      const ch = await req('POST', '/families/' + f.family.id + '/children', 'admin', { name: 'Fake Child' });
      expect(ch.status).toBe(201);
      await env.DB.prepare("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-10-05','Africa/Cairo',?5,?5)")
        .bind(ulid(), ch.json.children[0].id, f.family.id, t.json.teacher.id, new Date().toISOString()).run();
    };
    await spend('usd', '907', '1', 200000, 25, 0);
    await fullCoverage();
    for (let i = 0; i < 3; i++) await sub('+1310777' + String(1000 + i));
    let r = await view('marketing');
    expect(r.status).toBe(200);
    expect(r.json.total.metrics.hours_added_per_dollar).toMatchObject({ value: null, small_sample: true });
    for (let i = 3; i < 25; i++) await sub('+1310777' + String(1000 + i));
    r = await view('marketing');
    expect(r.status).toBe(200);
    expect(r.json.total.metrics.hours_added_per_dollar.small_sample).toBe(false);
    expect(r.json.total.metrics.hours_added_per_dollar.value).toBeGreaterThan(0);
  });

  it('closed month without complete day coverage makes the ad-only numbers unavailable like full CAC', async () => {
    const fams = [];
    for (let i = 0; i < 25; i++) fams.push(await adFamily('904', '1', 'usd'));
    for (const f of fams) await pay(f, 10000, 'USD');
    await spend('usd', '904', '1', 100000, 25, 0);
    // من غير fullCoverage: الشهر مقفول والتغطية ناقصة.
    const r = await view('marketing');
    expect(r.status).toBe(200);
    const row = r.json.rows.find((x: any) => x.campaign_id === '904');
    expect(row.counts.conversations.value).toBe(25); // الأعداد حقايق سيستم، بتفضل ظاهرة
    expect(row.metrics.cost_per_conversation).toMatchObject({ value: null, reason: 'missing_source' });
    expect(row.metrics.roas_first_month).toMatchObject({ value: null, reason: 'missing_source' });
    expect(r.json.total.metrics.hours_added_per_dollar).toMatchObject({ value: null, reason: 'missing_source' });
  });

  it('open month reports counts only, with metrics marked incomplete_period', async () => {
    const now = new Date(), iso = now.toISOString(), month = iso.slice(0, 7);
    const fams = [];
    for (let i = 0; i < 25; i++) fams.push(await adFamily('905', '1', 'usd', iso));
    await env.DB.prepare(`INSERT INTO ad_spend_daily (id, date, account, campaign_id, adset_id, ad_id, spend, spend_charged, currency, impressions, conversations, leads, created_at, updated_at) VALUES (?1, ?2, 'usd', '905', '50', '1', 50000, NULL, 'USD', 1000, 25, 0, ?3, ?3)`)
      .bind(ulid(), iso.slice(0, 10), iso).run();
    const r = await view('marketing', 'month=' + month);
    expect(r.status).toBe(200);
    expect(r.json.closed).toBe(false);
    const row = r.json.rows.find((x: any) => x.campaign_id === '905');
    expect(row.counts.conversations.value).toBe(25);
    expect(row.metrics.cost_per_conversation).toMatchObject({ value: null, reason: 'incomplete_period' });
  });
});
