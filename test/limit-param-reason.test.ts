// قرار المالك ٨ ديسمبر ٢٠٢٦: رفض الحد الغلط بيسمّي الحقل والسبب، مش رسالة عامة.
import { beforeEach, expect, it } from 'vitest';
import { req, resetFamilies } from './support/families-harness';

beforeEach(resetFamilies);

for (const path of ['/families', '/subscriptions']) {
  it(path + ' — حد غلط ← ٤٠٠ وفيه field وreason', async () => {
    const r = await req('GET', path + '?limit=abc', 'admin');
    expect(r.status).toBe(400);
    expect(r.json).toMatchObject({ error: { code: 'validation', reason: 'invalid_limit', field: 'limit' } });
    expect(String(r.json.error.message)).toContain('الحد لازم يكون عدد صحيح من 1 لـ');
  });

  it(path + ' — حد صالح ← ٢٠٠ زي ما هو', async () => {
    expect((await req('GET', path + '?limit=5', 'admin')).status).toBe(200);
  });
}
