// معيار المرحلة ٣ (CLAUDE.md §١٢ + TASKS.md «مطابقة ميتا بالأكاديمية + مؤشرات الإعلانات»):
// تكلفة المحادثة / CPQL / تكلفة التجربة / تكلفة الأسرة المدفوعة / ROAS أول شهر / CAC، بتاريخ أول محادثة، لكل حملة أو إعلان،
// مع ميتا جنب السيستم، والمصري بسعر الصرف، وتنبيه «عينة صغيرة». بيانات وهمية بس.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { sha256Hex } from '../src/shared/crypto';
import { computeStage } from '../src/modules/pipeline/queries';
import { toUsdMinor, loadAdsRates, paymentCairoDate } from '../src/modules/reports/ads';
import { createCard, req, resetFamilies } from './support/families-harness';

let seq = 600;
const day = '2026-10-10', clicked = '2026-10-10T12:00:00.000Z';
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
async function pay(f: string, amount: number, currency: 'USD' | 'EGP', paidAt = '2026-10-12T10:00:00.000Z') {
  const id = ulid();
  await env.DB.prepare(`INSERT INTO payments (id, family_id, kind, amount, currency, paid_at, idempotency_key_hash, request_hash, created_at, updated_at) VALUES (?1, ?2, 'payment', ?3, ?4, ?5, ?6, ?7, ?5, ?5)`)
    .bind(id, f, amount, currency, paidAt, await sha256Hex('i' + id), await sha256Hex('r' + id)).run();
}
async function spend(account: 'usd' | 'egp', campaign: string, ad: string, minor: number, conversations: number, leads: number, date = day) {
  await env.DB.prepare(`INSERT INTO ad_spend_daily (id, date, account, campaign_id, adset_id, ad_id, spend, spend_charged, currency, impressions, conversations, leads, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, '50', ?5, ?6, ?7, ?8, 1000, ?9, ?10, ?11, ?11)`)
    .bind(ulid(), date, account, campaign, ad, account === 'egp' ? Math.round(minor / 1.2) : minor, account === 'egp' ? minor : null, account.toUpperCase(), conversations, leads, new Date().toISOString()).run();
}
const report = (q: string, role: any = 'owner') => req('GET', '/reports/ads?' + q, role);

beforeEach(async () => {
  await env.DB.batch(['payment_allocations', 'invoice_lines', 'payments', 'invoices', 'ad_spend_daily'].map((t) => env.DB.prepare('DELETE FROM ' + t)));
  await resetFamilies();
});

