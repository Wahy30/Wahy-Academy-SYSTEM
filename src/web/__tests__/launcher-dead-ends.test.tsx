// QA قبول 7 ديسمبر: 10 أقسام في الشاشة الرئيسية كانت بتفتح «مش متاحة لحسابك» — الضغطة كانت بتروح لآخر صفحة مسموحة
// وبعدين الرابط نفسه (href ثابت على صفحة القسم الافتراضية) بيغطي عليها. بيانات وهمية.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { ROLE_GRANTS } from '../../contracts/permissions';
import { ROLES, type Role } from '../../contracts/types';
import type { Me } from '../api';
import { canOpenPage } from '../access';
import { parseHash } from '../hash-route';
import { launcherSections } from '../App';
import AppLauncher from '../AppLauncher';

const me = (role: Role): Me => ({ user: { id: 'fictional-' + role, name: 'حساب تجريبي', username: 'fictional', role, totp_enabled: true, mfa_required: false }, permissions: Object.keys(ROLE_GRANTS[role]) } as Me);

it.each([...ROLES])('كل قسم ظاهر لـ%s رابطه بيفتح صفحة مسموحة للحساب', (role) => {
  const m = me(role);
  for (const s of launcherSections(m)) {
    const route = parseHash(s.href);
    expect(route, s.label).not.toBeNull();
    expect(canOpenPage(m, route!.page), `${role} · ${s.label} → ${s.href}`).toBe(true);
  }
});

it('الضغطة العادية بتمنع الرابط الافتراضي وبتسيب التنقل للشاشة، والضغط مع Ctrl بيسيب المتصفح يفتح الرابط', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
  const onNavigate = vi.fn();
  await act(async () => root.render(<AppLauncher sections={[{ id: 'settings', label: 'الإعدادات', iconSrc: '/x.svg', href: '#/account' }]} onNavigate={onNavigate} />));
  const link = host.querySelector<HTMLAnchorElement>('.launcher-link')!;
  const plain = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
  await act(async () => { link.dispatchEvent(plain); });
  expect(plain.defaultPrevented).toBe(true);
  expect(onNavigate).toHaveBeenCalledTimes(1);
  const ctrl = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ctrlKey: true });
  await act(async () => { link.dispatchEvent(ctrl); });
  expect(ctrl.defaultPrevented).toBe(false);
  expect(onNavigate).toHaveBeenCalledTimes(1);
  await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals();
});
