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
  return id;
}

// A service-recorded refund lives in the refunds table (approved pair), never as payments kind='refund'.
async function serviceRefund(paymentId: string, amount: number, currency: 'USD' | 'EGP') {
  const defs = await Promise.all(['billing_refund_approval_guard', 'billing_refund_insert_guard'].map((n) => env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(n).first<{ sql: string }>()));
  await env.DB.batch([env.DB.prepare('DROP TRIGGER billing_refund_approval_guard'), env.DB.prepare('DROP TRIGGER billing_refund_insert_guard')]);
  const at = '2026-10-13T10:00:00.000Z', approval = ulid(), hash = await sha256Hex('ra' + approval);
  await env.DB.prepare(`INSERT INTO refund_approvals (id, payment_id, amount, currency, reason_code, allocations_json, idempotency_key_hash, created_at, created_by, requester_actor) VALUES (?1, ?2, ?3, ?4, 'other', '[]', ?5, ?6, 'user:u_owner', 'user:u_admin')`)
    .bind(approval, paymentId, amount, currency, hash, at).run();
  await env.DB.prepare(`INSERT INTO refunds (id, payment_id, amount, currency, reason_code, allocations_json, idempotency_key_hash, created_at, created_by, approval_id) VALUES (?1, ?2, ?3, ?4, 'other', '[]', ?5, ?6, 'user:u_admin', ?7)`)
    .bind(ulid(), paymentId, amount, currency, hash, at, approval).run();
  await env.DB.batch(defs.map((d) => env.DB.prepare(d!.sql)));
}
const view = (role: any, q = 'month=2026-10') => req('GET', '/reports/marketing-revenue?' + q, role);
beforeEach(async () => {
  const guards = ['billing_refunds_no_delete', 'billing_refund_approvals_no_delete'];
  const defs = await Promise.all(guards.map((g) => env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?1").bind(g).first<{ sql: string }>()));
  await env.DB.batch(guards.map((g) => env.DB.prepare('DROP TRIGGER ' + g)));
  await env.DB.batch(['refunds', 'refund_approvals', 'payment_allocations', 'invoice_lines', 'payments', 'invoices', 'ad_spend_daily'].map((t) => env.DB.prepare('DELETE FROM ' + t)));
  await env.DB.batch(defs.filter((d) => d?.sql).map((d) => env.DB.prepare(d!.sql)));
  await resetFamilies();
});
describe('QA-I31 marketing aggregate revenue', () => {
  it('nets refunds, hides small campaigns (and the next smallest), keeps USD and EGP apart, and never returns an identifier', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 25; i++) { const f = await adFamily('C1', '1', 'usd'); ids.push(f); await pay(f, 1000, 'USD'); }
    for (let i = 0; i < 21; i++) { const f = await adFamily('C4', '1', 'usd'); ids.push(f); await pay(f, 500, 'USD'); }
    for (let i = 0; i < 5; i++) { const f = await adFamily('C2', '1', 'usd'); ids.push(f); await pay(f, 700, 'USD'); }
    const refundedPid = await pay(ids[0]!, 900, 'USD');
    await serviceRefund(refundedPid, 300, 'USD');
    const e = await adFamily('C1', '1', 'egp'); await pay(e, 4800, 'EGP');
    await env.DB.prepare("INSERT INTO exchange_rates(id,from_currency,to_currency,effective_date,rate_scaled,rate_scale,idempotency_key_hash,created_at,created_by) VALUES(?1,'USD','EGP','2026-10-01',48000000,1000000,?2,'2026-10-01T00:00:00.000Z','user:fake')").bind(ulid(), await sha256Hex('rate-q31')).run().catch(() => undefined);
    for (const role of ['marketing', 'admin', 'owner']) {
      const r = await view(role);
      expect(r.status).toBe(200);
      const usd = r.json.rows.filter((x: any) => x.currency === 'USD'), m = usd.find((x: any) => x.level === 'month');
      expect(m).toMatchObject({ paying_families: 51, small_sample: false, net_minor: 25 * 1000 + 21 * 500 + 5 * 700 + 900 - 300 });
      const c = (k: string) => usd.find((x: any) => x.campaign_id === k);
      expect(c('C1')).toMatchObject({ small_sample: false, net_minor: 25 * 1000 + 900 - 300, paying_families: 25 });
      expect(c('C2')).toMatchObject({ small_sample: true, net_minor: null, paying_families: null });
      expect(c('C4')).toMatchObject({ small_sample: true, net_minor: null });
      expect(r.json.rows.filter((x: any) => x.currency === 'EGP').every((x: any) => x.small_sample && x.net_minor === null)).toBe(true);
      const text = JSON.stringify(r.json);
      for (const id of ids) expect(text).not.toContain(id);
      for (const row of r.json.rows) expect(Object.keys(row).sort()).toEqual(['campaign_id', 'currency', 'egp_rate', 'level', 'net_minor', 'paying_families', 'small_sample']);
    }
  });

  it('still subtracts a legacy payments kind=refund row alongside refunds-table rows', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 22; i++) { const f = await adFamily('C9', '1', 'usd'); ids.push(f); await pay(f, 1000, 'USD'); }
    const legacy = ulid();
    await env.DB.prepare(`INSERT INTO payments (id, family_id, kind, amount, currency, paid_at, idempotency_key_hash, request_hash, created_at, updated_at) VALUES (?1, ?2, 'refund', 100, 'USD', '2026-10-14T10:00:00.000Z', ?3, ?4, '2026-10-14T10:00:00.000Z', '2026-10-14T10:00:00.000Z')`)
      .bind(legacy, ids[0]!, await sha256Hex('i' + legacy), await sha256Hex('r' + legacy)).run();
    const pid = await pay(ids[1]!, 500, 'USD');
    await serviceRefund(pid, 200, 'USD');
    const r = await view('owner');
    expect(r.status).toBe(200);
    const usd = r.json.rows.filter((x: any) => x.currency === 'USD'), m = usd.find((x: any) => x.level === 'month');
    expect(m).toMatchObject({ paying_families: 22, net_minor: 22 * 1000 + 500 - 200 - 100 });
    const c9 = usd.find((x: any) => x.campaign_id === 'C9');
    expect(c9).toMatchObject({ net_minor: 22 * 1000 + 500 - 200 - 100 });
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