describe('تقرير الإعلانات', () => {
  it('الحسابات بتاريخ أول محادثة لكل حملة، ميتا جنب السيستم، وعينة صغيرة', async () => {
    const a = await adFamily('900', '1', 'usd'), b = await adFamily('900', '2', 'usd'), c = await adFamily('900', '2', 'usd');
    await adFamily('900', '1', 'usd', '2026-09-01T12:00:00.000Z'); // أول محادثة برّا الفترة ← مش في الفوج
    await qualify(a); await qualify(b);
    await pay(a, 20000, 'USD'); await pay(a, 5000, 'USD', '2026-10-12T11:00:00.000Z'); // أول دفعة بس في ROAS أول شهر
    await spend('usd', '900', '1', 30000, 5, 4); await spend('usd', '900', '2', 30000, 2, 1);
    const r = await report('from=2026-10-01&to=2026-11-01');
    expect(r.status).toBe(200);
    expect(r.json.basis).toBe('first_conversation');
    const row = r.json.rows.find((x: any) => x.campaign_id === '900');
    expect(row).toMatchObject({
      ad_account: 'usd', name: 'Fake campaign 900',
      meta: { spend_usd_minor: 60000, conversations: 7, leads: 5 },
      system: { conversations: 3, qualified: 2, trials_booked: 0, paid_families: 1, first_payment_usd_minor: 20000 },
      reconciliation: { conversations_gap: -4, leads_vs_qualified_gap: -3 },
    });
    expect(row.metrics.cost_per_conversation).toEqual({ value: 20000, source: 'meta+system', small_sample: true, reason: null });
    expect(row.metrics.cpql.value).toBe(30000);
    expect(row.metrics.cost_per_paid_family.value).toBe(60000);
    expect(row.metrics.roas_first_month.value).toBeCloseTo(0.3333, 4);
    expect(row.metrics.cost_per_trial_booked).toMatchObject({ value: null, reason: 'zero_denominator' });
    expect(r.json.total.metrics.cac).toMatchObject({ value: null, reason: 'sales_cost_missing' });

    const ads = await report('from=2026-10-01&to=2026-11-01&level=ad');
    expect(ads.json.rows.map((x: any) => [x.ad_id, x.system.conversations, x.meta.spend_usd_minor]).sort()).toEqual([['1', 1, 30000], ['2', 2, 30000]]);
    void c;
  });

  it('الصلاحيات: المالك والإدارة بس (التسويق لسطح marketing-ads)، والمدخلات بتتحقق', async () => {
    for (const role of ['owner', 'admin']) expect((await report('from=2026-10-01&to=2026-11-01', role)).status).toBe(200);
    // Claude: التقرير ده فيه CAC كامل وتكلفة مبيعات ← التسويق 403، وسطحه /reports/marketing-ads.
    for (const role of ['marketing', 'sales', 'coordinator', 'teacher']) expect((await report('from=2026-10-01&to=2026-11-01', role)).status).toBe(403);
    expect((await report('from=2026-10-01&to=2027-10-01')).status).toBe(400);
    expect((await report('from=2026-10-01&to=2026-11-01&level=x')).status).toBe(400);
  });

  it('تحويل العملة بالاتجاهين', () => {
    const rates = [{ from_currency: 'EGP', to_currency: 'USD', effective_date: '2026-01-01', rate_scaled: 20000 }];
    expect(toUsdMinor(500000, 'EGP', '2026-02-01', rates)).toBe(10000);
    expect(toUsdMinor(500000, 'EGP', '2025-12-31', rates)).toBeNull();
    expect(toUsdMinor(123, 'USD', '2020-01-01', [])).toBe(123);
    expect(toUsdMinor(500000, 'EGP', '2026-02-01', [{ from_currency: 'GBP', to_currency: 'EGP', effective_date: '2026-01-01', rate_scaled: 60_000_000 }])).toBeNull(); // تدقيق ٣٣ L2: اتجاه مجهول fail closed
  });

  it('مراجعة جزء ٢٣ N1: التقييم بيتجاهل صفوف خارج حدود الاتجاه (زبالة ما قبل الحارس) في الاتجاهين', () => {
    const good = { from_currency: 'USD', to_currency: 'EGP', effective_date: '2026-01-01', rate_scaled: 48000000 };
    const garbageFwd = { from_currency: 'USD', to_currency: 'EGP', effective_date: '2026-01-10', rate_scaled: 1000000 }; // أحدث لكن زبالة
    const garbageRev = { from_currency: 'EGP', to_currency: 'USD', effective_date: '2026-01-11', rate_scaled: 500 }; // تحت حد الاتجاه المعكوس
    const clean = toUsdMinor(96000000, 'EGP', '2026-01-15', [good]);
    expect(clean).not.toBeNull();
    expect(toUsdMinor(96000000, 'EGP', '2026-01-15', [good, garbageFwd, garbageRev])).toBe(clean);
    expect(toUsdMinor(96000000, 'EGP', '2026-01-15', [garbageFwd, garbageRev])).toBeNull(); // مفيش سعر سليم ← unavailable مش رقم غلط
  });
  it('الحساب المصري بـ spend_charged بسعر الصرف، ومن غير سعر ← unavailable', async () => {
    await adFamily('901', '7', 'egp');
    await spend('egp', '901', '7', 500000, 3, 1); // 5,000 جنيه شامل VAT
    let r = await report('from=2026-10-01&to=2026-11-01');
    let row = r.json.rows.find((x: any) => x.campaign_id === '901');
    expect(row.meta).toMatchObject({ spend_native_minor: 500000, spend_currency: 'EGP', spend_usd_minor: null });
    expect(row.metrics.cost_per_conversation.reason).toBe('missing_exchange_rate');
    await env.DB.prepare(`INSERT INTO exchange_rates (id, from_currency, to_currency, effective_date, rate_scaled, rate_scale, idempotency_key_hash, created_at, created_by) VALUES (?1, 'USD', 'EGP', '2026-10-01', 50000000, 1000000, ?2, ?3, 'u_admin')`)
      .bind(ulid(), await sha256Hex('rate1'), new Date().toISOString()).run();
    r = await report('from=2026-10-01&to=2026-11-01');
    row = r.json.rows.find((x: any) => x.campaign_id === '901');
    expect(row.meta.spend_usd_minor).toBe(10000); // 5,000 ÷ 50 = 100 دولار
    expect(row.metrics.cost_per_conversation.value).toBe(10000);
    // Codex re-review on PR #25: a held rate (jump over 3%, awaiting owner) is never used by the ads report.
    await env.DB.prepare(`INSERT INTO exchange_rates (id, from_currency, to_currency, effective_date, rate_scaled, rate_scale, idempotency_key_hash, created_at, created_by, status) VALUES (?1, 'USD', 'EGP', '2026-10-05', 70000000, 1000000, ?2, ?3, 'u_admin', 'held')`)
      .bind(ulid(), await sha256Hex('rate-held'), new Date().toISOString()).run();
    r = await report('from=2026-10-01&to=2026-11-01');
    row = r.json.rows.find((x: any) => x.campaign_id === '901');
    expect(row.meta.spend_usd_minor).toBe(10000);
  });

});

