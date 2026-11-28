import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { ACTIVE_PACKAGE_KEYS } from '../src/modules/subscriptions/keys';
import { resetFamilies } from './support/families-harness';

const sql = (s: string) => s.split('\n').filter((l) => !l.startsWith('--')).join('\n');
// قائمة أحمد (٢٨ نوفمبر ٢٠٢٦): دولار للشهر بعد خصم الباقات، مفتاح الباقة m<دقايق>_w<حصص>.
const LIST: Record<string, number> = {
  m30_w2: 32, m30_w3: 48, m30_w4: 64, m30_w5: 70,
  m45_w2: 48, m45_w3: 72, m45_w4: 84, m45_w5: 105,
  m60_w2: 64, m60_w3: 84, m60_w4: 112, m60_w5: 140,
};
const current = async () => {
  const r = await env.DB.prepare(
    `SELECT p.key AS key, l.amount AS amount FROM packages p JOIN price_list l ON l.package_id=p.id AND l.currency='USD' AND l.deleted_at IS NULL
     WHERE l.effective_from=(SELECT MAX(effective_from) FROM price_list WHERE package_id=p.id AND currency='USD' AND deleted_at IS NULL AND effective_from<='2026-12-01') ORDER BY p.key`,
  ).all<{ key: string; amount: number }>();
  return Object.fromEntries(r.results.map((x) => [x.key, x.amount]));
};

describe('real price list seed (test env only)', () => {
  beforeEach(async () => { await resetFamilies(); await env.DB.prepare(sql(env.TEST_STAGING_SEED)).run(); });

  it('covers exactly the 12 sold packages, in cents, over the fake staging seed', async () => {
    await env.DB.prepare(sql(env.TEST_STAGING_REAL_SEED)).run();
    const cur = await current();
    for (const k of ACTIVE_PACKAGE_KEYS) expect(cur[k], k).toBe(LIST[k] * 100);
    expect(Object.keys(LIST).sort()).toEqual([...ACTIVE_PACKAGE_KEYS].sort());
  });

  it('is idempotent and never touches the fake seed rows', async () => {
    const fake = async () => (await env.DB.prepare(`SELECT * FROM price_list WHERE id LIKE 'pl_staging_%' ORDER BY id`).all()).results;
    const before = await fake();
    expect(before.length).toBeGreaterThan(0);
    await env.DB.prepare(sql(env.TEST_STAGING_REAL_SEED)).run();
    const n1 = (await env.DB.prepare(`SELECT count(*) AS c FROM price_list`).first<{ c: number }>())!.c;
    await env.DB.prepare(sql(env.TEST_STAGING_REAL_SEED)).run();
    expect((await env.DB.prepare(`SELECT count(*) AS c FROM price_list`).first<{ c: number }>())!.c).toBe(n1);
    expect(n1).toBe(before.length + 12);
    expect(await fake()).toEqual(before);
  });

  it('exactly six packages carry the 12.5% package discount and six are at the full per-session price (4/6/8 dollars)', () => {
    const base: Record<number, number> = { 30: 4, 45: 6, 60: 8 };
    const discounted = ['m30_w5', 'm45_w4', 'm45_w5', 'm60_w3', 'm60_w4', 'm60_w5'];
    for (const [k, v] of Object.entries(LIST)) {
      const [, m, w] = /m(\d+)_w(\d)/.exec(k)!;
      const full = base[+m] * 4 * +w;
      expect(v, k).toBe(discounted.includes(k) ? full * 0.875 : full);
    }
    expect(Object.keys(LIST).filter((k) => !discounted.includes(k))).toHaveLength(6);
  });
});
