// 8 ديسمبر 2026 — معيار المالك: اللي بيحل محل الشاشة أو بيغطيها (بانل/درج/خطوة/تأكيد) يدخل الهيستوري؛
// اللي بيوسّع صف أو بيفتح dropdown صغير مش تنقّل. كل حالة هنا بتقيس pushState والرجوع.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { AssistantChat } from '../../modules/assistant/ui/AssistantChat';
import { MetaConnection } from '../../modules/meta/ui/MetaConnection';
import { FamilyPhase2 } from '../../modules/families/ui/FamilyPhase2';
import { Conversations } from '../../modules/conversations/ui/Conversations';
import type { Me, Role } from '../../web/api';
import { ROLE_GRANTS } from '../../contracts/permissions';

const me = (role: Role): Me => ({ user: { id: 'fake-' + role, name: 'حساب تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: true }, permissions: Object.keys(ROLE_GRANTS[role]) });
const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });


// محادثة واحدة: نفس الشكل اللي ThreadView بيقراه.
const THREAD = { family: { id: 'F1', updated_at: '2026-01-01T00:00:00.000Z', parent_name: 'أسرة تجريبية', contact_opt_out: false, priority: null, priority_suggested: null, priority_suggested_reason: null }, messages: [], us_number: false, window_open: false, sending_enabled: true, text_block: null, window: null, sla_minutes: 60 };
const route = (input: RequestInfo | URL) => {
  const p = new URL(String(input), 'https://fictional.test').pathname;
  if (/\/conversations\/F1$/.test(p)) return json(THREAD);
  if (p.endsWith('/conversations')) return json({ items: [{ family_id: 'F1', parent_name: 'أسرة تجريبية', last_body: 'آخر رسالة', waiting_work_minutes: 5, window_24h_until: null, escalated_at: null }], sla_minutes: 60 });
  if (p.endsWith('/conversations/templates')) return json({ items: [] });
  if (p.endsWith('/drafts')) return json({ items: [] });
  if (p.endsWith('/assistant/status')) return json({ enabled: true });
  return json({ items: [], messages: [], drafts: [] });
};

let host: HTMLDivElement, root: Root, pushes: string[], realPush: typeof window.history.pushState;
function mount() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  pushes = [];
  realPush = window.history.pushState.bind(window.history);
  window.history.pushState = ((s: unknown, t: string, u?: string | URL | null) => { pushes.push(String(u)); return realPush(s as never, t, u); }) as typeof window.history.pushState;
}
const back = async () => { await act(async () => { window.dispatchEvent(new PopStateEvent('popstate', { state: null })); }); };
const btn = (text: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent === text || b.getAttribute('aria-label') === text);
const click = async (el: Element) => { await act(async () => (el as HTMLElement).click()); };
afterEach(async () => { window.history.pushState = realPush; await act(async () => root?.unmount()); host?.remove(); vi.unstubAllGlobals(); });

it('درج المساعد: الرجوع بيقفله', async () => {
  mount();
  vi.stubGlobal('fetch', vi.fn(async () => json({ items: [], messages: [] })));
  await act(async () => root.render(<AssistantChat page="home" />));
  await click(host.querySelector('.assistant-fab')!);
  expect(document.querySelector('.assistant-panel')).not.toBeNull();
  expect(pushes).toHaveLength(1);
  await back();
  expect(document.querySelector('.assistant-panel')).toBeNull();
  expect(pushes).toHaveLength(1);
});

it('تأكيد فصل ربط Meta: الرجوع بيلغيه', async () => {
  mount();
  vi.stubGlobal('fetch', vi.fn(async () => json({ configured: true, account_id: 'act_1', has_token: true, last_sync_at: null })));
  await act(async () => root.render(<MetaConnection />));
  await act(async () => {});
  await click(btn('فصل الربط')!);
  expect(host.querySelector('.meta-confirm')).not.toBeNull();
  expect(pushes).toHaveLength(1);
  await back();
  expect(host.querySelector('.meta-confirm')).toBeNull();
  expect(pushes).toHaveLength(1);
});

it('محادثة الأسرة (FamilyPhase2): الرجوع بيرجّع للكارت', async () => {
  mount();
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => route(input)));
  await act(async () => root.render(<FamilyPhase2 me={me('owner')} familyId="F1" closed={false} />));
  await click(btn('فتح المحادثة')!);
  expect(btn('فتح المحادثة')).toBeUndefined();
  expect(pushes).toHaveLength(1);
  await back();
  expect(btn('فتح المحادثة')).toBeTruthy();
  expect(pushes).toHaveLength(1);
});

it('قايمة المحادثات: الرجوع بيقفل المحادثة ويرجّع للقايمة', async () => {
  mount();
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => route(input)));
  await act(async () => root.render(<Conversations me={me('owner')} />));
  await act(async () => {});
  const threadOpen = () => host.textContent!.includes('قوالب بس');
  expect(threadOpen()).toBe(false);
  await click(btn('فتح')!);
  expect(threadOpen()).toBe(true);
  expect(pushes).toHaveLength(1);
  await back();
  expect(threadOpen()).toBe(false);
  expect(pushes).toHaveLength(1);
});
