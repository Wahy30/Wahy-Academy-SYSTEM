// طلب أحمد 7 ديسمبر 2026 (2:45 م): شريط تنبيهات عام تحت شريط الحالة (منه «الأسرة ليها رصيد دائن»)،
// تاب القيود بنود يومية بمدين ودائن وإجمالي، والتمرير جوه شاشة السجل بس ولما المحتوى يستدعيه.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('../../modules/billing/ui/invoice/invoice-render', () => ({ renderInvoiceBlob: vi.fn(async () => null) }));
const ID = '01JABCDEFGHJKMNPQRSTVW1234', FAM = '01JFAMABCDEFGHJKMNPQRSTVWX';
let host: HTMLDivElement, root: Root;
afterEach(() => { act(() => root?.unmount()); host?.remove(); vi.unstubAllGlobals(); vi.resetModules(); });
async function mount(node: () => Promise<React.ReactNode>) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  const el = await node(); await act(async () => { root.render(el); });
}

const lot = { id: 'L1', source_type: 'credit_note', reference: 'CN/2026/00012', original_amount: 2500, balance: 2500, reserved: 0, available: 2500, created_at: '2026-11-20T09:00:00.000Z' };
const page = (over: Record<string, unknown> = {}) => ({
  invoice: { id: ID, family_id: FAM, period_start: '2026-11-01', period_end: '2026-12-01', due_date: '2099-11-05', currency: 'USD', subtotal: 4000, discount_total: 0, total: 4000, status: 'open' },
  reference: 'INV/2026/00004', family_name: 'أسرة محمد', paid_amount: 0, credit_applied: 0, credit_note_reduction: 0, remaining: 4000,
  lines: [{ subscription_id: 'S1', amount: 4000, discount_amount: 0, child_name: 'يوسف', package_key: 'm30_w2' }],
  actions: { record_payment: { visible: true, allowed: true }, apply_credit: { visible: true, allowed: true }, ledger: { visible: true, allowed: true }, note: { visible: false } },
  balances: { currency: 'USD', balance: 2500, reserved: 0, available: 2500, max_apply: 2500, lots: [lot] },
  payments: [], credit_notes: [], chatter: [], notes: [], ...over,
});
const ledger = { entries: [
  { id: 'J2', posting_date: '2026-11-10', posting_kind: 'record', source_type: 'payment', status: 'posted', currency: 'USD', amount: 1500, lines: [{ account_code: null, account_number: '1010', account_label: 'النقدية', debit: 1500, credit: 0 }, { account_code: null, account_number: '1040', account_label: 'مدينو الرسوم', debit: 0, credit: 1500 }] },
  { id: 'J1', posting_date: '2026-11-01', posting_kind: 'issue', source_type: 'invoice', status: 'posted', currency: 'USD', amount: 4000, lines: [{ account_code: null, account_number: '1040', account_label: 'مدينو الرسوم', debit: 4000, credit: 0 }, { account_code: null, account_number: '4010', account_label: 'إيرادات الرسوم', debit: 0, credit: 4000 }] },
] };
async function openInvoice(data: unknown) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(String(url).includes('/ledger') ? ledger : data), { status: 200, headers: { 'content-type': 'application/json' } })));
  await mount(async () => { const { InvoicePageScreen } = await import('../../modules/billing/ui/invoice/InvoicePageScreen');
    return <InvoicePageScreen me={{ user: { id: 'U1', role: 'admin' }, permissions: ['billing.read', 'billing.recordPayment'] } as never} id={ID} onClose={() => {}} onRecordPayment={() => {}} />; });
}

