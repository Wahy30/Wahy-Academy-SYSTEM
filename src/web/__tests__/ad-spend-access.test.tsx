// Phase G: الصرف الإعلاني — المبيعات مستثناة في السياسة (contracts/ad-spend-access) وفي القايمة وفي الشاشة،
// والرابط المباشر لمستخدم مبيعات بيترفض في الشاشة نفسها مش بيتخفي بس.
// + الشاشة بتقرا القايمة من السيرفر: الترقيم، فتح المستند، وأسباب التأجيل بتيجي من GET /billing/ad-spend/defer-reasons.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdSpend } from '../../modules/billing/ui/AdSpend';
import { canOpenPage } from '../access';
import { SECTIONS, visibleItems } from '../shell/sections';
import type { Me, Role } from '../api';
import { ROLE_GRANTS } from '../../contracts/permissions';

const me = (role: Role): Me => ({ user: { id: 'fake-' + role, name: 'حساب تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: true }, permissions: Object.keys(ROLE_GRANTS[role]) });
const navLabels = (role: Role) => visibleItems(me(role), SECTIONS.find((s) => s.key === 'accounts')!).flatMap((i) => [i.label, ...(i.children ?? []).map((c) => c.label)]);
const ROW = { id: '01M94QA546MF92V45MQG5HAK97', account_id: '01M94QA546MF92V45MQG5HAK98', account_version: 1, day: '2026-10-14', campaign_key: 'account', currency: 'USD', amount: 12300, kind: 'base', source: 'manual', reason_code: null, observed_at: '2026-10-15T09:00:00.000Z', journal_id: null, posting_date: null, posting_reason: null, account_label: 'ميتا · fake_101' };
const REASONS = [{ code: 'late_restatement', label: 'تصحيح متأخر لفترة اتقفلت' }, { code: 'late_ad_spend', label: 'صرف إعلاني اتسجل بعد قفل الشهر' }];

describe('الصرف الإعلاني: المبيعات مستثناة', () => {
  it('الصفحة تفتح للمالك والأدمن والمحاسب والتسويق، ومقفولة للمبيعات في الشل والقايمة', () => {
    for (const role of ['owner', 'admin', 'accountant', 'marketing'] as const) expect(canOpenPage(me(role), 'adSpend'), role).toBe(true);
    expect(canOpenPage(me('sales'), 'adSpend')).toBe(false);
    expect(navLabels('sales')).not.toContain('الصرف الإعلاني');
    expect(navLabels('marketing')).toContain('الصرف الإعلاني');
  });
});

describe('شاشة الصرف الإعلاني', () => {
  let host: HTMLDivElement, root: Root, transport: ReturnType<typeof vi.fn>;
  const buttons = () => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).map((b) => b.textContent);
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  async function render(actor: Me) { await act(async () => root.render(<AdSpend me={actor} />)); }
  const click = async (label: string) => {
    const target = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent === label);
    expect(target, label).toBeTruthy();
    await act(async () => { target!.click(); });
  };
  // الحالة اللي بيرجعها السيرفر للمستند الواحد: الشهر مفتوح (ترحيل عادي) أو مقفول (تأجيل)، ومعاه القيد لو اترحّل.
  let detail: Record<string, unknown> = { ...ROW, journal: null, period_locked: false };
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    detail = { ...ROW, journal: null, period_locked: false };
    transport = vi.fn(async (url: string) => {
      if (url.includes('/billing/ad-spend/defer-reasons')) return json({ reasons: REASONS });
      if (/\/billing\/ad-spend\/entries\/[^?]+$/.test(url)) return json(detail);
      return json({ entries: [ROW], next_cursor: null });
    });
    vi.stubGlobal('fetch', transport);
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

  it('مستخدم مبيعات على الرابط المباشر: الصفحة بترفضه ومفيش أي نداء للسيرفر', async () => {
    await render(me('sales'));
    expect(host.textContent).toContain('الصفحة مش متاحة لحسابك');
    expect(transport).not.toHaveBeenCalled();
  });

  // ٨ ديسمبر ٢٠٢٦: «صفر متسجل» مش «يوم ناقص» — القايمة بتحط علامة على الإجمالي الأساسي بصفر، وواحد بس.
  it('labels a recorded zero base on the list and leaves a nonzero base unlabelled', async () => {
    const zero = { ...ROW, id: '01M94QA546MF92V45MQG5HAK99', day: '2026-10-15', amount: 0 };
    transport = vi.fn(async (url: string) => url.includes('/billing/ad-spend/defer-reasons') ? json({ reasons: REASONS }) : json({ entries: [zero, ROW], next_cursor: null }));
    vi.stubGlobal('fetch', transport);
    await render(me('marketing'));
    await vi.waitFor(() => expect(host.textContent).toContain('صفر متسجل'));
    expect(host.querySelectorAll('[data-zero-spend]')).toHaveLength(1);
    const chip = host.querySelector('[data-zero-spend]')!;
    const line = chip.closest('tr, [role="row"], li')?.textContent ?? chip.parentElement?.textContent ?? '';
    expect(line).toContain('0.00');
    expect(host.querySelector('[data-zero-spend]')!.closest('tr, [role="row"], li')?.textContent ?? '').not.toContain('123.00');
  });
  // ٨ ديسمبر ٢٠٢٦: يوم المستند كان «14/10/2026» وسط شاشات بتكتب «8 ديسمبر 2026».
  it('the document day reads in the same Arabic date format as the rest of the system', async () => {
    await render(me('marketing'));
    expect(host.textContent).toContain('14 أكتوبر 2026');
    expect(host.textContent).not.toContain('14/10/2026');
  });

  it('التسويق: قراءة بس — القايمة بتيجي من السيرفر باسم الحساب وحالة الترحيل، ومفيش زرار ترحيل', async () => {
    await render(me('marketing'));
    expect(host.textContent).toContain('القراءة فقط');
    expect(host.textContent).toContain('ميتا · fake_101');
    const table=host.querySelector('table[aria-label="مستندات الصرف الإعلاني"]')!;expect(table).not.toBeNull();expect(table.closest('[role="region"]')?.getAttribute('tabindex')).toBe('0');expect([...table.querySelectorAll('th[scope="col"]')].map(h=>h.textContent)).toEqual(['اليوم','الحساب الإعلاني','المبلغ','النوع','المصدر','الحالة','إجراءات']);expect(table.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(host.textContent).toContain('مش مترحّل');
    expect(host.textContent).toContain('صفحة 1');
    expect(host.textContent).toContain('حجم الصفحة');
    expect(buttons()).not.toContain('ترحيل');
    expect(buttons()).not.toContain('ترحيل مؤجل');
    expect(buttons()).toContain('فتح المستند');
    expect(transport).toHaveBeenCalled();
  });

  it('المالك: المستند بيفتح بتفاصيله، وأسباب التأجيل هي قايمة السيرفر بالحرف', async () => {
    detail = { ...ROW, journal: null, period_locked: true };
    await render(me('owner'));
    await click('فتح المستند');
    expect(host.textContent).toContain('القيد المحاسبي');
    expect(host.textContent).toContain('مفيش قيد');
    const select = Array.from(host.querySelectorAll<HTMLSelectElement>('select')).find((s) => Array.from(s.options).some((o) => o.value === 'late_ad_spend'));
    expect(select, 'select أسباب التأجيل').toBeTruthy();
    expect(Array.from(select!.options).map((o) => o.value)).toEqual(REASONS.map((r) => r.code));
    expect(Array.from(select!.options).map((o) => o.textContent)).toEqual(REASONS.map((r) => r.label));
  });
  it('شهر الصرف مفتوح: الشاشة بتعرض «ترحيل» بس — مفيش تأجيل يترفض بـ409', async () => {
    await render(me('owner'));
    await click('فتح المستند');
    expect(buttons()).toContain('ترحيل');
    expect(buttons()).not.toContain('ترحيل مؤجل');
  });

  it('شهر الصرف مقفول: الشاشة بتعرض التأجيل بأسباب السيرفر بس، ومعاها سبب إن الترحيل العادي مش متاح', async () => {
    detail = { ...ROW, journal: null, period_locked: true };
    await render(me('owner'));
    await click('فتح المستند');
    expect(host.textContent).toContain('شهر الصرف مقفول في الحسابات');
    expect(buttons()).toContain('ترحيل مؤجل');
    expect(buttons()).not.toContain('ترحيل');
  });

  it('القيد المحاسبي بيتقري كمرجع: تاريخ وحالة بالعربي، والمعرّف الداخلي في السمة بس', async () => {
    detail = { ...ROW, journal_id: '01M94QA546MF92V45MQG5HAK99', posting_date: '2026-11-01', posting_reason: 'late_ad_spend', journal: { id: '01M94QA546MF92V45MQG5HAK99', posting_date: '2026-11-01', currency: 'USD', status: 'posted' }, period_locked: true };
    await render(me('owner'));
    await click('فتح المستند');
    expect(host.textContent).toContain('قيد يوم 1 نوفمبر 2026');
    expect(host.textContent).toContain('مرحّل');
    expect(host.textContent).not.toContain('01M94QA546MF92V45MQG5HAK99');
    expect(host.querySelector('[data-journal-id="01M94QA546MF92V45MQG5HAK99"]')).not.toBeNull();
  });
});
