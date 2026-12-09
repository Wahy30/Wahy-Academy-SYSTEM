// 8 ديسمبر 2026 — 0093: لوحة قايمة الموبايل (بتغطي الشاشة) وفورم إضافة الحساب الإعلاني وصندوق معاينة الإرسال.
// نفس العقد: فتحة = مدخل هيستوري واحد بنفس الرابط، والرجوع بيقفل ويسيب الشاشة مكانها.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ShellBar } from '../shell/ShellBar';
import { AddManualAdAccount } from '../../modules/billing/ui/MetaSpend';
import { Broadcasts } from '../../modules/conversations/ui/Broadcasts';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { Me } from '../api';

const me: Me = { user: { id: 'fictional-owner', name: 'مالك تجريبي', username: 'fake', role: 'owner', totp_enabled: true, mfa_required: true }, permissions: Object.keys(ROLE_GRANTS.owner) };
const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
let host: HTMLDivElement, root: Root, small: boolean, media: EventTarget, pushes: string[], realPush: typeof window.history.pushState;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  small = false; media = new EventTarget();
  vi.stubGlobal('matchMedia', vi.fn(() => ({ get matches() { return small; }, addEventListener: media.addEventListener.bind(media), removeEventListener: media.removeEventListener.bind(media), addListener: () => {}, removeListener: () => {} })));
  vi.stubGlobal('fetch', vi.fn(async (url: string) => String(url).includes('/meta/spend') ? json({ configured: false, connection_status: 'none', pull_status: 'idle', days: [] }) : json({ items: [] })));
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  pushes = [];
  realPush = window.history.pushState.bind(window.history);
  window.history.pushState = ((s: unknown, t: string, u?: string | URL | null) => { pushes.push(String(u)); return realPush(s as never, t, u); }) as typeof window.history.pushState;
});
afterEach(async () => { window.history.pushState = realPush; await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const back = async () => { await act(async () => { window.dispatchEvent(new PopStateEvent('popstate', { state: null })); }); };
const click = async (el: Element) => { await act(async () => (el as HTMLElement).click()); };

it('لوحة قايمة الموبايل: الرجوع بيقفلها ويسيب الشاشة', async () => {
  small = true;
  await act(async () => root.render(<ShellBar me={me} page="families" args={{}} onNavigate={() => {}} onLogout={() => {}} assistant={null} />));
  const toggle = host.querySelector<HTMLButtonElement>('.shell-panel-toggle')!;
  const panel = () => host.querySelector<HTMLElement>('.shell-panel')!;
  expect(panel().hasAttribute('hidden')).toBe(true);
  await click(toggle);
  expect(panel().hasAttribute('hidden')).toBe(false);
  expect(pushes).toHaveLength(1);
  await back();
  expect(panel().hasAttribute('hidden')).toBe(true);
  expect(pushes).toHaveLength(1);
});

it('فورم إضافة حساب إعلاني: الرجوع بيقفله', async () => {
  await act(async () => root.render(<AddManualAdAccount onAdded={() => {}} reload={() => {}} />));
  const add = () => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent === 'إضافة حساب إعلاني')!;
  expect(add().getAttribute('aria-expanded')).toBe('false');
  await click(add());
  expect(add().getAttribute('aria-expanded')).toBe('true');
  expect(pushes).toHaveLength(1);
  await back();
  expect(add().getAttribute('aria-expanded')).toBe('false');
  expect(pushes).toHaveLength(1);
});

it('معاينة الإرسال: الرجوع بيقفل الصندوق', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const p = new URL(String(url), 'https://fictional.test').pathname;
    if (p.endsWith('/conversations/segments') && (init?.method ?? 'GET') === 'GET') return json({ filters: [{ key: 'stage', label: 'المرحلة', params: ['stage_key'] }], items: [{ id: 'S1', name: 'شريحة تجريبية', filter_key: 'stage', filter_label: 'المرحلة', params: {}, created_at: '2026-01-01T00:00:00.000Z' }] });
    if (p.endsWith('/preview')) return json({ total: 10, sendable: 8, skipped: {}, truncated: false, max: 1000 });
    return json({ items: [] });
  }));
  await act(async () => root.render(<Broadcasts me={me} />));
  await act(async () => {});
  // ٩ ديسمبر ٢٠٢٦: حقل الشريحة بقى بحث (`SearchSelect`) — الاختيار من القايمة زي الموظف.
  const select = host.querySelector<HTMLInputElement>('#broadcast-segment')!;
  await act(async () => { select.focus(); });
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.dataset.key === 'S1');
  expect(option, 'خيار الشريحة').toBeTruthy();
  await act(async () => { option!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
  const text = host.querySelector<HTMLTextAreaElement>('#broadcast-text')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(text, 'رسالة تجريبية'); text.dispatchEvent(new Event('input', { bubbles: true })); });
  const preview = () => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent === 'معاينة')!;
  await click(preview());
  await act(async () => {});
  expect(pushes).toHaveLength(1);
  await back();
  expect(pushes).toHaveLength(1);
});
