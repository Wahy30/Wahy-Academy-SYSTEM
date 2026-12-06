// اختبار المسار (قرار 06/12/2026): كومبوننت واحد لكل الصفحات، بيتبني من الرابط فيرجّع بعد الريفرش،
// والرجوع لقايمة بيحمل الفلاتر. + الشل بيركّبه لكل صفحة مسجّلة (اختبار مصدر التركيب + اختبار صفحات حقيقية).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { PAGES, type Page } from '../access';
import { type Me } from '../api';
import { ROLE_GRANTS } from '../../contracts/permissions';
import { Breadcrumb } from '../shell/Breadcrumb';
import { crumbTrail, filtersFrom, mergeArgs, pageLabelOf } from '../shell/breadcrumb';

const fakeMe = (): Me => ({ user: { id: 'fictional-user-a', name: 'مالك تجريبي', username: 'fictional', role: 'owner', totp_enabled: true, mfa_required: false }, permissions: Object.keys(ROLE_GRANTS.owner) });
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('breadcrumb: shared page trail', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

  it('renders a trail for every registered page', async () => {
    const me = fakeMe();
    for (const { key, label } of PAGES) {
      await act(async () => { root.render(<Breadcrumb me={me} route={{ page: key as Page, args: {} }} onNavigate={() => {}} />); });
      const nav = host.querySelector('nav[aria-label="مسار الصفحة"]');
      expect(nav, `مسار ناقص للصفحة ${key}`).not.toBeNull();
      expect(nav!.querySelector('[aria-current="page"]')?.textContent).toBe(label);
      expect(crumbTrail({ page: key as Page, args: {} }).length).toBeGreaterThan(0);
    }
  });

  it('trail follows the section tree and keeps the current page last', () => {
    expect(crumbTrail({ page: 'progressReports', args: {} }).map((c) => c.label)).toEqual(['التعليم', 'تقارير التقدم']);
    expect(crumbTrail({ page: 'families', args: {} }).map((c) => c.label)).toEqual(['المبيعات والعملاء', 'الأسر']);
    expect(pageLabelOf('progressReports')).toBe('تقارير التقدم');
  });

  it('carries the current filters on the back link', () => {
    expect(filtersFrom({ tab: 'payments', status: undefined })).toEqual({ tab: 'payments' });
    expect(mergeArgs({ tab: 'payments', status: 'open' }, { status: '' })).toEqual({ tab: 'payments' });
  });
});

describe('breadcrumb: mounted once in the shell for every page', () => {
  let host: HTMLDivElement, root: Root;
  let fetchMock: ReturnType<typeof vi.fn>;
  const me = fakeMe();
  const render = async () => { await act(async () => { root.render(<App />); }); };
  // «ريفرش» حقيقي: جذر جديد من أول وجديد على نفس الرابط — الشل بيقرا الهاش من الصفر
  const reload = async () => { await act(async () => { root.unmount(); }); root = createRoot(host); await render(); };
  const crumbs = () => host.querySelector('nav[aria-label="مسار الصفحة"]');
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    fetchMock = vi.fn(async (url: string) => {
      if (url === '/api/auth/me') return response(me);
      if (url === '/api/settings/labels/stages') return response({ labels: [] });
      if (url === '/api/meta/connection') return response({ configured: false, connection_status: 'not_configured', pull_status: 'not configured' });
      return response({ error: { code: 'not_found' } }, 404);
    });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

  it('shows the trail on the launcher and on a direct page URL', async () => {
    await render();
    expect(crumbs()?.textContent).toContain('الأقسام');
    window.history.replaceState(null, '', '/#/progressReports');
    await reload();
    expect(crumbs()?.textContent).toContain('التعليم');
    expect(crumbs()?.querySelector('[aria-current="page"]')?.textContent).toBe('تقارير التقدم');
  });

  it('a direct URL with query parameters survives a reload', async () => {
    window.history.replaceState(null, '', '/#/billing?tab=payments');
    await render();
    expect(window.location.hash).toBe('#/billing?tab=payments'); // الرابط مااتغيرش
    expect(crumbs()?.querySelector('[aria-current="page"]')?.textContent).toBe('فواتير الأسر');
    expect(crumbs()?.textContent).toContain('الحسابات');
    await reload();
    expect(window.location.hash).toBe('#/billing?tab=payments');
    expect(crumbs()?.querySelector('[aria-current="page"]')?.textContent).toBe('فواتير الأسر');
  });

  it('going back to a list keeps the filters', async () => {
    window.history.replaceState(null, '', '/#/billing?tab=payments');
    await render();
    const back = [...host.querySelectorAll<HTMLAnchorElement>('nav[aria-label="مسار الصفحة"] a')].find((a) => a.textContent === 'الحسابات');
    expect(back).toBeDefined();
    expect(back!.getAttribute('href')).toBe('#/billing?tab=payments'); // الفلتر راكب على رابط الرجوع
    await act(async () => { back!.click(); });
    expect(window.location.hash).toBe('#/billing?tab=payments');
  });
});
