import { beforeEach, describe, expect, it } from 'vitest';
import type { ModuleImpl } from '../src/contracts/module';
import { PERMISSIONS, ROLE_GRANTS, scopeFor } from '../src/contracts/permissions';
import { ApiError } from '../src/contracts/api';
import { buildRuntime, RegistrationError } from '../src/worker/registry';
import { authorize } from '../src/worker/rbac';
import { MODULES } from '../src/worker/modules';
import { call, count, resetTables, testRuntime } from './support/harness';

const ok = async () => new Response('ok');
const mod = (over: Partial<ModuleImpl['def']>, api: ModuleImpl['api'] = { h: ok }): ModuleImpl => ({
  def: { name: 'x', routes: [], tables: [], emits: [], handles: {}, ...over },
  api,
});

describe('مهمة ١ — التسجيل: route من غير permission بيترفض', () => {
  it('route من غير permission ← RegistrationError وقت التسجيل', () => {
    const bad = mod({ routes: [{ method: 'GET', path: '/x', handler: 'h' } as never] });
    expect(() => buildRuntime([...MODULES, bad])).toThrow(RegistrationError);
    expect(() => buildRuntime([...MODULES, bad])).toThrow(/missing permission/);
  });

  it('permission فاضية أو مش معروفة ← مرفوضة', () => {
    expect(() => buildRuntime([mod({ routes: [{ method: 'GET', path: '/x', handler: 'h', permission: '' as never }] })])).toThrow(/missing permission/);
    expect(() => buildRuntime([mod({ routes: [{ method: 'GET', path: '/x', handler: 'h', permission: 'families.delete' as never }] })])).toThrow(/unknown permission/);
  });

  it('route عام (public) لازم يكون GET', () => {
    expect(() => buildRuntime([mod({ routes: [{ method: 'POST', path: '/x', handler: 'h', permission: 'public' }] })])).toThrow(/public routes must be GET/);
  });

  it('مخالفات تانية للعقد بتترفض', () => {
    expect(() => buildRuntime([mod({ routes: [{ method: 'GET', path: '/x', handler: 'missing', permission: 'families.read' }] })])).toThrow(/not found in api/);
    expect(() => buildRuntime([mod({ tables: ['audit_log'] })])).toThrow(/core infrastructure/);
    expect(() => buildRuntime([mod({ name: 'a', tables: ['t'] }), mod({ name: 'b', tables: ['t'] })])).toThrow(/already owned/);
    expect(() => buildRuntime([mod({ emits: ['family.exploded' as never] })])).toThrow(/unknown emitted event/);
    expect(() => buildRuntime([mod({ handles: { 'family.created': 'nope' } })])).toThrow(/not found/);
    expect(() => buildRuntime([...MODULES, ...MODULES])).toThrow(/duplicate module/);
  });

  it('السيستم الحقيقي بيتسجل من غير أخطاء وكل route عليه permission', () => {
    const rt = buildRuntime(MODULES);
    for (const { route } of rt.routes) expect(route.permission).toBeTruthy();
  });
});

