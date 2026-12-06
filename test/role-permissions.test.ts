// شاشة صلاحيات الأدوار (أحمد 6 ديسمبر 2026): الافتراضي من المصفوفة، والتعديل بيتطبق على authorize() نفسها.
import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/contracts/api';
// الدمج (6 ديسمبر 2026): الحارسين الاتنين شغالين مع بعض — قفل المالك (ownerLockoutError) ومنع المفاتيح
// المقفولة بالسيرفر (assertNoLockedKeys). كل واحد بيحمي قاعدة مختلفة، فمفيش واحد بديل عن التاني.
import { PERMISSION_LOCKS, ROLE_GRANTS, type Permission, type Scope } from '../src/contracts/permissions';
import { assertNoLockedKeys, effectiveGrants, ownerLockoutError } from '../src/modules/core/role-permissions';
import { authorize } from '../src/worker/rbac';
import { effectiveScope } from '../src/contracts/effective-grants';
import { canSeePhones,phoneScopeWhere } from '../src/modules/families/queries';
import type { Authorization,Principal } from '../src/contracts/api';

const owner = { kind: 'user' as const, userId: 'u_owner', role: 'owner' as const };

describe('صلاحيات الأدوار — الافتراضي والاستثناءات', () => {
  it('من غير استثناءات: الدور بياخد المصفوفة الأصلية زي ما هي', () => {
    expect(effectiveGrants('accountant', {})).toEqual(ROLE_GRANTS.accountant);
  });

  it('المنع الصريح (null) بيشيل الصلاحية، والنطاق بيتغيّر لو المالك عدّله', () => {
    const g = effectiveGrants('accountant', { accountant: { 'billing.read': null, 'families.read': 'own' } });
    expect(g['billing.read']).toBeUndefined();
    expect(g['families.read']).toBe('own');
    expect(g['billing.recordPayment']).toBe('all'); // الباقي زي الافتراضي
  });

  it('الدور التاني مايتأثرش باستثناءات دور تاني', () => {
    const g = effectiveGrants('sales', { accountant: { 'billing.read': null } });
    expect(g).toEqual(ROLE_GRANTS.sales);
  });
});

describe('صلاحيات الأدوار — التطبيق على الـ RBAC', () => {
  it('الـ principal بالصلاحيات الفعلية: الممنوع بيرفض 403 والممنوح بيمشي بنطاقه', () => {
    const principal = { ...owner, grants: { ...ROLE_GRANTS.owner, 'billing.read': undefined, 'families.read': 'own' as const } };
    expect(() => authorize(principal as never, 'billing.read')).toThrow(ApiError);
    expect(authorize(principal as never, 'families.read')?.scope).toBe('own');
  });

  it('من غير grants (توكن خدمة أو مسار قديم) بيفضل على المصفوفة الثابتة', () => {
    expect(authorize(owner as never, 'users.manage')?.scope).toBe('all');
    expect(() => authorize({ kind: 'user', userId: 'u_acc', role: 'accountant' } as never, 'users.manage')).toThrow(ApiError);
  });
});

describe('حارس المالك — مايقفلش الشاشة على نفسه', () => {
  it('شيل users.manage من المالك مرفوض، وأي حاجة تانية مسموحة', () => {
    expect(ownerLockoutError('owner', { 'users.manage': null })).toBeInstanceOf(ApiError);
    expect(ownerLockoutError('owner', { 'users.manage': 'own' })).toBeInstanceOf(ApiError);
    expect(ownerLockoutError('owner', { 'users.manage': 'all' })).toBeNull();
    // أي صلاحية أساسية للمالك: منعها الصريح بيقفل الشاشة على المالك (حصلت على ستيدج 5 ديسمبر مع families.read)
    expect(ownerLockoutError('owner', { 'billing.read': null })).toBeInstanceOf(ApiError);
    expect(ownerLockoutError('owner', { 'families.read': null })).toBeInstanceOf(ApiError);
    expect(ownerLockoutError('owner', { 'families.read': 'all' })).toBeNull();
    expect(ownerLockoutError('admin', { 'families.read': null })).toBeNull();
    expect(ownerLockoutError('accountant', { 'users.manage': null })).toBeNull();
  });
});

describe('صلاحيات الأدوار — المفاتيح المقفولة بسياسة سيرفر ثابتة', () => {
  // قبل الإنفاذ كان أي PATCH بيعدي ويتحفظ من غير أثر؛ بعده كل مفتاح مقفول بيترفض برسالة واضحة وكود permission_locked.
  it('كل مفتاح في PERMISSION_LOCKS بيترفض — منح أو منع — حتى من المالك', () => {
    const keys = Object.keys(PERMISSION_LOCKS) as Permission[];
    expect(keys.sort()).toEqual(['billing.voidInvoice', 'export.full', 'imports.manage', 'imports.oldChats.manage', 'tasks.write']);
    for (const k of keys) {
      for (const value of ['all', null] as const) {
        let err: ApiError | null = null;
        try { assertNoLockedKeys({ [k]: value } as Record<string, Scope | null>); } catch (e) { err = e as ApiError; }
        expect(err, k).toBeInstanceOf(ApiError);
        expect(err!.reasonCode, k).toBe('permission_locked');
        expect(err!.message, k).toContain(k);
      }
    }
  });

  it('المفاتيح العادية بتعدي، والمختلط بيترفض على قد المقفول فيه', () => {
    expect(() => assertNoLockedKeys({ 'billing.read': 'own', 'families.read': null })).not.toThrow();
    expect(() => assertNoLockedKeys({ 'billing.read': 'own', 'export.full': 'all' })).toThrow(ApiError);
  });
});

it('keeps effective permission resolution identical to route authorization, including explicit empty maps',()=>{
  const p:Principal={kind:'user',userId:'fixture',role:'owner',grants:{'families.read':'all','families.phones.read':'own'}};
  expect(effectiveScope(p,'families.read')).toBe(authorize(p,'families.read')?.scope);expect(effectiveScope(p,'billing.read')).toBeNull();
  const a:Authorization={principal:p,permission:'families.read',scope:'all'};expect(canSeePhones(a,'fixture')).toBe(true);expect(canSeePhones(a,'other')).toBe(false);expect(phoneScopeWhere(a,'f.assignee_id')).toEqual({sql:'f.assignee_id = ?',params:['fixture']});
  expect(canSeePhones({...a,principal:{...p,grants:{}}})).toBe(false);expect(effectiveScope({kind:'service',tokenId:'fixture',scopes:['users.manage']},'users.manage')).toBeNull();
});
