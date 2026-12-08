// Chart parts: numbers are fictional. Toggle shows the table from the same data; missing is «غير متاح», never zero.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChartFrame, LineChart, ProgressBar } from '../../modules/reports/ui/Charts';
import { ChartFrame as SharedChartFrame, LineChart as SharedLineChart, ProgressBar as SharedProgressBar } from '../charts/Charts';
import { RevenueSeriesChart, FunnelChart } from '../../modules/reports/ui/OwnerCharts';
import { DecisionMetrics } from '../../modules/reports/ui/DecisionMetrics';
import { NumberValue, percentText } from '../../modules/reports/ui/ReportComponents';
import { paidOverNew, type RevenueSeries } from '../../modules/reports/ui/client';
import { response } from '../../modules/subscriptions/ui/__tests__/fixtures';
import { decisionFixture } from './decision-metrics.fixture';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const render = async (n: React.ReactNode) => { await act(async () => root.render(n)); await act(async () => {}); };
const toggle = async () => { await act(async () => (host.querySelector('[data-chart-toggle]') as HTMLButtonElement).click()); };

const months = Array.from({ length: 12 }, (_, i) => '2026-' + String(i + 1).padStart(2, '0'));
const series: RevenueSeries = { to_month: '2026-12', current_month_partial: true, months: months.map((month, i) => i < 4 ? { month, recorded: false, currencies: null } : { month, recorded: true, currencies: [{ currency: 'USD' as const, gross_received: 1000 * i, refunded: 0, refunded_from_credit: 0, reversed_cash: 0, reversed_to_credit: 0, net: 1000 * i }, { currency: 'EGP' as const, gross_received: 50000 * i, refunded: 100, refunded_from_credit: 0, reversed_cash: 0, reversed_to_credit: 0, net: 50000 * i - 100 }] }) };

describe('ChartFrame / LineChart / ProgressBar', () => {
  it('toggles between chart and table', async () => {
    await render(<ChartFrame id="t" table={<table id="tb" />}><p id="ch" /></ChartFrame>);
    expect(host.querySelector('#ch')).not.toBeNull(); expect(host.querySelector('#tb')).toBeNull();
    await toggle(); expect(host.querySelector('#tb')).not.toBeNull(); expect(host.querySelector('#ch')).toBeNull();
    expect(host.querySelector('[data-chart-frame]')!.getAttribute('data-chart-view')).toBe('table');
    await toggle(); expect(host.querySelector('#ch')).not.toBeNull();
  });
  it('null points break the line and are never drawn as zero', async () => {
    await render(<LineChart ariaLabel="x" format={v => String(v)} points={[{ label: 'a', value: 5 }, { label: 'b', value: null }, { label: 'c', value: 7 }, { label: 'd', value: 9 }]} />);
    expect(host.querySelectorAll('polyline')).toHaveLength(2); expect(host.querySelectorAll('circle')).toHaveLength(3);
    expect(host.querySelector('.chart-line')!.getAttribute('dir')).toBe('ltr');
  });
  it('all-null series says غير متاح', async () => {
    await render(<LineChart ariaLabel="x" format={String} points={[{ label: 'a', value: null }]} />);
    expect(host.textContent).toContain('مش متاح'); expect(host.querySelector('svg')).toBeNull();
  });
  it('progress bar exposes the numbers', async () => {
    await render(<ProgressBar label="أيام مسجلة" value={20} max={30} text="20/30" />);
    const p = host.querySelector('[role=progressbar]')!;
    expect([p.getAttribute('aria-valuenow'), p.getAttribute('aria-valuemax')]).toEqual(['20', '30']); expect(host.textContent).toContain('20/30');
  });
});

// قرار أحمد (رِلي المنسق 5:06 ص): رقم الكارت = مجموع آخر 12 شهر = مجموع صفوف جدول «عرض البيانات»، مش آخر شهر.
const twoMonths: RevenueSeries = { to_month: '2026-12', current_month_partial: false, months: ['2026-11', '2026-12'].map((month, i) => ({ month, recorded: true, currencies: [{ currency: 'USD' as const, gross_received: i === 0 ? 200 : 486278, refunded: 0, refunded_from_credit: 0, reversed_cash: 0, reversed_to_credit: 0, net: i === 0 ? 200 : 486278 }, { currency: 'EGP' as const, gross_received: 0, refunded: 0, refunded_from_credit: 0, reversed_cash: 0, reversed_to_credit: 0, net: 0 }] })) };
const tableSum = (c: 'USD' | 'EGP') => [...host.querySelectorAll('tbody tr')].reduce((sum, row) => {
  const cells = [...row.querySelectorAll('td')];
  const usd = cells[1]!.textContent ?? '', egp = cells[2]!.textContent ?? '', raw = c === 'USD' ? usd : egp;
  if (raw.includes('مش متاح')) return NaN;
  return sum + Math.round(Number(raw.replace(/[^0-9.-]/g, '')) * 100);
}, 0);

