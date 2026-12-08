import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ROLE_GRANTS } from '../../contracts/permissions';
import { AssistantChat } from '../../modules/assistant/ui/AssistantChat';
import type { Me } from '../api';
import type { Page } from '../access';
import { ShellBar } from '../shell/ShellBar';

const name = 'اسم مستخدم تجريبي طويل للغاية English User Name';
const me: Me = { user: { id: 'fictional-owner', name, username: 'fake', role: 'owner', totp_enabled: true, mfa_required: true }, permissions: Object.keys(ROLE_GRANTS.owner) };
let host: HTMLDivElement, root: Root, small: boolean, media: EventTarget;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  small = false; media = new EventTarget();
  vi.stubGlobal('matchMedia', vi.fn(() => ({ get matches() { return small; }, addEventListener: media.addEventListener.bind(media), removeEventListener: media.removeEventListener.bind(media) })));
  vi.stubGlobal('fetch', vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ items: [] }), { headers: { 'content-type': 'application/json' } })));
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const render = async (page: Page) => { await act(async () => root.render(<ShellBar me={me} page={page} args={{}} onNavigate={() => {}} onLogout={() => {}} assistant={<AssistantChat page={page} />} />)); };
const button = () => host.querySelector<HTMLButtonElement>('.assistant-fab')!;
const panel = () => document.body.querySelector<HTMLElement>('.assistant-panel');
const click = async (el: HTMLElement) => { await act(async () => el.click()); };
const assistantCalls = () => vi.mocked(fetch).mock.calls.filter(([url]) => !String(url).startsWith('/api/system/notifications'));

it('uses one header and trailing action group in both variants without a second assistant mount', async () => {
  await render('launcher');
  const header = host.querySelector('.shell-bar')!, actions = host.querySelector('.shell-trailing')!, profile = host.querySelector('.shell-user-btn')!, assistant = button();
  expect(actions.contains(profile)).toBe(true); expect(actions.contains(assistant)).toBe(true);
  expect(host.querySelector('.shell-home')).toBeNull(); expect(host.querySelector('.shell-settings')).toBeNull();
  await render('billing');
  expect(host.querySelector('.shell-bar')).toBe(header); expect(host.querySelector('.shell-trailing')).toBe(actions);
  expect(host.querySelector('.shell-user-btn')).toBe(profile); expect(button()).toBe(assistant);
  expect(Array.from(actions.children).map(x => [...x.classList].filter(c => c !== 'wahy-action-legacy').join(' '))).toEqual(['shell-settings', 'shell-notif', 'shell-user', 'shell-assistant-slot']);
  // جرس الإشعارات (للمالك) بيقرا عداده بس؛ المساعد نفسه لسه ما بيطلبش حاجة قبل ما يتفتح.
  expect(host.querySelectorAll('.assistant-fab')).toHaveLength(1); expect(assistantCalls()).toHaveLength(0);
});
it('portals the dialog, preserves its DOM and unsent text through navigation and resizing, and sends the current page', async () => {
  await render('launcher'); const trigger = button(); await click(trigger);
  const dialog = panel()!; expect(dialog.parentElement).toBe(document.body); expect(host.contains(dialog)).toBe(false);
  expect(trigger.getAttribute('aria-controls')).toBe(dialog.id); expect(trigger.getAttribute('aria-expanded')).toBe('true');
  const input = dialog.querySelector('textarea')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, 'سؤال تجريبي'); input.dispatchEvent(new Event('input', { bubbles: true })); });
  await render('families');
  await act(async () => { small = true; media.dispatchEvent(new Event('change')); window.dispatchEvent(new Event('resize')); });
  expect(host.querySelector('.shell-panel-toggle')).not.toBeNull(); expect(host.querySelector('.shell-section-name')?.textContent).toBe('المبيعات والأسر');
  expect(button()).toBe(trigger); expect(panel()).toBe(dialog); expect(dialog.querySelector('textarea')).toBe(input); expect(input.value).toBe('سؤال تجريبي');
  expect(assistantCalls().filter(([, init]) => init?.method === 'GET')).toHaveLength(1);
  const send = dialog.querySelector<HTMLButtonElement>('.assistant-send')!; expect(send.disabled).toBe(false); await click(send);
  const post = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === 'POST');
  expect(post?.[0]).toBe('/api/assistant/chat'); expect(JSON.parse(String(post?.[1]?.body))).toEqual({ question: 'سؤال تجريبي', page: 'families' });
  await click(dialog.querySelector<HTMLButtonElement>('button[aria-label="قفل"]')!);
  expect(panel()).toBeNull(); expect(trigger.getAttribute('aria-expanded')).toBe('false'); expect(document.activeElement).toBe(trigger);
});
it('keeps the full user name available from the compact profile and cleans up its portal on unmount', async () => {
  small = true; await render('families');
  const profile = host.querySelector<HTMLButtonElement>('.shell-user-btn')!;
  expect(profile.getAttribute('aria-label')).toContain(name); await click(profile);
  expect(host.querySelector('.shell-user-menu-name')?.textContent).toBe(name);
  await click(button()); expect(profile.getAttribute('aria-expanded')).toBe('false'); expect(panel()).not.toBeNull();
  await act(async () => root.render(null)); expect(panel()).toBeNull();
});
it('isolates portal clicks from the navbar action capture without changing the outside-mousedown policy', async () => {
  small = true; await render('families');
  const toggle = host.querySelector<HTMLButtonElement>('.shell-panel-toggle')!;
  expect(toggle.getAttribute('aria-label')).toBe('القائمة');
  await click(button()); const dialog = panel()!;
  const profile = host.querySelector<HTMLButtonElement>('.shell-user-btn')!;
  await click(profile); expect(profile.getAttribute('aria-expanded')).toBe('true');
  const menu = host.querySelector<HTMLElement>('.shell-user-menu')!;
  expect(menu.getAttribute('aria-label')).toContain(name);
  expect(menu.querySelector('.shell-user-menu-name')?.getAttribute('aria-hidden')).toBe('true');
  await click(dialog.querySelector('textarea')!);
  expect(profile.getAttribute('aria-expanded')).toBe('true');
  await act(async () => dialog.querySelector('textarea')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
  expect(profile.getAttribute('aria-expanded')).toBe('false');
  await click(profile); await click(button()); expect(profile.getAttribute('aria-expanded')).toBe('false');
});
it('measures the mounted header on navigation and clears the root offset on teardown', async () => {
  await render('launcher'); const header = host.querySelector<HTMLElement>('.shell-bar')!;
  Object.defineProperty(header, 'offsetHeight', { configurable: true, get: () => header.classList.contains('launcher-bar') ? 34 : 46 });
  await act(async () => window.dispatchEvent(new Event('resize')));
  expect(document.documentElement.style.getPropertyValue('--shell-bar-h')).toBe('34px');
  await render('billing'); expect(document.documentElement.style.getPropertyValue('--shell-bar-h')).toBe('46px');
  await act(async () => root.render(null)); expect(document.documentElement.style.getPropertyValue('--shell-bar-h')).toBe('');
});
