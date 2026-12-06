import { describe, it, expect, beforeEach } from 'vitest';
import { canOpenPage } from '../access';
import { parseHash } from '../hash-route';
import { launcherSections } from '../shell/launcher-sections';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { Role } from '../../contracts/types';
import type { Me } from '../api';

// QA لوكال 6 ديسمبر: 10 كروت في صفحة الأقسام كانت بتفتح «الصفحة مش متاحة لحسابك»، لأن الـhref ثابت (#/settings، #/billing، #/families).
// الرابط نفسه لازم يودّي لصفحة الدور يقدر يفتحها — سواء ضغطة عادية أو تاب جديد.
const ROLES: Role[] = ['owner', 'admin', 'accountant', 'coordinator', 'marketing', 'sales', 'teacher'];
const me = (role: Role): Me => ({ user: { id: 'u-' + role, name: 'موظف', username: 'u', role, totp_enabled: true, mfa_required: false }, permissions: Object.keys(ROLE_GRANTS[role]) });

describe('launcher cards link to a page the role can open', () => {
  beforeEach(() => localStorage.clear());
  it.each(ROLES)('%s', role => {
    const m = me(role);
    const cards = launcherSections(m);
    expect(cards.length).toBeGreaterThan(0);
    for (const c of cards) {
      const r = parseHash(c.href);
      expect({ card: c.label, href: c.href, opens: !!r && canOpenPage(m, r.page) }).toEqual({ card: c.label, href: c.href, opens: true });
    }
  });
});