describe('مهمة ١ — مصفوفة الأدوار (CLAUDE.md §١١)', () => {
  it('المالك كل حاجة · الإدارة كل حاجة ما عدا المستخدمين وتعديل الصرف', () => {
    for (const p of PERMISSIONS) expect(scopeFor('owner', p)).toBe('all');
    expect(scopeFor('admin', 'users.manage')).toBeNull();
    expect(scopeFor('admin', 'adSpend.manage')).toBeNull();
    expect(scopeFor('admin', 'adSpend.read')).toBe('all');
  });

  it('المدرس طلابه بس ومبيشوفش أرقام الأهالي ولا يبعت تقرير للأهل', () => {
    expect(scopeFor('teacher', 'subscriptions.read')).toBe('own');
    expect(scopeFor('teacher', 'families.read')).toBeNull();
    expect(scopeFor('teacher', 'families.phones.read')).toBeNull();
    expect(scopeFor('teacher', 'progressReports.review')).toBeNull();
  });

  it('التسويق مبيشوفش الإيراد التفصيلي ولا الأجور', () => {
    expect(scopeFor('marketing', 'billing.read')).toBeNull();
    expect(scopeFor('marketing', 'payroll.read')).toBeNull();
    expect(scopeFor('marketing', 'billing.revenueAggregate')).toBe('all');
    expect(scopeFor('marketing', 'adSpend.read')).toBe('all');
    expect(scopeFor('marketing', 'adSpend.manage')).toBeNull(); // قراءة بس (افتراضي تصميم قابل للعكس)
    expect(scopeFor('marketing', 'consents.read')).toBe('active_only');
  });

  // sales payment recording is own-scope (payment requests); trials.write stays 'all' by the recorded owner decision (before: recordPayment 'all')
  it('المبيعات عملاؤها بس، وتسجل دفعة وتقرا فواتير عملائها بس', () => {
    expect(scopeFor('sales', 'families.read')).toBe('own');
    expect(scopeFor('sales', 'billing.recordPayment')).toBe('own');
    expect(scopeFor('sales', 'trials.write')).toBe('all');
    // قرار ٧ ديسمبر ٢٠٢٦: اللي بيسجل الدفعة لازم يقرا الفاتورة اللي بيدفع عليها، فالمبيعات بقى عندها
    // 'billing.read' = 'own' (نفس القرار في src/contracts/permissions.ts). التست كان بيثبّت السلوك القديم (null).
    expect(scopeFor('sales', 'billing.read')).toBe('own');
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    expect(scopeFor('sales', 'billing.revenueAggregate')).toBeNull();
    expect(scopeFor('sales', 'settings.manage')).toBeNull();
  });

  it('كل الـ grants على permissions معروفة', () => {
    for (const grants of Object.values(ROLE_GRANTS)) for (const p of Object.keys(grants)) expect(PERMISSIONS).toContain(p);
  });

  it('authorize: من غير دخول 401، دور ممنوع 403، service token بالـ scopes', () => {
    const err = (f: () => unknown) => {
      try {
        f();
      } catch (e) {
        return (e as ApiError).code;
      }
      return 'ok';
    };
    expect(err(() => authorize(null, 'families.read'))).toBe('unauthorized');
    expect(err(() => authorize({ kind: 'user', userId: 'u', role: 'teacher' }, 'families.read'))).toBe('forbidden');
    expect(authorize({ kind: 'user', userId: 'u', role: 'sales' }, 'families.read')!.scope).toBe('own');
    expect(authorize({ kind: 'service', tokenId: 't', scopes: ['families.read'] }, 'families.read')!.scope).toBe('all');
    expect(err(() => authorize({ kind: 'service', tokenId: 't', scopes: ['families.read'] }, 'families.write'))).toBe('forbidden');
    expect(authorize(null, 'public')).toBeNull();
  });
});

describe('مهمة ١ — RBAC + CSRF على الطلبات', () => {
  const rt = testRuntime();
  beforeEach(resetTables);

  it('من غير دخول 401 · دور ممنوع 403 · الـ scope بيوصل للـ handler', async () => {
    expect((await call(rt, 'GET', '/api/demo/items')).status).toBe(401);
    const t = await call(rt, 'GET', '/api/demo/items', { role: 'teacher' });
    expect(t.status).toBe(403);
    expect(await t.json()).toMatchObject({ error: { code: 'forbidden' } });
    const s = await call(rt, 'GET', '/api/demo/items', { role: 'sales' });
    expect(await s.json()).toMatchObject({ scope: 'own' });
    const a = await call(rt, 'GET', '/api/demo/items', { role: 'admin' });
    expect(await a.json()).toMatchObject({ scope: 'all' });
  });

  it('طلب كتابة من أصل تاني أو من غير Origin بيترفض (same-origin بس)', async () => {
    const cross = await call(rt, 'POST', '/api/demo/items', { role: 'sales', body: { name: 'x' }, origin: 'https://evil.example' });
    expect(cross.status).toBe(403);
    expect(await cross.json()).toMatchObject({ error: { code: 'csrf' } });
    const none = await call(rt, 'POST', '/api/demo/items', { role: 'sales', body: { name: 'x' }, origin: null });
    expect(none.status).toBe(403);
    expect(await count('SELECT COUNT(*) AS n FROM demo_items')).toBe(0);
  });

  it('service token (Bearer) مش محتاج Origin', async () => {
    const r = await call(rt, 'POST', '/api/demo/items', { token: 'families.write', body: { name: 'x' }, origin: null });
    expect(r.status).toBe(201);
  });

  it('مفيش CORS: مفيش Access-Control-Allow-Origin في أي رد', async () => {
    const r = await call(rt, 'GET', '/api/health', { origin: 'https://evil.example' });
    expect(r.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('POST /api/system/health-check: المالك والإدارة بس', async () => {
    expect((await call(rt, 'POST', '/api/system/health-check')).status).toBe(401);
    expect((await call(rt, 'POST', '/api/system/health-check', { role: 'marketing' })).status).toBe(403);
    expect((await call(rt, 'POST', '/api/system/health-check', { role: 'admin' })).status).toBe(200);
  });
});
