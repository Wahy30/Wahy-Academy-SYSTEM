import { describe, it, expect } from 'vitest';
import { canOpenPage } from '../access';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { Role } from '../../contracts/types';
import type { Me } from '../api';

// QA 5 ديسمبر 2026، عيب ٤: المدرس كان بيفتح #/settings ويشوف «أسماء المراحل» جواها،
// وGET /api/settings/config بيرجّع له 403. القاعدة: الشاشة تتبع بوابة السيرفر مفتاح بمفتاح.
const me = (role: Role): Me => ({ user: { id: 'u1', name: 'x', role }, permissions: Object.keys(ROLE_GRANTS[role]) }) as unknown as Me;

describe('settings page follows the server gate', () => {
  it.each(['teacher', 'coordinator', 'sales', 'accountant', 'marketing'] as const)('%s cannot open settings (no settings.manage)', role => {
    expect(ROLE_GRANTS[role]).not.toHaveProperty('settings.manage');
    expect(canOpenPage(me(role), 'settings')).toBe(false);
  });
  it.each(['owner', 'admin'] as const)('%s can open settings', role => {
    expect(canOpenPage(me(role), 'settings')).toBe(true);
  });
  it.each(['teacher', 'coordinator', 'sales', 'accountant', 'owner', 'admin'] as const)('%s keeps the account page', role => {
    expect(canOpenPage(me(role), 'account')).toBe(true);
  });
});
