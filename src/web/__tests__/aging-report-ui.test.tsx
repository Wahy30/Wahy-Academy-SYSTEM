// شاشة أعمار الديون (بند م20): الصلاحية، العملة الواحدة، الشرائح الأربع، الإجمالي العام، وملاحظة القص.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me, Role } from '../api';
import { canOpenPage } from '../access';
import { AgingReport } from '../../modules/billing/ui/AgingReport';
import { PanelHost } from '../shell/ControlPanel';

const me = (role: Role): Me => ({ user: { id: 'fictional-' + role, name: 'تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: true }, permissions: ['billing.read', 'billing.recordPayment', 'account.self'] });
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const row = (id: string, name: string | null, a: [number, number, number, number, number]) => ({ family_id: id, family_name: name, amounts: { not_due: a[0], '0_30': a[1], '31_60': a[2], '61_90': a[3], over_90: a[4] }, total: a[0] + a[1] + a[2] + a[3] + a[4], invoices: 1 });
const report = (extra: Record<string, unknown> = {}) => ({
  currency: 'USD', as_of: '2026-12-06', period_start: null, period_end: null,
  buckets: ['not_due', '0_30', '31_60', '61_90', 'over_90'],
  rows: [row('f1', 'أسرة النور', [0, 100, 0, 0, 0]), row('f2', 'أسرة الأمل', [200, 0, 4500, 0, 0])],
  totals: { not_due: 200, '0_30': 100, '31_60': 4500, '61_90': 0, over_90: 0, total: 4800 },
  invoice_count: 2, truncated: false, ...extra,
});

describe('aging report screen', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

  // قرار الأغلبية 5 ديسمبر 2026: المالك والمحاسب بس.
  it('only the owner and the accountant can open the page', () => {
    for (const r of ['owner', 'accountant'] as const) expect(canOpenPage(me(r), 'aging')).toBe(true);
    for (const r of ['admin', 'sales', 'coordinator', 'teacher', 'marketing'] as const) expect(canOpenPage(me(r), 'aging')).toBe(false);
  });

  it('shows the four buckets, the per-family rows and the grand total for one currency at a time', async () => {
    const fetch = vi.fn(async (..._args: unknown[]) => json(report()));
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<AgingReport me={me('accountant')} />));
    const url = String(fetch.mock.calls[0]![0]);
    expect(url).toContain('/billing/aging'); expect(url).toContain('currency=USD'); expect(url).toMatch(/as_of=\d{4}-\d{2}-\d{2}/);
    for (const label of ['غير مستحقة', '0–30 يوم', '31–60 يوم', '61–90 يوم', 'أكتر من 90 يوم']) expect(host.textContent).toContain(label);
    // «غير مستحقة» لازم تيجي قبل 0–30 (قرار الأغلبية 3/3، 6 ديسمبر 2026).
    expect(host.textContent!.indexOf('غير مستحقة')).toBeLessThan(host.textContent!.indexOf('0–30 يوم'));
    expect(host.textContent).toContain('أسرة النور'); expect(host.textContent).toContain('أسرة الأمل');
    expect(host.textContent).toContain('الإجمالي العام');
    const table=host.querySelector('table[aria-label="أعمار الديون"]')!;expect(table.querySelectorAll('thead th[scope="col"]')).toHaveLength(8);expect(table.querySelectorAll('tbody th[scope="row"]')).toHaveLength(2);expect(table.querySelector('tfoot th[scope="row"]')?.textContent).toBe('الإجمالي العام');expect(table.querySelectorAll('tfoot td')).toHaveLength(7);
    expect(host.textContent).toContain('2 فاتورة غير مسددة');
    // الشاشة قراءة بس: مفيش أي زرار كتابة أو حفظ.
    expect(Array.from(host.querySelectorAll('button')).length).toBe(0);
  });

  it('asks for the other currency when the user switches, and never mixes the two', async () => {
    const fetch = vi.fn(async (..._args: unknown[]) => json(report()));
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<PanelHost page="aging" args={{}} onNavigate={() => {}}><AgingReport me={me('owner')} /></PanelHost>));
    // فلتر العملة والتواريخ بقى في شريط التحكم — التست بيستنى الشريط قبل ما يقرا الحقول.
    await vi.waitFor(async () => { await act(async () => {}); expect(host.querySelector('.wahy-odoo-panel select')).toBeTruthy(); });
    const select = host.querySelector('select') as HTMLSelectElement;
    await act(async () => { select.value = 'EGP'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(fetch.mock.calls.some(([u]) => String(u).includes('currency=EGP'))).toBe(true);
  });

  it('says so when there is nothing overdue instead of showing an empty table', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(report({ rows: [], invoice_count: 0, totals: { not_due: 0, '0_30': 0, '31_60': 0, '61_90': 0, over_90: 0, total: 0 } }))));
    await act(async () => root.render(<PanelHost page="aging" args={{}} onNavigate={() => {}}><AgingReport me={me('owner')} /></PanelHost>));
    // فلتر العملة والتواريخ بقى في شريط التحكم — التست بيستنى الشريط قبل ما يقرا الحقول.
    await vi.waitFor(async () => { await act(async () => {}); expect(host.querySelector('.wahy-odoo-panel select')).toBeTruthy(); });
    expect(host.textContent).toContain('مفيش فواتير غير مسددة في الفترة دي');
  });

  it('rejects a legacy truncated report without displaying partial rows, counts or totals', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(report({ truncated: true }))));
    await act(async () => root.render(<PanelHost page="aging" args={{}} onNavigate={() => {}}><AgingReport me={me('owner')} /></PanelHost>));
    // فلتر العملة والتواريخ بقى في شريط التحكم — التست بيستنى الشريط قبل ما يقرا الحقول.
    await vi.waitFor(async () => { await act(async () => {}); expect(host.querySelector('.wahy-odoo-panel select')).toBeTruthy(); });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('البيانات مش كاملة');
    expect(host.querySelector('table')).toBeNull();
    expect(host.textContent).not.toContain('الإجمالي العام');
    expect(host.textContent).not.toContain('2 فاتورة غير مسددة');
    expect(host.textContent).not.toContain('أسرة النور');
  });

  it('refuses a broken date range before it asks the server', async () => {
    const fetch = vi.fn(async (..._args: unknown[]) => json(report()));
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<PanelHost page="aging" args={{}} onNavigate={() => {}}><AgingReport me={me('owner')} /></PanelHost>));
    // فلتر العملة والتواريخ بقى في شريط التحكم — التست بيستنى الشريط قبل ما يقرا الحقول.
    await vi.waitFor(async () => { await act(async () => {}); expect(host.querySelector('.wahy-odoo-panel select')).toBeTruthy(); });
    // رسالة أحمد ٨ ديسمبر ٢٠٢٦ ٢:٣٥ م: الحقل بقى PICKER — زر بيفتح تقويم عربي، مفيش كتابة يدوية ولا حقل
    // أصلي من المتصفح. الهوك الثابت `data-date-field` والقيمة ISO زي ما هما.
    const field = (label: string) => host.querySelector<HTMLButtonElement>(`[data-date-field][aria-label="${label}"]`)!;
    const pick = async (label: string, iso: string) => {
      await act(async () => { field(label).click(); });
      // البوبوفر بيترندر في body (portal) — بندوّر عليه في الـdocument مش جوه الشاشة.
      for (let i = 0; i < 36 && document.querySelector<HTMLElement>('[role="grid"]')!.dataset.calMonth !== iso.slice(0, 7); i++) {
        const grid = document.querySelector<HTMLElement>('[role="grid"]')!;
        const next = iso.slice(0, 7) > grid.dataset.calMonth!;
        await act(async () => { document.querySelector<HTMLButtonElement>(next ? '[aria-label="الشهر التالي"]' : '[aria-label="الشهر السابق"]')!.click(); });
      }
      await act(async () => { document.querySelector<HTMLButtonElement>(`[data-day="${iso}"]`)!.click(); });
    };
    expect(field('من (اختياري)').getAttribute('aria-haspopup')).toBe('dialog');
    expect(host.querySelector('input[type=date]')).toBeNull();
    await pick('من (اختياري)', '2026-12-10');
    await pick('إلى (اختياري)', '2026-12-01');
    expect(host.textContent).toContain('اختار تواريخ صحيحة');
  });
});

it('shows the server limit message without any misleading total', async () => {
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(async () => json({error:{code:'conflict',message:'التقرير فيه أكتر من 500 أسرة، فالإجمالي غير متاح. ضيّق فترة الترحيل واعرض التقرير تاني.'}},409)));
  try {
    await act(async () => root.render(<AgingReport me={me('owner')}/>));
    expect(host.textContent).toContain('الإجمالي غير متاح'); expect(host.querySelector('table')).toBeNull();
  } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});