describe('revenue series chart', () => {
  it('الكارت بيجمع آخر 12 شهر: رقمه = مجموع صفوف الجدول لما يبقى فيه إيراد في شهرين', async () => {
    await render(<RevenueSeriesChart series={twoMonths} />);
    const card = Number(host.querySelector('[data-total=USD]')!.getAttribute('data-value'));
    expect(card).toBe(200 + 486278);
    await toggle();
    expect(tableSum('USD')).toBe(200 + 486278);
    expect(card).toBe(tableSum('USD'));
  });
  it('شهر غير متاح بيخلي المجموع غير متاح بدل رقم ناقص', async () => {
    const missing = { ...twoMonths, months: [{ month: '2026-11', recorded: false, currencies: null }, ...twoMonths.months.slice(1)] } as RevenueSeries;
    await render(<RevenueSeriesChart series={missing} />);
    // ٧٤ (قرار أحمد 8 ديسمبر): لما مفيش رقم لأي عملة، السطر المشترك بيظهر مرة واحدة بدل سطر لكل عملة.
    const totals = host.querySelectorAll('.chart-total');
    expect(totals).toHaveLength(1);
    expect(totals[0]!.textContent).toContain('إجمالي آخر 12 شهر: مش متاح');
    expect(host.querySelectorAll('[data-total]')).toHaveLength(0);
    expect(host.querySelectorAll('.chart-currency')).toHaveLength(2);
  });
  it('عملة ناقصة شهر واحد ما بتعرضش مجموع كامل: «مش متاح» مش رقم جزئي', async () => {
    // الشهر الأول فيه EGP بس (USD مش موجود) → مجموع USD لازم يبقى «مش متاح»، ومجموع EGP يفضل رقم.
    const partial = { ...twoMonths, months: [{ month: '2026-11', recorded: true, currencies: [{ currency: 'EGP' as const, gross_received: 0, refunded: 0, refunded_from_credit: 0, reversed_cash: 0, reversed_to_credit: 0, net: 0 }] }, ...twoMonths.months.slice(1)] } as RevenueSeries;
    await render(<RevenueSeriesChart series={partial} />);
    const usd = host.querySelector('[data-total=USD]')!;
    expect(usd.getAttribute('data-value')).toBe('');
    expect(usd.textContent).toContain('مش متاح');
    const egp = host.querySelector('[data-total=EGP]')!;
    expect(egp.getAttribute('data-value')).toBe('0');
  });
  it('one line chart per currency, table matches, unrecorded months غير متاح', async () => {
    await render(<RevenueSeriesChart series={series} />);
    expect(host.querySelectorAll('[data-currency]')).toHaveLength(2); expect(host.querySelectorAll('svg')).toHaveLength(2);
    expect(host.querySelectorAll('polyline')).toHaveLength(2);
    expect(host.textContent).toContain('لسه مش كامل');
    await toggle();
    const rows = [...host.querySelectorAll('tbody tr')]; expect(rows).toHaveLength(12);
    expect(rows[0]!.textContent).toContain('مش متاح'); expect(rows[0]!.textContent).not.toMatch(/0\.00/);
    expect(rows[5]!.textContent).toContain('50.00'); // USD net 5000 minor
  });
});

