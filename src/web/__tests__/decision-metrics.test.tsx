// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// jsdom DOM/CSS assertions, not rendered screenshots or measured layout.
import { act } from 'react';
import { addDays,cairoToday } from '../../shared/time';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { App } from '../App';
import { DecisionMetrics } from '../../modules/reports/ui/DecisionMetrics';
import { formatMetric, reasonLabel } from '../../modules/reports/ui/decisionMetrics';
import { me, without, response, deferred } from '../../modules/subscriptions/ui/__tests__/fixtures';
import { decisionFixture } from './decision-metrics.fixture';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const render = async () => { await act(async () => root.render(<DecisionMetrics />)); };
const card = (currency: string, key: string) => host.querySelector('[data-currency="' + currency + '"] [data-metric="' + key + '"]')!;
const value = (currency: string, key: string) => card(currency, key).querySelector('.decision-value')?.textContent;
const click = async (label: string) => { const b = [...host.querySelectorAll('button')].find(x => x.textContent === label); expect(b).toBeDefined(); await act(async () => b!.click()); };

it('loads the exact GET, then renders two independent currency sections and eight cards each', async () => {
  const d = deferred<Response>(), fetcher = vi.fn(() => d.promise); vi.stubGlobal('fetch', fetcher);
  await render(); expect(host.querySelector('[role="status"]')?.textContent).toContain('جاري التحميل'); expect(host.querySelector('[data-metric]')).toBeNull();
  expect(fetcher).toHaveBeenCalledWith('/api/reports/decision-metrics?month='+addDays(cairoToday(new Date()).slice(0,7)+'-01',-1).slice(0,7), expect.objectContaining({ method: 'GET', cache: 'no-store' }));
  await act(async () => d.resolve(response(decisionFixture)));
  expect(host.querySelectorAll('[data-currency]')).toHaveLength(2);
  for (const c of ['USD', 'EGP']) expect(host.querySelectorAll('[data-currency="' + c + '"] [data-metric]')).toHaveLength(8);
  expect(value('USD', 'cost_per_paid_conversion_ad_only')).toBe('20.00 USD'); expect(value('EGP', 'cost_per_paid_conversion_ad_only')).toBe('90.00 EGP');
  expect(host.textContent).not.toContain('110.00'); expect(value('USD', 'ltv_cash')).toBe('45.00 USD');
  expect(value('USD', 'roas')).toBe('1.50x'); expect(value('USD', 'roi')).toBe('-12.50%'); expect(value('EGP', 'roi')).toBe('0.00%');
  expect(value('USD', 'payback_months')).toBe('3 شهر');
  const trials = host.querySelector('[aria-label="الترجمات"]')!; expect(trials.textContent).toContain('افتراض غير مؤكد: التجارب الحاضرة'); expect(trials.querySelector('.decision-value')?.textContent).toBe('24'); expect(trials.closest('[data-currency]')).toBeNull();
});
it('explains unavailable data, withholds small sensitive samples and never leaks exact n', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => response(decisionFixture))); await render();
  for (const [key, reason] of [['cac_full','تكلفة المبيعات غير محددة'], ['ltv_cash','الدفعة لم تكتمل فترة نضجها'], ['ltv_revenue','عينة صغيرة'], ['roas','نقص أو عدم اكتمال بيانات الإنفاق'], ['payback_months','لا يوجد مقام']] as const) {
    expect(value('EGP', key)).toBe('غير متاح'); expect(card('EGP', key).textContent).toContain(reason);
  }
  expect(card('EGP','ltv_to_cac').querySelector('.screen-badge')?.textContent).toBe('عينة صغيرة'); expect(value('EGP','ltv_to_cac')).toBe('غير متاح'); expect(card('EGP','ltv_to_cac').textContent).not.toContain('19');
  expect(reasonLabel('stale_spend')).toBe('نقص أو عدم اكتمال بيانات الإنفاق'); expect(reasonLabel('fictional-secret')).not.toContain('fictional-secret');
  expect(formatMetric(Number.MAX_SAFE_INTEGER, 'minor', 'USD')).toBe('90,071,992,547,409.91 USD');
});
it('renders empty and unavailable trials separately', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => response({ ...decisionFixture, currencies: [], attended_trials: { value: null, availability: 'unavailable', reason_code: 'zero_denominator' } })));
  await render(); expect(host.querySelector('[role="status"]')?.textContent).toContain('لا توجد مؤشرات'); expect(host.querySelector('[data-metric]')).toBeNull();
  expect(host.querySelector('.decision-trials .decision-value')?.textContent).toBe('غير متاح');
});
it('renders safe error and retries without stale metrics', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(response({ error: { code: 'internal', message: 'fictional-secret' } }, 500)).mockResolvedValueOnce(response(decisionFixture));
  vi.stubGlobal('fetch', fetcher); await render(); expect(host.querySelector('[role="alert"]')).not.toBeNull(); expect(host.textContent).not.toContain('fictional-secret'); expect(host.querySelector('[data-metric]')).toBeNull();
  await click('تحديث البيانات'); expect(host.querySelector('[role="alert"]')).toBeNull(); expect(host.querySelectorAll('[data-metric]')).toHaveLength(16);
});
it('390px: explicit RTL, isolated Latin money, mobile-first CSS without fixed minimums', async () => {
  host.style.width = '390px'; vi.stubGlobal('innerWidth', 390); vi.stubGlobal('fetch', vi.fn(async () => response(decisionFixture))); await render();
  expect(host.querySelector('.decision-screen')?.getAttribute('dir')).toBe('rtl'); expect(host.querySelector('[data-metric] bdi')?.getAttribute('dir')).toBe('ltr'); expect(host.querySelector('table')).toBeNull();
  const style = document.createElement('style'); style.textContent = readFileSync(new NodeURL('../../modules/reports/ui/decisionMetrics.css', import.meta.url), 'utf8'); document.head.append(style);
  try {
    const rules = Array.from(style.sheet!.cssRules).filter(r => r.type === 1) as CSSStyleRule[];
    const declaration = (selector: string, property: string) => rules.find(r => r.selectorText.split(',').map(s => s.trim()).includes(selector))?.style.getPropertyValue(property).trim();
    expect(declaration('.decision-grid', 'grid-template-columns')).toBe('minmax(0, 1fr)'); expect(declaration('.decision-metric', 'min-width')).toBe('0'); expect(declaration('.decision-screen','overflow-wrap')).toBe('anywhere'); expect(declaration('.decision-value','overflow-wrap')).toBe('anywhere');
  } finally { style.remove(); }
});
it('routes owner/admin only with all financial scopes and stops showing data after revocation', async () => {
  let actor = me('owner');
  const fetcher = vi.fn(async (url: string) => url === '/api/auth/me' ? response(actor) : response(decisionFixture)); vi.stubGlobal('fetch', fetcher);
  await act(async () => root.render(<App />)); await click('لوحة القرارات'); expect(host.querySelectorAll('[data-metric]')).toHaveLength(16);
  for (const next of [without(me('owner'), 'billing.read'), without(me('owner'), 'adSpend.read'), without(me('owner'), 'reports.read'), me('marketing'), me('sales'), me('teacher'), me('coordinator')]) {
    actor = next; fetcher.mockClear(); await act(async () => window.dispatchEvent(new Event('focus')));
    expect([...host.querySelectorAll('nav button')].some(b => b.textContent === 'لوحة القرارات')).toBe(false); expect(host.querySelector('[data-metric]')).toBeNull();
    expect(fetcher.mock.calls.some(c => c[0].startsWith('/api/reports/decision-metrics?month='))).toBe(false);
  }
  actor = me('admin'); await act(async () => window.dispatchEvent(new Event('focus'))); expect(host.querySelectorAll('[data-metric]')).toHaveLength(16);
});