it('FormNotices: سطر لكل تنبيه بنوعه ودوره وزرار الإجراء، ومفيش حاجة لو القائمة فاضية', async () => {
  await mount(async () => { const { FormNotices, FormViewLayout, FormSheet } = await import('../form');
    return <FormViewLayout statusbar={<div className="sb">حالة</div>} notices={<FormNotices items={[null, false, { key: 'a', tone: 'warning', role: 'alert', content: 'تحذير', action: <button type="button">افتح</button> }, { key: 'b', content: 'معلومة' }]} />}><FormSheet>ورقة</FormSheet></FormViewLayout>; });
  const slot = host.querySelector('.wahy-form-sheet-background > .wahy-form-notices-slot')!;
  expect(slot).not.toBeNull();
  // التنبيهات قبل الورقة، وبعد شريط الحالة.
  expect(slot.nextElementSibling?.classList.contains('wahy-form-sheet')).toBe(true);
  const rows = slot.querySelectorAll('.wahy-form-notice');
  expect(rows).toHaveLength(2);
  expect(rows[0]!.getAttribute('data-tone')).toBe('warning'); expect(rows[0]!.getAttribute('role')).toBe('alert');
  expect(rows[0]!.querySelector('.wahy-form-notice-action button')?.textContent).toBe('افتح');
  expect(rows[1]!.getAttribute('data-tone')).toBe('info'); expect(rows[1]!.getAttribute('role')).toBe('note');
  await act(async () => { root.render(<div />); });
  const { FormNotices } = await import('../form');
  await act(async () => { root.render(<FormNotices items={[null]} />); });
  expect(host.querySelector('.wahy-form-notices')).toBeNull();
});

// قرار ٧ ديسمبر ٢٠٢٦ (بعد مراجعة جيميناي على الستيدج): كان النموذج بيحط مبلغ أول مصدر بس، فطلب 5.00 على مصادر
// 4.00 + 1.00 كان بيتطبق 4.00 والـ1.00 محتاج ضغطة تانية. العقد بقى «أقصى مبلغ قابل للتطبيق» = الأقل من
// (مجموع المتاح، أقصى مبلغ للتطبيق، الباقي على الفاتورة)، والمصادر بتتستهلك بالترتيب في ضغطة واحدة.
it('الفاتورة: تنبيه الرصيد الدائن تحت الأزرار، و«استخدام الرصيد» بيفتح النموذج أول الورقة بأقصى مبلغ قابل للتطبيق', { timeout: 20000 }, async () => {
  await openInvoice(page());
  const notice = [...host.querySelectorAll('.wahy-form-notice')].find(n => n.textContent?.includes('رصيد دائن'))!;
  expect(notice).toBeTruthy();
  expect(notice.textContent).toContain('25.00 USD');
  expect(notice.textContent).toContain('جزء من الفاتورة');
  await act(async () => { (notice.querySelector('button') as HTMLButtonElement).click(); });
  const form = host.querySelector('form[aria-label="استخدام رصيد الأسرة"]')!;
  expect((form.querySelector('input') as HTMLInputElement).value).toBe('25.00');
  // النموذج أول محتوى الورقة (جنب الأزرار) مش آخر الصفحة.
  expect(host.querySelector('.wahy-form-content')!.firstElementChild).toBe(form);
  // التنبيه بيختفي طول ما النموذج مفتوح.
  expect(host.textContent).not.toContain('تقدر تسدد بيه');
});

it('الفاتورة: أقصى مبلغ قابل للتطبيق = الأقل بين المتاح والباقي على الفاتورة', { timeout: 20000 }, async () => {
  // رصيد الأسرة 500.00 والفاتورة باقي فيها 20.00 — النموذج ميحطش 500، يحط 20.
  await openInvoice(page({ remaining: 2000, balances: { currency: 'USD', balance: 50000, reserved: 0, available: 50000, max_apply: 50000, lots: [{ ...lot, available: 50000, balance: 50000 }] } }));
  const notice = [...host.querySelectorAll('.wahy-form-notice')].find(n => n.textContent?.includes('رصيد دائن'))!;
  await act(async () => { (notice.querySelector('button') as HTMLButtonElement).click(); });
  expect((host.querySelector('form[aria-label="استخدام رصيد الأسرة"] input') as HTMLInputElement).value).toBe('20.00');
});

it('الفاتورة: ضغطة واحدة بتستهلك المصادر بالترتيب بالمبلغ الكامل', { timeout: 20000 }, async () => {
  const lots = [{ ...lot, id: 'L1', reference: 'PAY/2026/00086', available: 400, balance: 400 }, { ...lot, id: 'L2', reference: 'RINV/00013', available: 100, balance: 100 }];
  await openInvoice(page({ balances: { currency: 'USD', balance: 500, reserved: 0, available: 500, max_apply: 500, lots } }));
  const notice = [...host.querySelectorAll('.wahy-form-notice')].find(n => n.textContent?.includes('رصيد دائن'))!;
  await act(async () => { (notice.querySelector('button') as HTMLButtonElement).click(); });
  const form = host.querySelector('form[aria-label="استخدام رصيد الأسرة"]')!;
  expect((form.querySelector('input') as HTMLInputElement).value).toBe('5.00');
  await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); await new Promise(r => setTimeout(r, 30)); });
  const posts = (globalThis.fetch as unknown as { mock: { calls: [string, RequestInit?][] } }).mock.calls
    .filter(([url]) => String(url).includes('/billing/credit-applications'))
    .map(([, init]) => JSON.parse(String(init?.body)));
  expect(posts.map((b: { origin_id: string; amount: number }) => [b.origin_id, b.amount])).toEqual([['L1', 400], ['L2', 100]]);
});

