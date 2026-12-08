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

  // قياس الستيدج (٧ ديسمبر): الرجوع رجّع 0 لأن الصفحة بترجع قصيرة وقت الاسترجاع، والمتصفح بيقصّ الإزاحة
  // على أقصى سكرول متاح ساعتها. لازم الإزاحة تتثبت تاني لما المحتوى يوصل.
  it('الرجوع بيثبت المكان حتى لو الصفحة رجعت قصيرة الأول والمحتوى وصل بعدين', async () => {
    await render();
    await openPage(host, 'سجل المراجعة', act);
    y = 85;
    await openPage(host, 'المصروفات', act);
    let maxScroll = 0; // الصفحة راجعة فاضية/قصيرة: أي إزاحة بتتقصّ لصفر
    const clamped = vi.fn((opts?: ScrollToOptions) => { y = Math.min(opts?.top ?? 0, maxScroll); });
    vi.stubGlobal('scrollTo', clamped);
    window.scrollTo = clamped as unknown as typeof window.scrollTo;
    await act(async () => {
      window.history.replaceState({ who: USER }, '', '#/ledgerAudit');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(y).toBe(0); // اتقصّت — دي حالة الستيدج بالظبط
    maxScroll = 500; // المحتوى وصل والصفحة بقت طويلة
    await act(async () => { await new Promise((r) => setTimeout(r, 140)); });
    expect(y).toBe(85);
  });

  // قياس الستيدج ٧ ديسمبر (٣ من ٥ فشلوا): المحتوى وصل بعد ما نافذة إعادة التثبيت (ثانية) خلصت،
  // فالإزاحة فضلت صفر. لازم التثبيت يفضل شغّال لحد ما يتحقق، مش لمدة ثابتة.
  it('الرجوع بيثبت المكان حتى لو المحتوى وصل بعد ثانيتين', async () => {
    await render();
    await openPage(host, 'سجل المراجعة', act);
    y = 85;
    await openPage(host, 'المصروفات', act);
    let maxScroll = 0;
    const clamped = vi.fn((opts?: ScrollToOptions) => { y = Math.min(opts?.top ?? 0, maxScroll); });
    vi.stubGlobal('scrollTo', clamped);
    window.scrollTo = clamped as unknown as typeof window.scrollTo;
    await act(async () => {
      window.history.replaceState({ who: USER }, '', '#/ledgerAudit');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(y).toBe(0); // الصفحة قصيرة: الإزاحة اتقصّت (نفس حالة الستيدج)
    await act(async () => { await new Promise((r) => setTimeout(r, 2200)); }); // النافذة القديمة كانت خلصت عند ثانية
    maxScroll = 500; // المحتوى وصل متأخر
    await act(async () => { await new Promise((r) => setTimeout(r, 600)); });
    expect(y).toBe(85);
  });

  // الرجوع بيولّد popstate وhashchange مع بعض: الحدث التاني مكانش لازم يكتب إزاحة الصفحة اللي رجعنا لها بصفر
  // ولا يعيد التنقّل. ده كان سبب إن الستيدج رجّع 0 والهارنس رجّع أرقام متضاربة.
  it('الحدث المكرر (hashchange بعد popstate) مبيضيّعش المكان المحفوظ', async () => {
    await render();
    await openPage(host, 'سجل المراجعة', act);
    y = 85;
    await openPage(host, 'المصروفات', act);
    scrollTo.mockClear();
    await act(async () => {
      window.history.replaceState({ who: USER }, '', '#/ledgerAudit');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(y).toBe(85);
    // نفس الهاش بيرن تاني (زي ما المتصفح بيعمل) — مكان سجل المراجعة لازم يفضل 85 مش صفر
    await act(async () => { window.dispatchEvent(new HashChangeEvent('hashchange')); });
    expect(y).toBe(85);
    await act(async () => {
      window.history.replaceState({ who: USER }, '', '#/expenses?tab=new');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    scrollTo.mockClear();
    await act(async () => {
      window.history.replaceState({ who: USER }, '', '#/ledgerAudit');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(lastTop()).toBe(85); // الرجوع التاني لسه بيرجّع 85 — الذاكرة مااتكتبتش بصفر
  });
});
