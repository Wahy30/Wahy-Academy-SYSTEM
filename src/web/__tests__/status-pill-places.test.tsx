// قرار أحمد 7 ديسمبر 2026: «طالما عملنا كومبوننت معيّن يبقى أي صفحة تستخدمه» — الحالة بتترسم بـStatusPill
// في أماكنها: كانبان القايمة، سطر شارات صفحة الفاتورة، وعمود الحالة في كشف الأسرة. (شريط الحالة خرج بقرار أحمد 7 ديسمبر.)
// الملف ده بيرندر الأماكن اللي بتترندر لوحدها (الكانبان، شريط الحالة، الكشف)؛ سطر شارات صفحة الفاتورة
// متغطي في invoice-page-screen.test.tsx (نفس الرندر، شارة .status-pill جوه .invoice-badges).
import { act, createElement, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

const ID = '01JABCDEFGHJKMNPQRSTVW1234', FAM = '01JFAMABCDEFGHJKMNPQRSTVWX';
let host: HTMLDivElement, root: Root;
afterEach(() => { act(() => root?.unmount()); host?.remove(); vi.unstubAllGlobals(); vi.resetModules(); });
const me = { user: { role: 'admin' }, permissions: ['billing.read', 'billing.recordPayment'] } as never;
const row = { id: ID, family_id: FAM, family_name: 'أسرة محمد', reference: 'INV/2026/00161', period_start: '2026-11-01', period_end: '2026-12-01', due_date: '2026-11-05', invoice_date: '2026-12-07', currency: 'USD', subtotal: 1000, discount_total: 0, total: 1000, status: 'partial', document: 'issued', settlement: 'partially_settled', paid_amount: 400, credit_applied: 0, credit_note_reduction: 0, remaining: 600 };

const mount = async (node: Parameters<typeof createRoot>[0] extends never ? never : ReturnType<typeof createElement>) => {
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => { root.render(node); });
  await act(async () => { await new Promise(r => setTimeout(r, 80)); });
};

it('الكانبان: شارة الحالة مكوّن StatusPill بدرجة التسوية المشتركة', { timeout: 20000 }, async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ rows: [row], next_cursor: null, total: 1 }), { status: 200, headers: { 'content-type': 'application/json' } })));
  const { InvoiceList, useInvoiceListState } = await import('../../modules/billing/ui/InvoiceList');
  function Harness() {
    const state = useInvoiceListState();
    useEffect(() => { state.setViewOverride('kanban'); }, [state]);
    return createElement(InvoiceList, {
      state, me, revision: 0, name: () => 'أسرة محمد',
      onOpenInvoice: () => {}, onEditDraft: () => {}, onRecordPayment: () => {}, onNewPayment: () => {}, onReturnToDraft: () => {},
    });
  }
  await mount(createElement(Harness));
  const pill = host.querySelector('.status-pill[data-family="settlement"][data-tone="success-soft"]');
  expect(pill).not.toBeNull();
  expect(pill?.textContent).toBe('مسوّاة جزئيًا');
});

it('شريط الحالة: مفيش شارة تسوية خالص (قرار أحمد 7 ديسمبر) — الشرائح للمستند بس', { timeout: 20000 }, async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const [{ InvoiceStatusBar }] = await Promise.all([import('../../modules/billing/ui/invoice/InvoiceStatusBar')]);
  await mount(createElement(InvoiceStatusBar, { document: 'issued', settlement: 'partially_settled' }));
  // الشريط المايل على الفاتورة بيقول التسوية، فالشريط العلوي مبيكرّرهاش ومبيسيبش خانة فاضية.
  expect(host.querySelector('.wahy-form-status-badge')).toBeNull();
  expect([...host.querySelectorAll('.wahy-form-state')].map(s => s.textContent)).toEqual(['مسودة', 'صادرة']);
});

it('كشف الأسرة: عمود الحالة بيترسم بـStatusPill مش نص عريان', { timeout: 20000 }, async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const statement = {
    family: { id: FAM, name: 'أسرة محمد', state: 'active' },
    invoices: [{ id: ID, reference: 'INV/2026/00161', period_start: '2026-11-01', period_end: '2026-12-01', due_date: '2026-11-05', posted_on: '2026-11-01', currency: 'USD', total: 1000, status: 'partial', cash: 400, credit: 0, allocated: 400, remaining: 600 }],
    payments: [], credit_notes: [], refunds: [], reversals: [],
    totals: [{ currency: 'USD', invoiced: 1000, paid: 400, credited: 0, remaining: 600, refunds: 0, reversals: 0, over_allocated: 0 }],
    truncated: false,
  };
  vi.stubGlobal('fetch', vi.fn(async (u: string) => new Response(JSON.stringify(String(u).includes('/statement') ? statement : {}), { status: 200, headers: { 'content-type': 'application/json' } })));
  const { FamilyStatement } = await import('../../modules/billing/ui/FamilyStatement');
  await mount(createElement(FamilyStatement, { me, familyId: FAM }));
  const pill = [...host.querySelectorAll('.status-pill')].find(p => p.textContent === 'مسوّاة جزئيًا');
  expect(pill).toBeTruthy();
  expect(pill?.getAttribute('data-tone')).toBe('success-soft');
});
