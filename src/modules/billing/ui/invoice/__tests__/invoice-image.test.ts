import { expect, it } from 'vitest';
import { buildInvoiceImageModel, invoiceFileName } from '../invoice-image';
import type { Facts, FamilyData } from '../types';

const facts = { family_id: 'F', period_start: '2026-12-01', period_end: '2027-01-01', due_date: '2026-12-09', currency: 'USD', subtotal: 10000, discount_mode: 'bps', discount_value: 1000, invoice_discount: 1000, discount_total: 1000, total: 9000, cap_bps: 1000,
  lines: [{ subscription_id: 'S1', currency: 'USD', amount: 5000, discount_mode: 'amount', discount_value: 0, line_discount: 0, invoice_discount: 500 }, { subscription_id: 'S2', currency: 'USD', amount: 5000, discount_mode: 'amount', discount_value: 0, line_discount: 0, invoice_discount: 500 }] } as unknown as Facts;
const data: FamilyData = { family: { id: 'FAM01ABCDEFGHJKMNPQRSTVWXYZ', name: 'أسرة محمد' }, limitReached: false, subscriptions: [
  { id: 'S1', childName: 'يوسف', packageName: 'قرآن', currency: 'USD', agreedAmount: 5000, start: '2026-12-01', end: null }, { id: 'S2', childName: 'مريم', packageName: 'عربي', currency: 'USD', agreedAmount: 5000, start: '2026-12-01', end: null }] };

it('builds the image model from stored facts only, with names and no full ids', () => {
  const m = buildInvoiceImageModel(facts, data, '01JABCDEFGHJKMNPQRSTVW1234');
  expect(m.totals.map(t => t.value)).toEqual(['100.00 USD', '−10.00 USD', '90.00 USD']);
  expect(m.lines.map(l => l.value)).toEqual(['45.00 USD', '45.00 USD']);
  expect(m.lines[0]).toMatchObject({ label: 'يوسف', sub: 'قرآن' });
  expect(JSON.stringify(m)).not.toContain('01JABCDEFGHJKMNPQRSTVW1234');
  expect(m.footer).toEqual(['شكرًا لثقتكم بأكاديمية وحي']);
});
it('adds footer contact and payment text only when set, and names the file without names or amounts', () => {
  const m = buildInvoiceImageModel(facts, data, '01JABCDEFGHJKMNPQRSTVW1234', { contact: ' 0100 ', payment: '' });
  expect(m.footer).toEqual(['شكرًا لثقتكم بأكاديمية وحي', '0100']);
  expect(invoiceFileName('01JABCDEFGHJKMNPQRSTVW1234')).toBe('Wahy_INV-VW1234.png');
});
