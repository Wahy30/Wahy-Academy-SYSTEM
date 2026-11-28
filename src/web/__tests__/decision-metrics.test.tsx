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

it('loads the exact GET, then renders two independent currency sections and eight metrics each', async () => {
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
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// jsdom structure and native disclosure state only; not a screenshot or measurement of CSS layout.
it('groups display-available headlines before compact unavailable rows per currency at 390px', async () => {
  host.style.width = '390px'; vi.stubGlobal('innerWidth', 390); vi.stubGlobal('fetch', vi.fn(async () => response(decisionFixture))); await render();
  const usd = host.querySelector('[data-currency="USD"]')!, egp = host.querySelector('[data-currency="EGP"]')!;
  expect(usd.getAttribute('aria-label')).toBe('USD'); expect(egp.getAttribute('aria-label')).toBe('EGP');
  expect(usd.querySelectorAll('.decision-available .decision-grid .card[data-metric]')).toHaveLength(8); expect(usd.querySelector('details')).toBeNull();
  const available = egp.querySelector('.decision-available')!, details = egp.querySelector<HTMLDetailsElement>('details.decision-unavailable')!;
  expect(available.getAttribute('aria-label')).toBe('المؤشرات المتاحة'); expect(available.nextElementSibling).toBe(details);
  expect([...available.querySelectorAll('[data-metric]')].map(m => m.getAttribute('data-metric'))).toEqual(['cost_per_paid_conversion_ad_only', 'roi']);
  expect(details.querySelector('summary')?.textContent).toBe('غير متاحة الآن'); expect(details.open).toBe(false);
  expect([...details.querySelectorAll('.decision-metric--unavailable[data-metric]')].map(m => m.getAttribute('data-metric'))).toEqual(['cac_full', 'ltv_cash', 'ltv_revenue', 'roas', 'payback_months', 'ltv_to_cac']);
  expect(details.querySelector('.card[data-metric]')).toBeNull(); expect(details.querySelector('bdi')).toBeNull(); expect(value('EGP', 'roi')).toBe('0.00%');
  await act(async () => details.querySelector('summary')!.click()); expect(details.open).toBe(true);
  expect(card('EGP', 'cac_full').textContent).toContain('تكلفة المبيعات غير محددة'); expect(card('EGP', 'ltv_to_cac').textContent).not.toContain('2.30x');
  await act(async () => details.querySelector('summary')!.click()); expect(details.open).toBe(false);
});
it('groups missing, duplicate, invalid and all-unavailable metrics without inventing values', async () => {
  const [first, second, third, fourth] = decisionFixture.currencies[0]!.metrics;
  const metrics = [{ ...first!, value: null, availability: 'available' as const }, second!, second!, { ...third!, unit: 'bp' as const }, { ...fourth!, value: Number.MAX_SAFE_INTEGER + 1 }];
  vi.stubGlobal('fetch', vi.fn(async () => response({ ...decisionFixture, currencies: [{ currency: 'USD', metrics }] }))); await render();
  const usd = host.querySelector('[data-currency="USD"]')!, details = usd.querySelector<HTMLDetailsElement>('details')!;
  expect(usd.querySelector('.decision-available')?.textContent).toContain('لا توجد مؤشرات متاحة حاليًا.'); expect(usd.querySelector('.decision-grid')).toBeNull();
  expect(details.open).toBe(false); expect(details.querySelectorAll('.decision-metric--unavailable')).toHaveLength(8);
  expect([...details.querySelectorAll('.decision-value')].map(v => v.textContent)).toEqual(Array(8).fill('غير متاح'));
  expect(card('USD', 'cac_full').textContent).toContain('البيانات المطلوبة غير مكتملة'); expect(card('USD', 'roas').textContent).toContain('البيانات المطلوبة غير مكتملة');
  expect(host.querySelector('[data-currency="EGP"]')).toBeNull();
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

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('shows independent observed day coverage at 390px, and never invents missing coverage', async () => {
  host.style.width='390px';vi.stubGlobal('innerWidth',390);
  const full={observed_days:31,expected_days:31,day_coverage_complete:true,basis:'day_coverage_assumed_complete',reason_code:null};
  const partial={...full,observed_days:30,day_coverage_complete:false,reason_code:'incomplete_period'};
  let data:unknown={...decisionFixture,spend_coverage:{USD:full,EGP:partial}};
  vi.stubGlobal('fetch',vi.fn(async()=>response(data)));await render();
  const coverage=(currency:string)=>host.querySelector('[data-currency="'+currency+'"] [data-spend-coverage]')!;
  expect(coverage('USD').textContent).toContain('31/31');expect(coverage('USD').textContent).toContain('اكتمال مفترض');
  expect(coverage('EGP').textContent).toContain('30/31');expect(coverage('EGP').textContent).toContain('أيام ناقصة');
  expect(coverage('USD').querySelector('bdi')?.getAttribute('dir')).toBe('ltr');
  data={...decisionFixture,spend_coverage:{USD:{...full,observed_days:32},EGP:{...partial,observed_days:0,reason_code:'missing_source'}}};
  await click('تحديث المؤشرات');
  expect(coverage('USD').textContent).toContain('غير متاحة');
  expect(coverage('EGP').textContent).toContain('0/31');expect(coverage('EGP').textContent).toContain('لا توجد أيام مرصودة');
  data=decisionFixture;await click('تحديث المؤشرات');
  for(const currency of ['USD','EGP'])expect(coverage(currency).textContent).toContain('غير متاحة');
});
