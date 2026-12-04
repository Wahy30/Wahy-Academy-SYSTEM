// QA-I23: /billing/prices must agree with /subscriptions/packages about which packages are active.
import { beforeAll, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { req, resetFamilies } from './support/families-harness';

beforeAll(async () => { await resetFamilies(); });
describe('prices and packages agree on package_active', () => {
  it('an inactive package is inactive in both lists, an active one is active in both', async () => {
    await env.DB.prepare("UPDATE packages SET active=0 WHERE id='pkg_m30_w1'").run();
    const packages = await req('GET', '/subscriptions/packages', 'owner'), prices = await req('GET', '/billing/prices', 'owner');
    expect(packages.status).toBe(200); expect(prices.status).toBe(200);
    const list: { id: string; active: boolean | number }[] = Array.isArray(packages.json) ? packages.json : packages.json.packages ?? packages.json.items;
    const rows: { package_id: string; package_active: boolean }[] = prices.json.rows;
    const byPackage = new Map(list.map((p) => [p.id, Boolean(p.active)]));
    expect(byPackage.get('pkg_m30_w1')).toBe(false);
    expect(prices.json.packages.find((p: { id: string }) => p.id === 'pkg_m30_w1').active).toBe(false);
    for (const r of rows) expect(r.package_active, r.package_id).toBe(byPackage.get(r.package_id));
    await env.DB.prepare("UPDATE packages SET active=1 WHERE id='pkg_m30_w1'").run();
  });
});
