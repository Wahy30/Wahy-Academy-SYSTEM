// هارنس الليست (طلب المنسق 7 ديسمبر 2026): ترتيب أعمدة قايمة الفواتير محروس بتست مش بقراءة المصفوفة.
// القاعدة: «حالة المستند» و«حالة التسوية» بعد «قيمة الفاتورة» مباشرة، والعمود الأخير «رصيد مطبّق».
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

const ID = '01JABCDEFGHJKMNPQRSTVW1234', FAM = '01JFAMABCDEFGHJKMNPQRSTVWX';
let host: HTMLDivElement, root: Root;
afterEach(() => { act(() => root?.unmount()); host?.remove(); vi.unstubAllGlobals(); vi.resetModules(); });

const row = { id: ID, family_id: FAM, family_name: 'أسرة محمد', reference: 'INV/2026/00161', period_start: '2026-11-01', period_end: '2026-12-01', due_date: '2026-11-05', invoice_date: '2026-12-07', currency: 'USD', subtotal: 1000, discount_total: 0, total: 1000, status: 'partial', document: 'issued', settlement: 'partially_settled', paid_amount: 0, credit_applied: 0, credit_note_reduction: 0, remaining: 1000 };

it('ترتيب الأعمدة: الحالة بعد «قيمة الفاتورة» مباشرة، والعمود الأخير «رصيد مطبّق»', { timeout: 20000 }, async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ rows: [row], next_cursor: null, total: 1 }), { status: 200, headers: { 'content-type': 'application/json' } })));
  const [{ InvoiceList, useInvoiceListState }, { createElement }] = await Promise.all([
    import('../../modules/billing/ui/InvoiceList'),
    import('react'),
  ]);
  function Harness() {
    const state = useInvoiceListState();
    return createElement(InvoiceList, {
      state, me: { user: { role: 'admin' }, permissions: ['billing.read', 'billing.recordPayment'] } as never,
      revision: 0, name: () => 'أسرة محمد',
      onOpenInvoice: () => {}, onEditDraft: () => {}, onRecordPayment: () => {}, onNewPayment: () => {}, onReturnToDraft: () => {},
    });
  }
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => { root.render(createElement(Harness)); });
  await act(async () => { await new Promise(r => setTimeout(r, 60)); });
  const labels = [...host.querySelectorAll('thead th')].map(t => t.textContent?.trim() ?? '');
  const at = labels.indexOf('قيمة الفاتورة');
  expect(at).toBeGreaterThan(-1);
  expect(labels.slice(at, at + 3)).toEqual(['قيمة الفاتورة', 'حالة المستند', 'حالة التسوية']);
  expect(labels.at(-1)).toBe('رصيد مطبّق');
});