describe('إكمال الإسناد من الصرف', () => {
  it('أسرة جاية بـ ad_id بس (من respond.io) بتتنسب لحملتها من صفوف الصرف', async () => {
    const c = await createCard('+1310555' + String(++seq).padStart(4, '0'));
    await env.DB.prepare(`INSERT INTO ads_attribution (id, family_id, ad_id, ctwa_clid, clicked_at, touch, created_at, updated_at) VALUES (?1, ?2, '4242', 'clid-x', ?3, 'first', ?3, ?3)`)
      .bind(ulid(), c.family.id, clicked).run();
    await spend('usd', '905', '4242', 10000, 1, 0);
    const r = await report('from=2026-10-01&to=2026-11-01');
    expect(r.json.rows.find((x: any) => x.campaign_id === '905')).toMatchObject({ ad_account: 'usd', system: { conversations: 1 }, meta: { spend_usd_minor: 10000 } });
  });
});
describe('P62-M4 same-day rate tie-break', () => {
  it('toUsdMinor uses the latest-created row (highest id) of a day regardless of row order, like every other exchange_rates reader', () => {
    const a = { id: '01A', from_currency: 'USD', to_currency: 'EGP', effective_date: '2026-02-01', rate_scaled: 50_000_000 };
    const b = { id: '01B', from_currency: 'USD', to_currency: 'EGP', effective_date: '2026-02-01', rate_scaled: 51_000_000 };
    const want = toUsdMinor(510000, 'EGP', '2026-02-01', [b]);
    expect(toUsdMinor(510000, 'EGP', '2026-02-01', [a, b])).toBe(want);
    expect(toUsdMinor(510000, 'EGP', '2026-02-01', [b, a])).toBe(want);
  });
});
it('تدقيق ٣٣ F4: سعر غير صحيح (كسري) في الجدول بيتخطى — unavailable مش استثناء',()=>{
  const bad = [{ from_currency: 'USD', to_currency: 'EGP', effective_date: '2026-01-01', rate_scaled: 48_500_000.5 }];
  expect(toUsdMinor(500000, 'EGP', '2026-02-01', bad)).toBeNull();
});

it('تدقيق ٣٣ F5: تحميل الأسعار مش مقيد بآخر الفترة — دفعة أول شهر أو تكلفة مبيعات بتاريخ بعد الفترة بتاخد سعر يومها', async () => {
  await env.DB.prepare("DELETE FROM exchange_rates WHERE id LIKE 'f5%'").run().catch(() => null);
  await env.DB.prepare("INSERT INTO exchange_rates(id,from_currency,to_currency,effective_date,rate_scaled,rate_scale,idempotency_key_hash,created_at,created_by,source,status) VALUES('f5_nov','USD','EGP','2031-11-20',48000000,1000000,'f5k1','2031-11-20T00:00:00Z','cron:daily','open_er_api','accepted'),('f5_dec','USD','EGP','2031-12-10',50000000,1000000,'f5k2','2031-12-10T00:00:00Z','cron:daily','open_er_api','accepted')").run();
  const rates = await loadAdsRates(env.DB);
  const mine = rates.filter((r) => r.id?.startsWith('f5_'));
  expect(mine.map((r) => r.id)).toEqual(expect.arrayContaining(['f5_nov', 'f5_dec']));
  expect(toUsdMinor(5_000_000, 'EGP', '2031-12-15', rates)).toBe(100000); // سعر ديسمبر ٥٠ مش نوفمبر ٤٨
});