const stages = { new_conversation: 20, qualified: 10, trial_booked: 8, trial_attended: 6, offer_sent: 5, subscribed_unpaid: 3, paid: 4, active: null, lost: null, disqualified: null } as never;
const funnel = (basis: string, over: object = {}) => ({ from: '2026-11-01', to: '2026-12-01', basis, available: true, entered: stages, converted: 4, stageSamples: {}, convertedSample: null, cohortSize: 20, conversionPercent: 20, cohortSample: null, ...over }) as never;
describe('funnel conversion', () => {
  it('paid ÷ new only on the cohort basis', () => {
    expect(paidOverNew(funnel('first_conversation')).percent).toBe(20);
    expect(paidOverNew(funnel('event_date')).percent).toBeNull();
    expect(paidOverNew(funnel('first_conversation', { entered: { ...(stages as object), new_conversation: 0 } })).percent).toBeNull();
    expect(paidOverNew(funnel('first_conversation', { available: false })).percent).toBeNull();
  });
  it('renders 7 stages, labeled definition and the same percent', async () => {
    await render(<FunnelChart funnel={funnel('first_conversation')} stageName={k => k} />);
    const c = host.querySelector('[data-conversion]')!; expect(c.textContent).toContain('التحويل = وصل مدفوع ÷ أسر الكوهورت'); expect(c.querySelector('[data-value]')!.getAttribute('data-value')).toBe('20');
    await toggle(); expect(host.querySelectorAll('tbody tr')).toHaveLength(7);
  });
  it('unavailable conversion shows غير متاح', async () => {
    await render(<FunnelChart funnel={funnel('first_conversion' as never, { available: false })} stageName={k => k} />);
    expect(host.querySelector('[data-conversion]')!.textContent).toContain('مش متاح');
  });
});

describe('decision board charts', () => {
  const withCov = { ...decisionFixture, spend_coverage: { USD: { day_coverage_complete: false, observed_days: 20, expected_days: 30, basis: 'day_coverage_assumed_complete', reason_code: 'incomplete_period' }, EGP: null } };
  it('CAC vs LTV bars only when both exist; otherwise غير متاح with the reason; coverage bar', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response(withCov))); await render(<DecisionMetrics />);
    const usd = host.querySelector('[data-currency="USD"] [data-chart="cac-ltv"]')!, egp = host.querySelector('[data-currency="EGP"] [data-chart="cac-ltv"]')!;
    expect(usd.querySelector('.chart-compare')).not.toBeNull(); expect(usd.textContent).toContain('30.00');
    expect(egp.querySelector('.chart-compare')).toBeNull(); expect(egp.textContent).toContain('مش متاح');
    const bar = host.querySelector('[data-currency="USD"] [role=progressbar]')!; expect(bar.getAttribute('aria-valuetext')).toBe('20/30');
    expect(host.querySelector('[data-currency="USD"]')!.textContent).toContain('أيام مسجلة');
    expect(host.querySelector('[data-currency="EGP"] [role=progressbar]')).toBeNull();
  });
});

describe('percent sign only with a value (QA)', () => {
  it('percentText', () => { expect(percentText(null)).toBe('مش متاح'); expect(percentText(undefined)).toBe('مش متاح'); expect(percentText(12.5)).toContain('%'); expect(percentText(0)).toContain('%'); });
  it('NumberValue keeps the sign on the same line as the number and never shows it with غير متاح', async () => {
    await render(<><NumberValue value={44.44} unit="%" /><NumberValue value={null} unit="%" /></>);
    const [a, b] = [...host.children];
    expect(a!.querySelector('small')).toBeNull(); expect(a!.textContent).toContain('44.44%'); expect(b!.textContent).toBe('مش متاح');
  });
});

describe('revenue series 409 reason', () => {
  it('unsupported legacy refunds give a clear reason, not a generic refresh message', async () => {
    const { loadRevenueSeries } = await import('../../modules/reports/ui/client');
    const { errorText } = await import('../api');
    const { me } = await import('../../modules/subscriptions/ui/__tests__/fixtures');
    vi.stubGlobal('fetch', vi.fn(async () => response({ error: { code: 'conflict', message: 'monthly revenue contains unsupported financial facts' } }, 409)));
    const err = await loadRevenueSeries(me('owner'), new AbortController().signal).then(() => null, e => e);
    expect(err).not.toBeNull();
    expect(errorText(err)).toContain('مردودات قديمة');
    expect(errorText(err)).not.toContain('حدّث البيانات');
  });
});

describe('NumberValue non-finite', () => {
  it('NaN and Infinity show غير متاح with no percent sign', async () => {
    await render(<><NumberValue value={Number.NaN} unit="%" /><NumberValue value={Infinity} unit="%" /></>);
    expect(host.textContent).not.toContain('%'); expect(host.textContent).toContain('مش متاح');
  });
});

describe('LineChart negative values', () => {
  it('a negative month stays inside the plot area and the axis shows the minimum', async () => {
    await render(<LineChart ariaLabel="x" format={v => 'F' + v} points={[{ label: 'a', value: 50 }, { label: 'b', value: -30 }, { label: 'c', value: 20 }]} />);
    const vb = host.querySelector('svg')!.getAttribute('viewBox')!.split(' ').map(Number);
    const cys = [...host.querySelectorAll('circle')].map(c => Number(c.getAttribute('cy')));
    expect(cys).toHaveLength(3);
    for (const cy of cys) { expect(cy).toBeGreaterThanOrEqual(0); expect(cy).toBeLessThanOrEqual(vb[3]!); }
    expect(cys[1]).toBeGreaterThan(cys[0]!); // lower value is drawn lower
    expect(host.textContent).toContain('F-30');
  });
});

