// جرس إشعارات السيستم: بيظهر للمالك والإدارة بس، العداد من /summary، والضغط بيعلّم مقروء ويفتح الصفحة.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { Me, Role } from '../api';
import { NotificationBell, relativeAr } from '../shell/NotificationBell';
import type { NotificationPage, NotificationSummary } from '../../shared/system-notifications';

const me = (role: Role): Me => ({ user: { id: 'fictional-' + role, name: 'اسم تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: false }, permissions: Object.keys(ROLE_GRANTS[role]) });
const now = new Date().toISOString();
const summary: NotificationSummary = { unread: 2, unread_critical: 1, live: [{ key: 'dead_events', title: '3 حدث فشل نهائيًا ومستني إعادة تشغيل', severity: 'critical', count: 3, link: 'systemHealth' }] };
const page: NotificationPage = { next_cursor: null, items: [
  { id: 'n1', title: 'Job فشل نهائي: demo', category: 'jobs', severity: 'critical', link: 'systemHealth', occurrences: 1, first_at: now, last_at: now, state: 'open', unread: true, task_id: 't1', document: null },
  { id: 'n2', title: 'سعر صرف الشهر ناقص', category: 'ledger', severity: 'warning', link: 'fxSettings', occurrences: 4, first_at: now, last_at: now, state: 'recurred', unread: true, task_id: 't2', document: null },
  // إشعار على مستند: الفاتورة نفسها، والدفعة على كشف حساب الأسرة (قرار 7 ديسمبر: الإشعار بيفتح مستنده).
  { id: 'n3', title: 'فاتورة اتلغت', category: 'business', severity: 'warning', link: 'billing', occurrences: 1, first_at: now, last_at: now, state: 'open', unread: true, task_id: null, document: { kind: 'invoice', id: 'inv-1', family_id: 'fam-1' } },
  { id: 'n4', title: 'دفعة اترجعت', category: 'business', severity: 'warning', link: 'billing', occurrences: 1, first_at: now, last_at: now, state: 'open', unread: false, task_id: null, document: { kind: 'payment', id: 'pay-1', family_id: 'fam-1' } },
] };
let host: HTMLDivElement, root: Root, calls: { url: string; method: string; body?: string }[];
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? 'GET', body: init?.body as string | undefined });
    const data = url.includes('/summary') ? summary : url.includes('/read') ? { ok: true } : page;
    return new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
  }));
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const flush = async () => { for (let i = 0; i < 4; i++) await act(async () => {}); };

// قرار 7 ديسمبر 2026: العدّاد = غير المقروء بس، والحالات الحية مؤشر تاني (نقطة + سطر في اللوحة)
// بدل ما كانت بتتجمع مع بعض فتطلع أكبر من عدد اللي في القايمة.
it('owner sees the bell with the unread count, a separate live indicator, critical styling, and the panel content', async () => {
  const nav = vi.fn();
  await act(async () => root.render(<NotificationBell me={me('owner')} onNavigate={nav} />)); await flush();
  const btn = host.querySelector<HTMLButtonElement>('.shell-notif-btn')!;
  expect(btn.getAttribute('aria-label')).toBe('الإشعارات · 2 جديد · 1 حالة دلوقتي');
  expect(host.querySelector('.shell-notif-badge')?.textContent).toBe('2');
  expect(host.querySelector('.shell-notif-live')).not.toBeNull();
  expect(btn.classList.contains('has-critical')).toBe(true);
  await act(async () => btn.click()); await flush();
  const text = host.querySelector('.shell-notif-panel')!.textContent!;
  expect(text).toContain('3 حدث فشل نهائيًا'); expect(text).toContain('اتكرر 4 مرة'); expect(text).toContain('رجع تاني بعد الإغلاق'); expect(text).toContain('النهارده');
  // القايمة بقت لينكات حقيقية (كانت أزرار من غير href): الضغط بيفتح المستند نفسه والتطبيق بيتبعه من الهاش.
  const links = [...host.querySelectorAll<HTMLAnchorElement>('.notif-list li > a')];
  const hrefOf = (needle: string) => links.find(a => a.textContent!.includes(needle))!.getAttribute('href');
  expect(hrefOf('فاتورة اتلغت')).toBe('#/billing/inv-1');
  expect(hrefOf('دفعة اترجعت')).toBe('#/billing/families/fam-1/statement');
  expect(hrefOf('سعر صرف')).toBe('#/fxSettings');
  expect(hrefOf('Job فشل نهائي')).toBe('#/systemHealth');
  const item = links.find(a => a.textContent!.includes('سعر صرف'))!;
  await act(async () => item.click()); await flush();
  expect(calls.some(c => c.url === '/api/system/notifications/read' && c.method === 'POST' && c.body === JSON.stringify({ ids: ['n2'] }))).toBe(true);
  expect(window.location.hash).toBe('#/fxSettings');
});

it('mark all read posts {all:true}; Escape closes the panel', async () => {
  await act(async () => root.render(<NotificationBell me={me('admin')} onNavigate={() => {}} />)); await flush();
  await act(async () => host.querySelector<HTMLButtonElement>('.shell-notif-btn')!.click()); await flush();
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent === 'علّم الكل مقروء')!.click()); await flush();
  expect(calls.some(c => c.url === '/api/system/notifications/read' && c.body === JSON.stringify({ all: true }))).toBe(true);
  await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  expect(host.querySelector('.shell-notif-panel')).toBeNull();
});

it('other roles get no bell and no request', async () => {
  for (const role of ['sales', 'marketing', 'coordinator', 'teacher', 'accountant'] as const) {
    await act(async () => root.render(<NotificationBell me={me(role)} onNavigate={() => {}} />)); await flush();
    expect(host.querySelector('.shell-notif-btn')).toBeNull();
  }
  expect(calls).toEqual([]);
});

it('relative time in Egyptian Arabic', () => {
  const t = Date.parse('2026-12-06T12:00:00Z');
  expect(relativeAr('2026-12-06T11:59:30Z', t)).toBe('دلوقتي');
  expect(relativeAr('2026-12-06T11:55:00Z', t)).toBe('من 5 دقيقة');
  expect(relativeAr('2026-12-06T10:00:00Z', t)).toBe('من 2 ساعة');
  expect(relativeAr('2026-12-05T12:00:00Z', t)).toBe('من يوم');
});
