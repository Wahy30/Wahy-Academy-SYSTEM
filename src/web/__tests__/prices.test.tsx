import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canOpenPage } from '../access';
import type { Me, Role } from '../api';
import { chooseSearchOption } from './helpers/search-select';
import { Prices } from '../../modules/billing/ui/Prices';
const all = ['billing.read', 'billing.recordPayment', 'settings.manage', 'account.self'];
const me = (role: Role, permissions = all): Me => ({ user: { id: 'fictional-' + role, name: 'تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: true }, permissions });
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const data = { today: '2026-11-29',
  packages: [{ id: 'pkg_m30_w2', key: 'm30_w2', lesson_minutes: 30, lessons_per_week: 2, active: true, updated_at: '2026-11-25T00:00:00.000Z' }, { id: 'pkg_m60_w1', key: 'm60_w1', lesson_minutes: 60, lessons_per_week: 1, active: false, updated_at: '2026-11-25T00:00:00.000Z' }],
  rows: [{ id: 'pl_a', package_id: 'pkg_m30_w2', currency: 'USD', amount: 4800, effective_from: '2026-11-01', updated_at: 'u1', confirmed: false, confirmed_at: null, in_use: true, state: 'current' },
    { id: 'pl_b', package_id: 'pkg_m30_w2', currency: 'USD', amount: 5000, effective_from: '2027-01-01', updated_at: 'u2', confirmed: false, confirmed_at: null, in_use: false, state: 'scheduled' }] };
describe('packages and prices screen', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  const buttons = (text: string) => Array.from(host.querySelectorAll('button')).filter((b) => b.textContent === text);
  // الشاشة بقت فيها فورمين (باقة جديدة + سعر جديد) — استعلامات السعر بتتقفل على فورم السعر.
  const priceForm = () => Array.from(host.querySelectorAll('form')).find((f) => f.textContent?.includes('حفظ السعر'))!;
  // ٨ ديسمبر ٢٠٢٦: پانل قائمة الصف بقى portalled لـ`document.body` وبيترندر لما القايمة تتفتح بس —
  // فبنفتح قايمة الصف بالـ`summary` ونقرا الپانل من `aria-controls`، بدل ما ندوّر جوه الصف.
  // اللي بيتقاس زي ما هو: السحب للمسودة اللي مش مستخدمة بس، وكل سعر معروض بياخد تأكيده.
  const rowMenuButtons = async (rowIndex: number) => {
    const menu = Array.from(host.querySelectorAll<HTMLDetailsElement>('tbody details.row-menu'))[rowIndex]!;
    const summary = menu.querySelector('summary')!;
    // الفتح بيمر بـ`act` — الپانل بيتولد من إعادة رندر، مش من تغيير الصف نفسه.
    if (!menu.open) await act(async () => summary.click());
    const panel = document.getElementById(summary.getAttribute('aria-controls') ?? '');
    return Array.from(panel?.querySelectorAll<HTMLButtonElement>('button') ?? []);
  };
  const inRowMenu = async (rowIndex: number, text: string) => (await rowMenuButtons(rowIndex)).filter((b) => b.textContent === text);
  it('only owner and admin can open the page', () => {
    for (const role of ['owner', 'admin'] as const) expect(canOpenPage(me(role), 'prices')).toBe(true);
    for (const role of ['sales', 'marketing', 'coordinator', 'teacher'] as const) expect(canOpenPage(me(role), 'prices')).toBe(false);
  });
  it('admin sees prices, cannot confirm, withdraws only unused rows and posts a new price in minor units', async () => {
    const fetch = vi.fn(async (url: string, init?: RequestInit) => init?.method === 'POST' ? json({}, 201) : json(data));
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<Prices me={me('admin')} />));
    expect(host.textContent).toContain('30 دقيقة × 2 في الأسبوع');
    // قرار 5 ديسمبر: الباقة بلا سعر مسودة مش «موقوفة» — والعرض بيقول السبب والخطوة.
    expect(host.textContent).toContain('مسودة');
    expect(host.textContent).toContain('الباقة دي مسودة — حدّد سعرها عشان تبقى نشطة.');
    expect(host.textContent).not.toContain('موقوفة');
    const tables=host.querySelectorAll('.screen-table-scroll table');expect(tables).toHaveLength(2);expect(tables[0]!.querySelector('tbody tr')?.getAttribute('aria-label')).toBe('30 دقيقة × 2 في الأسبوع');expect(tables[0]!.querySelectorAll('thead th')).toHaveLength(6);
    expect(buttons('تأكيد السعر')).toHaveLength(0);
    // «سحب» للسعر اللي مش مستخدم بس: واحد في قايمة الباقة اللي عليها سعر مجدول، وصفر في الباقة اللي بلا أسعار.
    expect(await inRowMenu(0, 'سحب')).toHaveLength(1);
    expect(await inRowMenu(1, 'سحب')).toHaveLength(0);
    const pkg = priceForm().querySelector<HTMLInputElement>('input[role="combobox"]')!;
    const [currency] = Array.from(priceForm().querySelectorAll('select'));
    const amount = host.querySelector<HTMLInputElement>('input[inputmode=decimal]')!;
    const set = (el: HTMLInputElement | HTMLSelectElement, v: string) => { const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); };
    await chooseSearchOption(host, pkg, 'pkg_m30_w2');
    await act(async () => { set(currency!, 'EGP'); set(amount, '1200٫5'); });
    await act(async () => buttons('حفظ السعر')[0]!.click());
    const post = fetch.mock.calls.find(([, init]) => init?.method === 'POST')!;
    expect(post[0]).toBe('/api/billing/prices');
    expect(JSON.parse(String(post[1]!.body))).toEqual({ package_id: 'pkg_m30_w2', currency: 'EGP', amount: 120050, effective_from: '2026-11-29' });
  });
  it('B8-08 (حالة 1): «حفظ السعر» شغال مع خانة ناقصة، بيرجّع التركيز لأول خانة ناقصة، ومفيش POST', async () => {
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => init?.method === 'POST' ? json({}, 201) : json(data));
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<Prices me={me('admin')} />));
    const save = buttons('حفظ السعر')[0]!;
    // عيب QA 5 ديسمبر: مفيش تلميح قبل أي محاولة — يظهر بعد الضغط بس.
    expect(host.textContent).not.toContain('اختار الباقة.');
    expect(save.disabled).toBe(false);
    await act(async () => save.click());
    expect(fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0);
    expect(document.activeElement).toBe(priceForm().querySelector('input[role="combobox"]'));
    expect(host.textContent).toContain('اختار الباقة.');
  });
  it('حساب من غير settings.manage: بلوك «باقة جديدة» بيظهر بسطر بيقول لمين، مش بيختفي ولا بيدّعي إنه للمالك بس', async () => {
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => init?.method === 'POST' ? json({}, 201) : json(data));
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<Prices me={me('admin', ['billing.read', 'billing.recordPayment', 'account.self'])} />));
    expect(host.textContent).toContain('إنشاء باقة جديدة متاح للمالك والإدارة.');
    expect(host.textContent).not.toContain('للمالك بس');
    expect(buttons('إضافة الباقة')).toHaveLength(0);
  });
  it('owner can confirm the exact displayed price version', async () => {
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => init?.method === 'POST' ? json({}) : json(data));
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<Prices me={me('owner')} />));
    const confirms = await inRowMenu(0, 'تأكيد السعر');
    expect(confirms).toHaveLength(2);
    await act(async () => confirms[0]!.click());
    const post = fetch.mock.calls.find(([, init]) => init?.method === 'POST')!;
    expect(post[0]).toBe('/api/billing/prices/pl_a/confirm');
    expect(JSON.parse(String(post[1]!.body))).toEqual({ package_id: 'pkg_m30_w2', currency: 'USD', amount: 4800, effective_from: '2026-11-01', expected_updated_at: 'u1' });
  });
});
