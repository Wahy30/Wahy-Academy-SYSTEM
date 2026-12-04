// QA3 at the HTTP layer: every /billing/ body is read with integer-only numbers, so a decimal exchange rate never reached the manual-rate handler.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { req, resetFamilies } from './support/families-harness';
beforeEach(async () => { await env.DB.prepare("DELETE FROM exchange_rates WHERE source LIKE 'manual%'").run().catch(() => undefined); await resetFamilies(); });
const body = (rate: number | string) => ({ effective_date: '2026-01-05', rate, source: 'cbe', reference: 'Fake bulletin', confirm_large_change: false, idempotency_key: crypto.randomUUID() });
it('a decimal manual rate reaches the handler; more than 6 decimals gets the clear message, not the minor-units one', async () => {
  const ok = await req('POST', '/billing/exchange-rates/manual', 'owner', body(48.5));
  expect(ok.status, JSON.stringify(ok.json)).toBe(200);
  const bad = await req('POST', '/billing/exchange-rates/manual', 'owner', body(54.1234567));
  expect(bad.status).toBe(400);
  expect(JSON.stringify(bad.json)).toMatch(/6 decimal/);
  expect(JSON.stringify(bad.json)).not.toMatch(/minor units/);
});
