// صلاحيات الساتر بعد توسيع الأنواع (٨ ديسمبر ٢٠٢٦): الافتراضي رفض، والملف الحساس مايتعرضش.
import { describe, expect, it } from 'vitest';
import { canPost, canRead } from '../src/modules/chatter/service';
import { CHATTER_DOMAIN, ENTITY_TYPES, isChatterEntity } from '../src/contracts/chatter-access';
import { PERMISSIONS } from '../src/contracts/permissions';
import type { Authorization } from '../src/contracts/api';
import { diffMeta } from '../src/shared/audit-diff';

const auth = (grants: Record<string, string>): Authorization => ({
  principal: { kind: 'user', userId: 'u1', role: 'owner', grants } as never,
  permission: 'chatter.read', scope: 'all',
});

describe('صلاحيات أنواع الساتر', () => {
  it('billing.read لوحده مايفتحش ساتر موظف', () => {
    const billing = auth({ 'chatter.read': 'all', 'chatter.post': 'all', 'billing.read': 'all', 'billing.notes': 'all' });
    expect(canRead(billing, 'staff_member')).toBe(false);
    expect(canRead(billing, 'payroll_payment')).toBe(false);
    // ونفس الصلاحية كفاية للفاتورة — الحجب على نوع الموظف مش على الشاتر نفسه
    expect(canRead(billing, 'invoice')).toBe(true);
  });

  it('payroll.read لوحده مايفتحش ساتر مستخدم', () => {
    const payroll = auth({ 'chatter.read': 'all', 'chatter.post': 'all', 'payroll.read': 'all', 'payroll.manage': 'all' });
    expect(canRead(payroll, 'user')).toBe(false);
    expect(canRead(payroll, 'settings')).toBe(false);
    expect(canRead(payroll, 'staff_member')).toBe(true);
  });

  it('users.manage وsettings.manage هما اللي بيفتحوا ساتر المستخدمين والإعدادات', () => {
    const admin = auth({ 'chatter.read': 'all', 'users.manage': 'all' });
    expect(canRead(admin, 'user')).toBe(true);
    expect(canRead(admin, 'settings')).toBe(false);
    const owner = auth({ 'chatter.read': 'all', 'settings.manage': 'all' });
    expect(canRead(owner, 'settings')).toBe(true);
  });

  it('أي نوع مش في الخريطة مرفوض من أول لحظة (default deny)', () => {
    const full = auth({ 'chatter.read': 'all', 'chatter.post': 'all', 'billing.read': 'all', 'billing.notes': 'all' });
    expect(isChatterEntity('bogus')).toBe(false);
    expect(canRead(full, 'bogus' as never)).toBe(false);
    expect(canPost(full, 'bogus' as never)).toBe(false);
  });

  it('كل نوع في القايمة ليه صلاحية قراءة وكتابة حقيقية — مفيش نوع بدون بوابة', () => {
    for (const type of ENTITY_TYPES) {
      const domain = CHATTER_DOMAIN[type];
      expect(domain, type).toBeDefined();
      expect(PERMISSIONS).toContain(domain.read);
      expect(PERMISSIONS).toContain(domain.post);
    }
  });
});

describe('حقول حساسة في الساتر', () => {
  it('سطر users مايعرضش إيميل ولا دور ولا هاش — حتى لصاحب users.manage', () => {
    const meta = diffMeta('users', { name: 'قديم', email: 'a@b.c', role: 'sales', role_key: 'sales', password_hash: 'x' },
      { name: 'جديد', email: 'd@e.f', role: 'owner', role_key: 'owner', password_hash: 'y' });
    expect(meta.map((m) => m.field)).toEqual(['name']);
    expect(JSON.stringify(meta)).not.toContain('@');
  });

  it('نفس الحقول في كيان تاني لسه بتتعرض — الحجب على users بس', () => {
    const meta = diffMeta('families', { email: 'a@b.c' }, { email: 'd@e.f' });
    expect(meta.map((m) => m.field)).toEqual(['email']);
  });
});