it('الفاتورة: مفيش تنبيه رصيد لو مفيش رصيد، أو الفاتورة مسددة، أو الحساب مايشوفش تطبيق الرصيد', { timeout: 20000 }, async () => {
  await openInvoice(page({ balances: { currency: 'USD', balance: 0, reserved: 0, available: 0, max_apply: 0, lots: [] } }));
  expect(host.textContent).not.toContain('رصيد دائن');
  act(() => root.unmount()); host.remove(); vi.resetModules();
  await openInvoice(page({ invoice: { ...page().invoice, status: 'paid' }, remaining: 0 }));
  expect(host.textContent).not.toContain('رصيد دائن');
  act(() => root.unmount()); host.remove(); vi.resetModules();
  await openInvoice(page({ actions: { ...page().actions, apply_credit: { visible: false } } }));
  expect(host.textContent).not.toContain('رصيد دائن');
});

// قرار ٧ ديسمبر ٢٠٢٦ (مراجعة جيميناي): المستخدم كان لازم يطرح بإيده عشان يتأكد إن القيد متوازن.
it('تاب القيود: سطر «الفرق» تحت الإجمالي — «مطابق» لما يكون صفر، وأحمر لما يبقى فيه فرق', { timeout: 20000 }, async () => {
  await openInvoice(page());
  const tab = [...host.querySelectorAll('[role="tab"]')].find(b => b.textContent === 'القيود') as HTMLButtonElement;
  await act(async () => { tab.click(); await new Promise(r => setTimeout(r, 20)); });
  const balanced = host.querySelector('tr.journal-difference')!;
  expect(balanced).not.toBeNull();
  expect(balanced.textContent).toContain('الفرق');
  expect(balanced.textContent).toContain('مطابق');
  expect(balanced.hasAttribute('data-balanced')).toBe(true);
  act(() => root.unmount()); host.remove(); vi.resetModules();
  // قيد مش متوازن فعليًا: ٤٠ مدين مقابل ٣٩ دائن.
  const original = ledger.entries[1]!.lines[1]!.credit;
  ledger.entries[1]!.lines[1]!.credit = 3900;
  try {
    await openInvoice(page());
    const tab2 = [...host.querySelectorAll('[role="tab"]')].find(b => b.textContent === 'القيود') as HTMLButtonElement;
    await act(async () => { tab2.click(); await new Promise(r => setTimeout(r, 20)); });
    const row = host.querySelector('tr.journal-difference')!;
    expect(row.hasAttribute('data-balanced')).toBe(false);
    expect(row.textContent).toContain('مدين زيادة');
    expect(row.textContent).toContain('1.00 USD');
  } finally { ledger.entries[1]!.lines[1]!.credit = original; }
});

it('الفاتورة: تاريخ الاستحقاق اللي عدّى بيظهر تنبيه بالمتبقي', { timeout: 20000 }, async () => {
  await openInvoice(page({ invoice: { ...page().invoice, due_date: '2020-01-05' }, balances: null }));
  const due = [...host.querySelectorAll('.wahy-form-notice')].find(n => n.textContent?.includes('عدّى'))!;
  expect(due).toBeTruthy(); expect(due.getAttribute('data-tone')).toBe('warning'); expect(due.textContent).toContain('40.00 USD');
});

