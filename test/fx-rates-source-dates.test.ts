// Codex re-review #25: the adapters used to discard each source's rate date, so a stale or
// future-dated payload (CDN cache, replayed body) was accepted as fresh and bypassed the 5-day
// stale alert. Each source's payload date is now validated: missing, future or >5 days old rejects the source.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchAllRates } from '../src/integrations/fx-rates';

const TODAY = '2031-03-10';
const fresh = (er: number, date = TODAY) => ({
  'open.er-api.com': { result: 'success', time_last_update_unix: Date.parse(date + 'T00:00:01Z') / 1000, rates: { EGP: er } },
  jsdelivr: { date, usd: { egp: er } },
  'currency-api.pages.dev': { date, usd: { egp: er } },
});
function stub(map: Record<string, unknown>) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (u: RequestInfo | URL) => {
    const url = String(u), k = Object.keys(map).find((x) => url.includes(x));
    if (!k || map[k] === null) throw new Error('down');
    return new Response(JSON.stringify(map[k]), { status: 200 });
  });
}
afterEach(() => vi.restoreAllMocks());

describe('source payload date validation (Codex #25)', () => {
  it('accepts payloads dated today', async () => {
    stub(fresh(48.5));
    const r = await fetchAllRates(TODAY);
    expect(r.filter((x) => x.ok)).toHaveLength(3);
  });
  it('rejects a payload older than 5 days even with a valid-looking rate', async () => {
    const m = fresh(48.5);
    m['open.er-api.com'] = { ...m['open.er-api.com'], time_last_update_unix: Date.parse('2031-03-01T00:00:01Z') / 1000 };
    stub(m);
    const r = await fetchAllRates(TODAY);
    const stale = r.find((x) => x.code === 'open_er_api');
    expect(stale).toMatchObject({ ok: false, rate_scaled: null, error: 'stale_payload' });
    expect(r.filter((x) => x.ok)).toHaveLength(2);
  });
  it('rejects a future-dated payload', async () => {
    const m = fresh(48.5, '2031-04-01');
    stub(m);
    const r = await fetchAllRates(TODAY);
    expect(r.every((x) => !x.ok && x.error === 'future_payload')).toBe(true);
  });
  it('rejects a payload with no parseable date (fail closed on shape change)', async () => {
    stub({ 'open.er-api.com': { result: 'success', rates: { EGP: 48.5 } }, jsdelivr: { usd: { egp: 48.5 } }, 'currency-api.pages.dev': { usd: { egp: 48.5 } } });
    const r = await fetchAllRates(TODAY);
    expect(r.every((x) => !x.ok && x.error === 'unknown_date')).toBe(true);
  });
});
