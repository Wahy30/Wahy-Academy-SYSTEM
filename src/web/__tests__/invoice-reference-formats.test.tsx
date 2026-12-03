// 0140 (بند حاجز، رِلي المنسق 11:07 م): الواجهة بتقبل الشكلين مع بعض — القديم INV-XXXXXXXX (الفواتير المرقّمة قبل الميجريشن)
// والجديد INV/YYYY/NNNNN — عشان مفيش لحظة يكون فيها الشكل الجديد شغال والواجهة مش قابلاه، والفواتير القديمة تفضل تتعرض.
import { afterEach, expect, it, vi } from 'vitest';
import { validInvoiceReference, invoiceDocument, invoiceDrafts } from '../../modules/billing/ui/client';
import type { Me } from '../api';

const me = { user: { id: '01JUSERABCDEFGHJKMNPQRSTVW', name: 'n', username: 'n', role: 'owner', totp_enabled: true, mfa_required: false }, permissions: ['billing.read', 'billing.recordPayment'] } as unknown as Me;
const ID = '01JABCDEFGHJKMNPQRSTVW1234', FAM = '01JFAMABCDEFGHJKMNPQRSTVWX';
const doc = (reference: string) => ({ invoice: { id: ID, family_id: FAM, period_start: '2026-11-01', period_end: '2026-12-01', due_date: '2026-11-05', currency: 'USD', subtotal: 1000, discount_total: 0, total: 1000, status: 'open' }, reference, family_name: null, paid_amount: 0, credit_applied: 0, credit_note_reduction: 0, remaining: 1000, lines: [{ subscription_id: 's1', amount: 1000, discount_amount: 0, child_name: null, package_key: null }] });
const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
afterEach(() => vi.restoreAllMocks());

it('validator accepts both the old and the new format, and nothing else', () => {
  expect(validInvoiceReference('INV-00000135')).toBe(true);
  expect(validInvoiceReference('INV/2026/00001')).toBe(true);
  expect(validInvoiceReference('INV/2026/00148')).toBe(true);
  expect(validInvoiceReference('INV-0000013')).toBe(false);
  expect(validInvoiceReference('INV/2026/0001')).toBe(false);
  expect(validInvoiceReference('RINV/2026/00001')).toBe(false);
  expect(validInvoiceReference('INV/2026-00001')).toBe(false);
  expect(validInvoiceReference('')).toBe(false);
});

it('invoiceDocument returns an invoice carrying the new-format reference', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => reply(doc('INV/2026/00148'))));
  const d = await invoiceDocument(me, ID, new AbortController().signal);
  expect('invoice' in d && d.invoice.id).toBe(ID);
});

it('invoiceDocument still returns an invoice carrying the old-format reference', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => reply(doc('INV-00000135'))));
  const d = await invoiceDocument(me, ID, new AbortController().signal);
  expect('invoice' in d && d.invoice.id).toBe(ID);
});

it('invoiceDocument rejects a reference in neither format', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => reply(doc('INV/20-26/0001'))));
  await expect(invoiceDocument(me, ID, new AbortController().signal)).rejects.toThrow();
});

it('invoiceDrafts keeps old- and new-format references and drops malformed ones', async () => {
  const row = (id: string, reference: string) => ({ id, family_id: FAM, due_date: '2026-11-05', currency: 'USD', total: 1000, reference, returned: false });
  vi.stubGlobal('fetch', vi.fn(async () => reply({ rows: [row(ID, 'INV-00000135'), row('01JABCDEFGHJKMNPQRSTVW1235', 'INV/2026/00148'), row('01JABCDEFGHJKMNPQRSTVW1236', 'junk')] })));
  const rows = await invoiceDrafts(me, new AbortController().signal);
  expect(rows.map(r => r.reference)).toEqual(['INV-00000135', 'INV/2026/00148', null]);
});
