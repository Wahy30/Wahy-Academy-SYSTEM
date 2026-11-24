// مراجعة PR #2 نقاط ١ و٦: اختبارات بتثبت السلوك الحالي (من غير تغيير في الكود).
import { beforeEach, describe, expect, it } from 'vitest';
import { ApiError, type Principal } from '../src/contracts/api';
import { assertSameOrigin } from '../src/worker/csrf';
import { ulid } from '../src/shared/ulid';
import { call, count, resetTables, testRuntime } from './support/harness';

const rt = testRuntime();

describe('مراجعة ١ — الـ audit في نفس الـ batch مع الكتابة', () => {
  beforeEach(resetTables);

  it('commit وبعدين throw ← 500، بس الكتابة وسطر الـ audit بتاعها موجودين مع بعض', async () => {
    const id = ulid();
    const res = await call(rt, 'POST', '/api/demo/commit-then-throw', { role: 'sales', headers: { 'x-test-id': id } });
    expect(res.status).toBe(500);
    expect(await count('SELECT COUNT(*) AS n FROM demo_items WHERE id = ?1', id)).toBe(1);
    expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'demo_items' AND entity_id = ?1 AND actor = 'user:u_sales'", id)).toBe(1);
  });

  it('commit وبعدين رد 4xx ← الكتابة متسجلة في الـ audit برضه', async () => {
    const id = ulid();
    const res = await call(rt, 'POST', '/api/demo/commit-then-400', { role: 'sales', headers: { 'x-test-id': id } });
    expect(res.status).toBe(400);
    expect(await count('SELECT COUNT(*) AS n FROM demo_items WHERE id = ?1', id)).toBe(1);
    expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'demo_items' AND entity_id = ?1", id)).toBe(1);
  });
});

describe('مراجعة ٦ — CSRF (assertSameOrigin)', () => {
  const SELF_ORIGIN = 'https://wahy.test';
  const user: Principal = { kind: 'user', userId: 'u1', role: 'sales' };
  const service: Principal = { kind: 'service', tokenId: 't1', scopes: [] };
  const req = (method: string, headers: Record<string, string> = {}) => new Request(SELF_ORIGIN + '/api/x', { method, headers });
  const code = (f: () => void) => {
    try {
      f();
      return 'ok';
    } catch (e) {
      return (e as ApiError).code;
    }
  };

  it('Origin من نفس الأصل ← مقبول', () => {
    expect(code(() => assertSameOrigin(req('POST', { Origin: SELF_ORIGIN }), user))).toBe('ok');
  });

  it('Origin بقيمة "null" ← مرفوض', () => {
    expect(code(() => assertSameOrigin(req('POST', { Origin: 'null' }), user))).toBe('csrf');
  });

  it('أصل تاني، أو نفس الدومين ببورت أو scheme مختلف ← مرفوض', () => {
    expect(code(() => assertSameOrigin(req('POST', { Origin: 'https://evil.example' }), user))).toBe('csrf');
    expect(code(() => assertSameOrigin(req('POST', { Origin: 'http://wahy.test' }), user))).toBe('csrf');
    expect(code(() => assertSameOrigin(req('PATCH', { Origin: 'https://wahy.test:8443' }), user))).toBe('csrf');
    expect(code(() => assertSameOrigin(req('DELETE', { Origin: 'https://sub.wahy.test' }), user))).toBe('csrf');
  });

  it('من غير Origin: Sec-Fetch-Site=same-origin بس اللي بيعدي', () => {
    expect(code(() => assertSameOrigin(req('POST', { 'Sec-Fetch-Site': 'same-origin' }), user))).toBe('ok');
    expect(code(() => assertSameOrigin(req('POST', { 'Sec-Fetch-Site': 'same-site' }), user))).toBe('csrf');
    expect(code(() => assertSameOrigin(req('POST', { 'Sec-Fetch-Site': 'cross-site' }), user))).toBe('csrf');
    expect(code(() => assertSameOrigin(req('POST', { 'Sec-Fetch-Site': 'none' }), user))).toBe('csrf');
    expect(code(() => assertSameOrigin(req('POST'), user))).toBe('csrf');
    expect(code(() => assertSameOrigin(req('POST'), null))).toBe('csrf');
  });

  it('Origin غلط بيتغلب على Sec-Fetch-Site', () => {
    expect(code(() => assertSameOrigin(req('POST', { Origin: 'https://evil.example', 'Sec-Fetch-Site': 'same-origin' }), user))).toBe('csrf');
  });

  it('GET و HEAD و OPTIONS مستثناة', () => {
    for (const m of ['GET', 'HEAD', 'OPTIONS']) expect(code(() => assertSameOrigin(req(m, { Origin: 'https://evil.example' }), user))).toBe('ok');
  });

  it('الاستثناء للـ service principal بس — مش لمجرد وجود header Authorization', () => {
    expect(code(() => assertSameOrigin(req('POST', { Origin: 'https://evil.example' }), service))).toBe('ok');
    // كوكي + Bearer مع بعض بس الـ principal اتحل كمستخدم (جلسة) ← الـ CSRF شغال
    expect(code(() => assertSameOrigin(req('POST', { Origin: 'https://evil.example', Authorization: 'Bearer x', Cookie: '__Host-wahy_session=y' }), user))).toBe('csrf');
    expect(code(() => assertSameOrigin(req('POST', { Authorization: 'Bearer x' }), null))).toBe('csrf');
  });

  it('end-to-end: مفيش كتابة اتعملت لما الـ CSRF رفض', async () => {
    await resetTables();
    const r = await call(rt, 'POST', '/api/demo/items', { role: 'sales', body: { name: 'x' }, origin: 'null' });
    expect(r.status).toBe(403);
    expect(await count('SELECT COUNT(*) AS n FROM demo_items')).toBe(0);
  });
});
