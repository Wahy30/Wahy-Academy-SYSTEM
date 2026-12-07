// عيب تنقّل (قياس QA، ٧ ديسمبر): الصفحة الجديدة كانت بتاخد مكان سكرول اللي قبلها.
// القاعدة: كل تنقّل جديد يبدأ من فوق، والرجوع بالـback بيرجّع مكانه — والسلوك ده ملك المسار مش الشاشة.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { type Me } from '../api';
import { ROLE_GRANTS } from '../../contracts/permissions';
import { openPage } from './shell-nav';

const USER = 'fictional-user-a';
const me: Me = { user: { id: USER, name: 'موظف تجريبي', username: 'fictional', role: 'owner', totp_enabled: true, mfa_required: false }, permissions: Object.keys(ROLE_GRANTS.owner) };
const response = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

describe('مكان السكرول ملك المسار', () => {
  let host: HTMLDivElement, root: Root, scrollTo: ReturnType<typeof vi.fn>, y = 0;
  const lastTop = () => (scrollTo.mock.calls.at(-1)?.[0] as ScrollToOptions | undefined)?.top;
  const tops = () => scrollTo.mock.calls.map((c) => (c[0] as ScrollToOptions).top);
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    y = 0;
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y });
    scrollTo = vi.fn((opts?: ScrollToOptions) => { y = opts?.top ?? 0; });
    vi.stubGlobal('scrollTo', scrollTo);
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    // الشاشات بترندر بقوايم فاضية — التست عن مكان السكرول مش عن محتوى الصفحة.
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url === '/api/auth/me' ? response(me) : response({ rows: [], entries: [], events: [], labels: [], total: 0, next_cursor: null, users: [], teachers: [] })));
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });
  const render = async () => { await act(async () => { root.render(<App />); }); };

  it('تنقّل جديد بيفتح من فوق حتى لو الصفحة اللي قبلها معمول لها scroll', async () => {
    await render();
    await openPage(host, 'سجل المراجعة', act);
    expect(lastTop()).toBe(0);
    // المستخدم عمل scroll لتحت في سجل المراجعة (y=85 زي ما QA قاس)
    y = 85;
    scrollTo.mockClear();
    await openPage(host, 'المصروفات', act);
    expect(tops().every((t) => t === 0), 'كل تثبيت سكرول في التنقّل الجديد لازم يكون صفر: ' + JSON.stringify(tops())).toBe(true);
  });

  it('الرجوع بالـback بيرجّع مكان الصفحة اللي رجعنا لها', async () => {
    await render();
    await openPage(host, 'سجل المراجعة', act);
    y = 85; // المستخدم قرأ لتحت
    await openPage(host, 'المصروفات', act); // تنقّل جديد: بيبدأ من فوق
    expect(y).toBe(0);
    scrollTo.mockClear();
    // زرار رجوع المتصفح: الهاش بيرجع لسجل المراجعة وpopstate بيوصل للشل
    await act(async () => {
      window.history.replaceState({ who: USER }, '', '#/ledgerAudit');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(lastTop()).toBe(85);
  });
});
