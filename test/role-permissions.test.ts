// شاشة صلاحيات الأدوار (أحمد 6 ديسمبر 2026): الافتراضي من المصفوفة، والتعديل بيتطبق على authorize() نفسها.
import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/contracts/api';
import { ROLE_GRANTS } from '../src/contracts/permissions';
import { effectiveGrants, ownerLockoutError } from '../src/modules/core/role-permissions';
import { authorize } from '../src/worker/rbac';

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
