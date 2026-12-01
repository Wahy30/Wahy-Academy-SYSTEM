// معيار المرحلة ٣ (CLAUDE.md §١٢ + TASKS.md «مطابقة ميتا بالأكاديمية + مؤشرات الإعلانات»):
// تكلفة المحادثة / CPQL / تكلفة التجربة / تكلفة الأسرة المدفوعة / ROAS أول شهر / CAC، بتاريخ أول محادثة، لكل حملة أو إعلان،
// مع ميتا جنب السيستم، والمصري بسعر الصرف، وتنبيه «عينة صغيرة». بيانات وهمية بس.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { sha256Hex } from '../src/shared/crypto';
import { createCard, req, resetFamilies } from './support/families-harness';

let seq = 600;
const day = '2026-10-10', clicked = '2026-10-10T12:00:00.000Z';
async function adFamily(campaign: string, ad: string, account: 'usd' | 'egp', at = clicked) {
  const c = await createCard('+1310555' + String(++seq).padStart(4, '0'));
  await env.DB.prepare(`INSERT INTO ads_attribution (id, family_id, campaign_id, campaign_name, adset_id, ad_id, ad_account, clicked_at, touch, created_at, updated_at) VALUES (?1, ?2, ?3, 'Fake campaign ' || ?3, '50', ?4, ?5, ?6, 'first', ?6, ?6)`)
    .bind(ulid(), c.family.id, campaign, ad, account, at).run();
  return c.family.id;
}
async function pay(f: string, amount: number, currency: 'USD' | 'EGP') {
  const id = ulid();
  await env.DB.prepare(`INSERT INTO payments (id, family_id, kind, amount, currency, paid_at, idempotency_key_hash, request_hash, created_at, updated_at) VALUES (?1, ?2, 'payment', ?3, ?4, ?5, ?6, ?7, ?5, ?5)`)
    .bind(id, f, amount, currency, '2026-10-12T10:00:00.000Z', await sha256Hex('i' + id), await sha256Hex('r' + id)).run();
}

async function refund(f: string, amount: number, currency: 'USD' | 'EGP') {
  const id = ulid();
  await env.DB.prepare(`INSERT INTO payments (id, family_id, kind, amount, currency, paid_at, idempotency_key_hash, request_hash, created_at, updated_at) VALUES (?1, ?2, 'refund', ?3, ?4, ?5, ?6, ?7, ?5, ?5)`)
    .bind(id, f, amount, currency, '2026-10-13T10:00:00.000Z', await sha256Hex('i' + id), await sha256Hex('r' + id)).run();
}
const view = (role: any, q = 'month=2026-10') => req('GET', '/reports/marketing-revenue?' + q, role);
beforeEach(async () => {
  await env.DB.batch(['payment_allocations', 'invoice_lines', 'payments', 'invoices', 'ad_spend_daily'].map((t) => env.DB.prepare('DELETE FROM ' + t)));
  await resetFamilies();
});
describe('QA-I31 marketing aggregate revenue', () => {
  it('nets refunds, hides small campaigns (and the next smallest), keeps USD and EGP apart, and never returns an identifier', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 25; i++) { const f = await adFamily('C1', '1', 'usd'); ids.push(f); await pay(f, 1000, 'USD'); }
    for (let i = 0; i < 21; i++) { const f = await adFamily('C4', '1', 'usd'); ids.push(f); await pay(f, 500, 'USD'); }
    for (let i = 0; i < 5; i++) { const f = await adFamily('C2', '1', 'usd'); ids.push(f); await pay(f, 700, 'USD'); }
    await refund(ids[0]!, 300, 'USD');
    const e = await adFamily('C1', '1', 'egp'); await pay(e, 4800, 'EGP');
    await env.DB.prepare("INSERT INTO exchange_rates(id,from_currency,to_currency,effective_date,rate_scaled,rate_scale,idempotency_key_hash,created_at,created_by) VALUES(?1,'USD','EGP','2026-10-01',48000000,1000000,?2,'2026-10-01T00:00:00.000Z','user:fake')").bind(ulid(), await sha256Hex('rate-q31')).run().catch(() => undefined);
    for (const role of ['marketing', 'admin', 'owner']) {
      const r = await view(role);
      expect(r.status).toBe(200);
      const usd = r.json.rows.filter((x: any) => x.currency === 'USD'), m = usd.find((x: any) => x.level === 'month');
      expect(m).toMatchObject({ paying_families: 51, small_sample: false, net_minor: 25 * 1000 + 21 * 500 + 5 * 700 - 300 });
      const c = (k: string) => usd.find((x: any) => x.campaign_id === k);
      expect(c('C1')).toMatchObject({ small_sample: false, net_minor: 24700, paying_families: 25 });
      expect(c('C2')).toMatchObject({ small_sample: true, net_minor: null, paying_families: null });
      expect(c('C4')).toMatchObject({ small_sample: true, net_minor: null });
      expect(r.json.rows.filter((x: any) => x.currency === 'EGP').every((x: any) => x.small_sample && x.net_minor === null)).toBe(true);
      const text = JSON.stringify(r.json);
      for (const id of ids) expect(text).not.toContain(id);
      for (const row of r.json.rows) expect(Object.keys(row).sort()).toEqual(['campaign_id', 'currency', 'egp_rate', 'level', 'net_minor', 'paying_families', 'small_sample']);
    }
  });
  it('other roles are refused and the month is validated', async () => {
    for (const role of ['sales', 'coordinator', 'teacher']) expect((await view(role)).status).toBe(403);
    expect((await view('owner', 'month=2026-13')).status).toBe(400);
  });
  it('QA-I31 admin reads the manual ad-spend accounts but cannot write; marketing and others still cannot use that screen', async () => {
    const a = await req('GET', '/billing/ad-spend/accounts', 'admin');
    expect(a.status).toBe(200); expect(a.json.can_enter_manual).toBe(false);
    expect((await req('GET', '/billing/ad-spend/accounts', 'owner')).json.can_enter_manual).toBe(true);
    for (const [path, body] of [['/billing/ad-spend/accounts', {}], ['/billing/ad-spend/manual', {}]] as const) expect((await req('POST', path, 'admin', body)).status).toBe(403);
    for (const role of ['marketing', 'sales', 'coordinator']) expect((await req('GET', '/billing/ad-spend/accounts', role as any)).status).toBe(403);
    expect((await req('GET', '/reports/decision-metrics?month=2026-10', 'admin')).status).toBe(200);
  });
});
