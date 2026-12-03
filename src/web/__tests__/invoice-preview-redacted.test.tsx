import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { InvoicePreview } from '../../modules/billing/ui/invoice/InvoicePreview';
import type { Facts, FamilyData } from '../../modules/billing/ui/invoice/types';

// م192 follow-up: معاينة الإصدار في الصفحة نفسها كانت بتعرض '[REDACTED]' خام ومن غير عزل اتجاه.
const facts = { family_id: 'F1', currency: 'USD', period_start: '2026-12-01', period_end: '2027-01-01', due_date: '2026-12-09', subtotal: 5000, discount_total: 0, total: 5000, lines: [{ subscription_id: 'S1', amount: 5000, line_discount: 0, invoice_discount: 0 }] } as unknown as Facts;
const data = { family: { id: 'F1', name: '[REDACTED]' }, limitReached: false, subscriptions: [{ id: 'S1', childName: '[REDACTED]', packageName: 'قرآن', currency: 'USD', agreedAmount: 5000, start: '2026-12-01', end: null }] } as unknown as FamilyData;

it('InvoicePreview shows the Arabic erasure label for erased family and child names', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
  try {
    await act(async () => root.render(<InvoicePreview facts={facts} data={data} edits={{}} />));
    expect(host.textContent).not.toContain('[REDACTED]');
    expect(host.textContent).toContain('مخفي بطلب صاحبه');
  } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});
