// صفحة الفاتورة (التصميم المقفول #18): الشارات والأرقام والأهلية كلها من قراءة واحدة، والفعل غير المؤهل معطّل بسبب.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

const ID = '01JABCDEFGHJKMNPQRSTVW1234', FAM = '01JFAMABCDEFGHJKMNPQRSTVWX';
let host: HTMLDivElement, root: Root;
afterEach(() => { act(() => root?.unmount()); host?.remove(); vi.unstubAllGlobals(); vi.resetModules(); });

const issued = (over: Record<string, unknown> = {}) => ({
  invoice: { id: ID, family_id: FAM, period_start: '2026-11-01', period_end: '2026-12-01', due_date: '2026-11-05', currency: 'USD', subtotal: 1000, discount_total: 100, total: 900, status: 'partial' },
  reference: 'INV/2026/00161', family_name: 'أسرة محمد', paid_amount: 400, credit_applied: 0, credit_note_reduction: 0, remaining: 500,
  lines: [{ subscription_id: 'S1', amount: 1000, discount_amount: 100, child_name: 'يوسف', package_key: 'm30_w2' }],
  actions: { record_payment: { visible: true, allowed: true }, preview: { visible: true, allowed: true }, return_to_draft: { visible: true, allowed: false, reason: 'الفاتورة عليها دفعة مسجلة.' }, note: { visible: true, allowed: true }, ledger: { visible: true, allowed: true } },
  balances: { currency: 'USD', balance: null, reserved: null, available: null, max_apply: null },
  payments: [{ id: 'P1', reference: 'PAY/2026/00089', paid_at: '2026-11-10T10:00:00.000Z', amount: 400, currency: 'USD', reversed: false }],
  credit_notes: [], chatter: [{ kind: 'note', id: 'N1', at: '2026-11-12T09:00:00.000Z', body: 'ملاحظة داخلية' }], notes: [],
  ...over,
});
async function open(page: unknown) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(page), { status: 200, headers: { 'content-type': 'application/json' } })));
  HTMLDialogElement.prototype.showModal ||= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close ||= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  const { InvoicePageScreen } = await import('../../modules/billing/ui/invoice/InvoicePageScreen');
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => { root.render(<InvoicePageScreen me={{ user: { role: 'admin' }, permissions: ['billing.read', 'billing.recordPayment'] } as never} id={ID} onClose={() => {}} onRecordPayment={() => {}} />); });
  await act(async () => { await new Promise(r => setTimeout(r, 20)); });
}
const button = (t: string) => [...host.querySelectorAll('button')].find(b => b.textContent === t) as HTMLButtonElement | undefined;

it('فاتورة صادرة: شارة «صادرة» وشارة السداد من نفس القوايم، والأرقام والمتبقي معروضة', { timeout: 20000 }, async () => {
  await open(issued());
  expect(host.textContent).toContain('صادرة');
  expect(host.textContent).toContain('مسددة جزئيًا');
  expect(host.textContent).toContain('INV/2026/00161');
  expect(host.textContent).toContain('المتبقي للتحصيل');
  expect(host.textContent).toContain('5.00 USD');
  expect(host.textContent).toContain('يوسف');
  expect(host.textContent).toContain('الرصيد غير متاح حاليًا.');
  expect(host.textContent).toContain('ملاحظة داخلية');
});

it('الفعل المصرّح به غير المؤهل يظهر معطّل بسبب عربي، وغير المصرّح به مخفي', { timeout: 20000 }, async () => {
  await open(issued());
  const ret = button('إرجاع لمسودة')!;
  expect(ret).toBeDefined(); expect(ret.disabled).toBe(true); expect(ret.title).toBe('الفاتورة عليها دفعة مسجلة.');
  expect(button('تسجيل دفعة')?.disabled).toBe(false);
  expect(button('إلغاء المسودة')).toBeUndefined();
  expect(button('إصدار الفاتورة')).toBeUndefined();
});

it('مسودة: شارة «مسودة»، مفيش سداد ولا أزرار فلوس، وأزرار المسودة ظاهرة', { timeout: 20000 }, async () => {
  await open({ draft: { id: 'D1', family_id: FAM, reference: null, period_start: '2026-11-01', period_end: '2026-12-01', due_date: '2026-11-05', currency: 'USD', subtotal: 1000, discount_total: 0, total: 1000, status: 'draft', family_name: 'أسرة محمد', lines: [], returned: false },
    actions: { edit_draft: { visible: true, allowed: true }, confirm_draft: { visible: true, allowed: true }, cancel_draft: { visible: true, allowed: true }, note: { visible: false } },
    balances: null, payments: null, credit_notes: null, chatter: [], notes: [] });
  expect(host.textContent).toContain('مسودة');
  expect(host.textContent).not.toContain('مسددة');
  expect(button('إصدار الفاتورة')?.disabled).toBe(false);
  expect(button('تسجيل دفعة')).toBeUndefined();
  expect(host.textContent).toContain('دي مسودة ولسه ما اتصدرتش.');
});
