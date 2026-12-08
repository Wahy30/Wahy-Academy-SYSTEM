// عيب تنقّل 8 ديسمبر 2026: صفوف الدفعات والإشعارات الدائنة على صفحة الفاتورة بتفتح سجلها لما تتضغط.
// السجل بيقرا المسارين اللي كانوا موجودين على الخادم من غير واجهة: تخصيصات الدفعة وقراءة الإشعار الدائن.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

const renderBlob = vi.hoisted(() => vi.fn(async () => new Blob(['png'], { type: 'image/png' }) as Blob | null));
vi.mock('../../modules/billing/ui/invoice/invoice-render', () => ({ renderInvoiceBlob: renderBlob }));

const ID = '01JABCDEFGHJKMNPQRSTVW1234', FAM = '01JFAMABCDEFGHJKMNPQRSTVWX';
const PAY = '01JPAY00000000000000000001', NOTE = '01JNOTE0000000000000000001';
let host: HTMLDivElement, root: Root;
afterEach(() => { act(() => root?.unmount()); host?.remove(); vi.unstubAllGlobals(); vi.resetModules(); renderBlob.mockReset(); renderBlob.mockImplementation(async () => new Blob(['png'], { type: 'image/png' })); });

const page = {
  invoice: { id: ID, family_id: FAM, period_start: '2026-11-01', period_end: '2026-12-01', due_date: '2026-11-05', currency: 'USD', subtotal: 900, discount_total: 0, total: 900, status: 'partial', document: 'issued', settlement: 'partially_settled' },
  reference: 'INV/2026/00161', family_name: 'أسرة محمد', paid_amount: 400, credit_applied: 0, credit_note_reduction: 0, remaining: 500,
  lines: [{ subscription_id: 'S1', amount: 900, discount_amount: 0, child_name: 'يوسف', package_key: 'm30_w2' }],
  actions: { record_payment: { visible: true, allowed: true }, preview: { visible: true, allowed: true }, note: { visible: true, allowed: true }, ledger: { visible: true, allowed: true } },
  balances: { currency: 'USD', balance: null, reserved: null, available: null, max_apply: null },
  payments: [{ id: PAY, reference: 'PAY/2026/00089', paid_at: '2026-11-10T10:00:00.000Z', created_at: '2026-11-10T10:00:00.000Z', amount: 400, currency: 'USD', reversed: false }],
  credit_notes: [{ id: NOTE, reference: 'CN/2026/00007', amount: 100, currency: 'USD', status: 'confirmed', debt_reduction: 60, credit_amount: 40, created_by: 'user:fictional-other' }],
  chatter: [], notes: [],
};
const allocations = {
  payment: { id: PAY, family_id: FAM, amount: 400, currency: 'USD', paid_at: '2026-11-10T10:00:00.000Z', kind: 'payment', reversed: false, refunded: 0 },
  allocations: [{ id: 'A1', invoice_id: ID, amount: 400, invoice_reference: 'INV/2026/00161', invoice_status: 'partial', invoice_balance: 500 }],
};
const note = { id: NOTE, invoice_id: ID, amount: 100, currency: 'USD', reason_code: 'service_cancelled', created_at: '2026-11-12T09:00:00.000Z', created_by: 'user:fictional-other', status: 'confirmed', version: 1, debt_reduction: 60, credit_amount: 40, journal_id: 'J1' };

const calls: string[] = [];
async function open() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const u = String(url);
    calls.push(u);
    const body = u.includes('/allocations') ? allocations : u.includes('/billing/credit-notes/') ? note : page;
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  HTMLDialogElement.prototype.showModal ||= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close ||= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  const { InvoicePageScreen } = await import('../../modules/billing/ui/invoice/InvoicePageScreen');
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => { root.render(<InvoicePageScreen me={{ user: { role: 'admin' }, permissions: ['billing.read', 'billing.recordPayment', 'chatter.read', 'chatter.post', 'billing.notes'] } as never} id={ID} onClose={() => {}} onRecordPayment={() => {}} />); });
  await act(async () => { await new Promise(r => setTimeout(r, 20)); });
}
const tab = async (text: string) => {
  const el = [...host.querySelectorAll('button,[role="tab"]')].find(b => (b.textContent ?? '').trim().startsWith(text));
  expect(el, 'تاب ' + text).toBeDefined();
  await act(async () => { (el as HTMLElement).click(); });
};
const rows = () => [...host.querySelectorAll('tr.lv-clickable')] as HTMLElement[];

it('ضغط صف الدفعة بيفتح تخصيصاتها من مسار الخادم', { timeout: 20000 }, async () => {
  await open();
  await tab('الدفعات');
  const r = rows();
  expect(r, 'صف الدفعة قابل للضغط').toHaveLength(1);
  expect(host.textContent).not.toContain('الفواتير اللي اتخصمت منها');
  await act(async () => { r[0]!.click(); });
  await act(async () => { await new Promise(res => setTimeout(res, 20)); });
  expect(calls.some(u => u.includes('/billing/payments/' + PAY + '/allocations'))).toBe(true);
  expect(host.textContent).toContain('سجل الدفعة');
  expect(host.textContent).toContain('PAY/2026/00089');
  expect(host.textContent).toContain('الفواتير اللي اتخصمت منها');
  expect(host.textContent).toContain('INV/2026/00161');
  expect(host.textContent).toContain('4.00 USD');
  // الضغط تاني بيقفل السجل
  await act(async () => { rows()[0]!.click(); });
  await act(async () => { await new Promise(res => setTimeout(res, 20)); });
  expect(host.textContent).not.toContain('الفواتير اللي اتخصمت منها');
});

it('ضغط صف الإشعار الدائن بيفتح سجل الإشعار من مساره', { timeout: 20000 }, async () => {
  await open();
  await tab('الإشعارات الدائنة');
  const r = rows();
  expect(r, 'صف الإشعار قابل للضغط').toHaveLength(1);
  await act(async () => { r[0]!.click(); });
  await act(async () => { await new Promise(res => setTimeout(res, 20)); });
  expect(calls.some(u => u.includes('/billing/credit-notes/' + NOTE))).toBe(true);
  expect(host.querySelector('[aria-label="سجل الإشعار الدائن"]'), 'سجل الإشعار مفتوح').not.toBeNull();
  expect(host.textContent).toContain('CN/2026/00007');
  expect(host.textContent).toContain('مؤكد');
  expect(host.textContent).toContain('service_cancelled');
  expect(host.textContent).toContain('اتخصم من المستحق');
});

it('مسار الدفعة اللي بيرجع خطأ بيتقال للمستخدم مع إعادة المحاولة', { timeout: 20000 }, async () => {
  await open();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => String(url).includes('/allocations')
    ? new Response(JSON.stringify({ error: { code: 'not_found', message: 'payment unavailable' } }), { status: 404, headers: { 'content-type': 'application/json' } })
    : new Response(JSON.stringify(page), { status: 200, headers: { 'content-type': 'application/json' } })));
  await tab('الدفعات');
  await act(async () => { rows()[0]!.click(); });
  await act(async () => { await new Promise(res => setTimeout(res, 20)); });
  expect(host.textContent).toContain('سجل الدفعة');
  expect(host.querySelector('.billing-detail [role="alert"]')).not.toBeNull();
});