it('تدقيق ٣٤ N5/Gemini 2: تحميل الأسعار متقيد بأحدث تاريخ مطلوب وباتجاهي USD/EGP بس، وأحدث سعر قبل كل تاريخ لسه بيتختار', async () => {
  await env.DB.prepare("INSERT INTO exchange_rates(id,from_currency,to_currency,effective_date,rate_scaled,rate_scale,idempotency_key_hash,created_at,created_by,source,status) VALUES('n5_a','USD','EGP','2032-01-10',48000000,1000000,'n5_ka','2032-01-10T00:00:00Z','cron:daily','open_er_api','accepted'),('n5_b','USD','EGP','2032-02-20',50000000,1000000,'n5_kb','2032-02-20T00:00:00Z','cron:daily','open_er_api','accepted')").run();
  const rates = await loadAdsRates(env.DB, '2032-01-31');
  const ids = rates.map((r) => r.id);
  expect(ids).toContain('n5_a'); expect(ids).not.toContain('n5_b'); // بعد الحد
  expect(rates.every((r) => r.effective_date <= '2032-01-31')).toBe(true);
  expect(rates.every((r) => (r.from_currency === 'USD' && r.to_currency === 'EGP') || (r.from_currency === 'EGP' && r.to_currency === 'USD'))).toBe(true);
  expect(toUsdMinor(4_800_000, 'EGP', '2032-01-31', rates)).toBe(100000);
});

it('تدقيق ٣٤ N7: دفعة بعد منتصف الليل بتوقيت القاهرة بتاخد تاريخ القاهرة (مش أول ١٠ حروف من UTC)', () => {
  expect(paymentCairoDate('2031-06-10T22:30:00.000Z')).toBe('2031-06-11'); // ٠١:٣٠ صباحًا بالقاهرة (توقيت صيفي)
  expect(paymentCairoDate('2031-01-10T21:30:00.000Z')).toBe('2031-01-10'); // ٢٣:٣٠ شتاءً: نفس اليوم
  expect(paymentCairoDate('garbage')).toBeNull();
});

it('QA: صرف إعلانات بالجنيه بيتحول لدولار بسعر يوم الصرف نفسه (لكل تاريخ سعره)، والتاريخ اللي بعده بيمسك آخر سعر قبله', async () => {
  const rate = (id: string, d: string, scaled: number) => env.DB.prepare("INSERT INTO exchange_rates(id,from_currency,to_currency,effective_date,rate_scaled,rate_scale,idempotency_key_hash,created_at,created_by,source,status) VALUES(?1,'USD','EGP',?2,?3,1000000,?4,?5,'cron:daily','open_er_api','accepted')").bind(id, d, scaled, 'qa_k_' + id, d + 'T00:00:00Z').run();
  await rate('zqa_oct10', '2026-10-10', 50_000_000); await rate('zqa_oct11', '2026-10-11', 40_000_000);
  await spend('egp', '910', '1', 5_000_000, 1, 1, '2026-10-10'); // ٥٠٬٠٠٠ جنيه ÷ ٥٠ = ١٬٠٠٠ دولار = 100000 سنت
  await spend('egp', '910', '1', 5_000_000, 1, 1, '2026-10-11'); // ÷ ٤٠ = 125000 سنت
  await spend('egp', '910', '1', 5_000_000, 1, 1, '2026-10-13'); // مفيش سعر ١٣ ← آخر سعر قبله (١١) = 125000
  await adFamily('910', '1', 'egp');
  const r = await report('from=2026-10-01&to=2026-11-01');
  expect(r.status).toBe(200);
  const row = r.json.rows.find((x: any) => x.campaign_id === '910');
  expect(row.meta).toMatchObject({ spend_currency: 'EGP', spend_native_minor: 15_000_000, spend_usd_minor: 350_000 });
});