it('تاب القيود: بنود اليومية بالحساب والمدين والدائن لكل قيد، وإجمالي متوازن', { timeout: 20000 }, async () => {
  await openInvoice(page());
  const tab = [...host.querySelectorAll('[role="tab"]')].find(b => b.textContent === 'القيود') as HTMLButtonElement;
  await act(async () => { tab.click(); await new Promise(r => setTimeout(r, 20)); });
  const table = host.querySelector('table.journal-items')!;
  expect([...table.querySelectorAll('thead th')].map(t => t.textContent)).toEqual(['الحساب', 'البيان', 'مدين', 'دائن']);
  const groups = table.querySelectorAll('tbody.journal-entry');
  expect(groups).toHaveLength(2);
  expect(groups[0]!.querySelector('.journal-entry-head')?.textContent).toContain('دفعة');
  expect(groups[1]!.querySelector('.journal-entry-head')?.textContent).toContain('فاتورة');
  const first = groups[1]!.querySelectorAll('tr')[1]!.querySelectorAll('td');
  expect(first[0]!.textContent).toContain('1040'); expect(first[0]!.textContent).toContain('مدينو الرسوم');
  expect(first[2]!.textContent).toBe('40.00 USD'); expect(first[3]!.hasAttribute('data-zero')).toBe(true);
  const foot = table.querySelectorAll('tfoot td');
  expect(foot[0]!.textContent).toBe('55.00 USD'); expect(foot[1]!.textContent).toBe('55.00 USD');
});

it('CSS: السكرول على الصفحة، والساتر عمود بكامل الارتفاع وبيسكرول لوحده، ومفيش فراغ تحت', () => {
  const css = readFileSync(new NodeURL('../form/form.css', import.meta.url), 'utf8');
  const desktop = css.slice(css.indexOf('@media (min-width: 768px)'));
  // مساحة .content تحت الفورم بتتشال بإطار الصفحة اللازق (data-chrome) — القاعدة بقت في styles.css.
  expect(css).not.toMatch(/\.content:has\(/);
  const stylesCss = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8');
  expect(stylesCss).toMatch(/@media \(min-width: 768px\) \{ \.content\[data-chrome="flush"\] \{ padding-block-end: 0; \} \}/);
  expect(desktop).toMatch(/\.wahy-form-view\[data-record\] \{ block-size: calc\(100dvh - var\(--shell-bar-h, 46px\) - var\(--cp-h, 0px\)\);[^}]*overflow-y: auto/);
  // مواصفة أحمد 7 ديسمبر 2026 (السكرول المزدوج): العمود مش حاوية تمرير (clip)، والورقة وحدها هي اللي بتتمرر،
  // والشاتر بيسكرول جوه نفسه. الشرط القديم كان بيدور على `overflow-y: auto` على العمود — ده اللي كان بيعمل سكرولين.
  expect(css).toMatch(/\.wahy-form-layout\[data-has-aside=true\] > \.wahy-form-main \{ min-block-size: 0; overflow: clip; \}/);
  expect(css).toMatch(/\.wahy-form-layout\[data-has-aside=true\] > \.wahy-form-main > \.wahy-form-sheet-background \{ min-block-size: 0; overflow-y: auto;/);
  expect(css).toMatch(/\.wahy-form-layout\[data-has-aside=true\] > \.wahy-form-main > \.wahy-form-statusbar-slot \{ position: relative; inset-block-start: auto; \}/);
  expect(css).toMatch(/\.wahy-form-layout\[data-has-aside=true\] \{ column-gap: 0; \}/);
  expect(css).toMatch(/\.wahy-form-view\[data-record\] \.wahy-form-aside \{ display: flex; flex-direction: column; min-block-size: 0; overflow-y: auto;/);  expect(css).not.toMatch(/padding: 12px var\(--wahy-form-padding-inline\) 96px/);
  // قرار 7 ديسمبر 2026: الهامش 10px بقى على التنبيهات نفسها مش على الحاوية — السلوط الفاضي (FormViewLayout
  // بيرسمه دايمًا) كان بيحجز 10px من غير محتوى.
  expect(css).toMatch(/\.wahy-form-notices-slot \{ max-inline-size: var\(--wahy-form-sheet-max-width\); margin: 0 auto; \}/);
  expect(css).toMatch(/\.wahy-form-notices-slot:not\(:empty\) \{ margin-block-end: 10px; \}/);
  expect(css).toMatch(/\.wahy-form-notices \{ display: grid; gap: 6px; \}/);
  // شيت إجراءات الموبايل الثابت لسه ليه مساحته.
  expect(css.slice(css.indexOf('@media (max-width: 475px)'))).toMatch(/padding-block-end: 96px/);
});
