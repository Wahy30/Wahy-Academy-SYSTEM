// أداء: GET /settings/labels?catalogs=a,b بيرجّع نفس نتيجة الطلبات المنفصلة في طلب واحد. بيانات وهمية.
import { beforeAll, describe, expect, it } from 'vitest';
import { frt, req, resetFamilies } from './support/families-harness';
import { call } from './support/harness';

beforeAll(resetFamilies);

describe('labels batch', () => {
  it('returns exactly what the single-catalog route returns, for each catalog', async () => {
    const names = ['stages', 'sources', 'lesson_statuses'];
    const batch = await req('GET', '/settings/labels?catalogs=' + names.join(','), 'sales');
    expect(batch.status).toBe(200);
    for (const n of names) {
      const single = await req('GET', '/settings/labels/' + n, 'sales');
      expect(batch.json.catalogs[n]).toEqual(single.json.labels);
    }
    expect(Object.keys(batch.json.catalogs).sort()).toEqual([...names].sort());
  });
  it('duplicates collapse; unknown catalog is not_found; empty or foreign params are rejected', async () => {
    const dup = await req('GET', '/settings/labels?catalogs=stages,stages', 'teacher');
    expect(dup.status).toBe(200);
    expect(Object.keys(dup.json.catalogs)).toEqual(['stages']);
    expect((await req('GET', '/settings/labels?catalogs=nope', 'sales')).status).toBe(404);
    expect((await req('GET', '/settings/labels', 'sales')).status).toBe(400);
    expect((await req('GET', '/settings/labels?catalogs=stages&x=1', 'sales')).status).toBe(400);
  });
  it('needs a signed-in user', async () => {
    const r = await call(frt, 'GET', '/api/settings/labels?catalogs=stages', {});
    expect(r.status).toBe(401);
  });
});