describe('revenue series unsupported month', () => {
  it('shows the one unsupported month as غير متاح with a note, the rest keeps numbers', async () => {
    const withBad: RevenueSeries = { ...series, months: series.months.map((m, i) => i === 5 ? { month: m.month, recorded: true, currencies: null, unsupported: true } : m) };
    await render(<RevenueSeriesChart series={withBad} />);
    expect(host.textContent).toContain(withBad.months[5]!.month); expect(host.textContent).toContain('مش متاح');
    expect(host.querySelector('[role="status"]')!.textContent).toContain('مردودات قديمة');
  });
});

describe('LineChart axis margin', () => {
  it('keeps the left margin wide enough for the longest label', async () => {
    await render(<LineChart ariaLabel="m" format={v => `${v.toFixed(2)} USD`} points={[{ label: '11/2026', value: 3980.68 }, { label: '12/2026', value: 10 }]} />);
    const axis = document.querySelector('line.chart-axis:last-of-type') as SVGLineElement | null;
    const x = Number(document.querySelectorAll('line.chart-axis')[1]!.getAttribute('x1'));
    expect(x).toBeGreaterThanOrEqual(7.5 * '3980.68 USD'.length);
    expect(axis).not.toBeNull();
  });
});

describe('LineChart tick collision', () => {
  it('drops ticks that would overlap and keeps the last one', async () => {
    const pts = Array.from({ length: 14 }, (_, i) => ({ label: `${String((i % 12) + 1).padStart(2, '0')}/26`, value: i + 1 }));
    await render(<LineChart ariaLabel="t" format={String} points={pts} />);
    const ticks = [...document.querySelectorAll('text.chart-tick')].filter(t => /\//.test(t.textContent ?? ''));
    expect(ticks.length).toBeLessThan(14);
    expect(ticks[ticks.length - 1]!.textContent).toBe('02/26');
    const xs = ticks.map(t => Number(t.getAttribute('x')));
    for (let i = 1; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!).toBeGreaterThanOrEqual(5 * 7 + 8);
  });
  it('shows every label when there is room', async () => {
    await render(<LineChart ariaLabel="t" format={String} points={[{ label: 'a', value: 1 }, { label: 'b', value: 2 }]} />);
    expect([...document.querySelectorAll('text.chart-tick')].map(t => t.textContent)).toEqual(expect.arrayContaining(['a', 'b']));
  });
});

describe('LineChart scroll to latest', () => {
  it('scrolls to the end when the chart overflows and shows the hint', async () => {
    const sw = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth'), cw = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => 560 });
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 300 });
    try {
      await render(<LineChart ariaLabel="s" format={String} points={[{ label: 'a', value: 1 }, { label: 'b', value: 2 }]} />);
      expect((document.querySelector('.chart-line') as HTMLElement).scrollLeft).toBe(560);
      expect(document.querySelector('.chart-scroll-hint')).not.toBeNull();
    } finally {
      if (sw) Object.defineProperty(HTMLElement.prototype, 'scrollWidth', sw); else delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollWidth;
      if (cw) Object.defineProperty(HTMLElement.prototype, 'clientWidth', cw); else delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth;
    }
  });
  it('shows no hint when nothing overflows', async () => {
    await render(<LineChart ariaLabel="s" format={String} points={[{ label: 'a', value: 1 }]} />);
    expect(document.querySelector('.chart-scroll-hint')).toBeNull();
  });
});

describe('LineChart last value label', () => {
  it('moves below the point when the last point is the top of the chart', async () => {
    await render(<LineChart ariaLabel="l" format={String} points={[{ label: 'a', value: 1 }, { label: 'b', value: 100 }]} />);
    const v = document.querySelector('text.chart-value') as SVGTextElement, c = document.querySelectorAll('circle.chart-dot')[1]!;
    expect(Number(v.getAttribute('y'))).toBeGreaterThan(Number(c.getAttribute('cy')));
  });
});

it('legacy chart exports resolve to the standalone shared components',()=>{expect(ChartFrame).toBe(SharedChartFrame);expect(LineChart).toBe(SharedLineChart);expect(ProgressBar).toBe(SharedProgressBar);});
