import { expect, it } from 'vitest';
import { buildFooter, buildInvoiceImageModel, invoiceFileName, packageLabel, type AcademyInfo } from '../../modules/billing/ui/invoice/invoice-image';
import type { Facts, FamilyData } from '../../modules/billing/ui/invoice/types';

const facts = { family_id: 'FAM01ABCDEFGHJKMNPQRSTVWXYZ', period_start: '2026-12-01', period_end: '2027-01-01', due_date: '2026-12-09', currency: 'USD', subtotal: 10000, discount_mode: 'bps', discount_value: 1000, invoice_discount: 1000, discount_total: 1000, total: 9000, cap_bps: 1000,
  lines: [{ subscription_id: 'S1', currency: 'USD', amount: 5000, discount_mode: 'amount', discount_value: 0, line_discount: 0, invoice_discount: 500 }, { subscription_id: 'S2', currency: 'USD', amount: 5000, discount_mode: 'amount', discount_value: 0, line_discount: 0, invoice_discount: 500 }] } as unknown as Facts;
const academy: AcademyInfo = { name: 'أكاديمية تجريبية', name_en: 'Test Academy', logo_url: '/logo.png', whatsapp: '+20 100 000 0000', email: 'a@test.example', website: 'www.test.example', address: '', payment_details: '', invoice_notes: '', logo_has_name: false };
const data: FamilyData = { family: { id: 'FAM01ABCDEFGHJKMNPQRSTVWXYZ', name: 'أسرة محمد' }, limitReached: false, subscriptions: [
  { id: 'S1', childName: 'يوسف', packageName: 'قرآن', currency: 'USD', agreedAmount: 5000, start: '2026-12-01', end: null }, { id: 'S2', childName: 'مريم', packageName: 'عربي', currency: 'USD', agreedAmount: 5000, start: '2026-12-01', end: null }] };

it('builds the image model from stored facts only, with names and no full ids', () => {
  const m = buildInvoiceImageModel(facts, data, '01JABCDEFGHJKMNPQRSTVW1234', { lang: 'ar' });
  expect(m.totals.map(t => t.value)).toEqual(['100.00 USD', '−10.00 USD', '90.00 USD']);
  expect(m.lines.map(l => l.value)).toEqual(['45.00 USD', '45.00 USD']);
  expect(m.lines[0]).toMatchObject({ label: 'يوسف', sub: 'قرآن' });
  expect(JSON.stringify(m)).not.toContain('01JABCDEFGHJKMNPQRSTVW1234');
  expect(m.footer.map(f => f.text)).toEqual(['هذه فاتورة اشتراك وليست إيصال سداد', 'شكرًا لثقتكم']);
});
it('English is the default language; Arabic is the second copy with the same numbers', () => {
  const id = '01JABCDEFGHJKMNPQRSTVW1234', en = buildInvoiceImageModel(facts, data, id, { academy }), ar = buildInvoiceImageModel(facts, data, id, { lang: 'ar', academy });
  expect(en.lang).toBe('en'); expect(en.title).toBe('Subscription Invoice'); expect(en.academy).toBe('Test Academy'); expect(en.period).toBe('01/12/2026 – 31/12/2026');
  expect(ar.title).toBe('فاتورة اشتراك'); expect(ar.academy).toBe('أكاديمية تجريبية'); expect(ar.period).toBe('من 01/12/2026 إلى 31/12/2026');
  expect(en.totals.map(t => t.value)).toEqual(ar.totals.map(t => t.value)); expect(en.totals.map(t => t.label)).toEqual(['Subtotal', 'Total discounts', 'Invoice total after discount']);
  expect(packageLabel('m30_w2', 'en', {})).toBe('30 min × 2 per week'); expect(packageLabel('x', 'en', {})).toBeUndefined();
  expect(invoiceFileName(id)).toBe('Wahy_INV-STVW1234-EN.png'); expect(invoiceFileName(id, 'pdf', 'ar')).toBe('Wahy_INV-STVW1234-AR.pdf');
});
it('footer rows come only from academy settings; empty fields never appear and nothing is hardcoded', () => {
  const rows = buildFooter(academy, 'en');
  expect(rows.filter(r => r.icon).map(r => r.icon)).toEqual(['whatsapp', 'email', 'web']);
  expect(rows.some(r => r.text.includes('+20 100 000 0000'))).toBe(true);
  const bare = buildFooter({ ...academy, whatsapp: '', email: '  ', website: '' }, 'ar');
  expect(bare.filter(r => r.icon)).toEqual([]); expect(bare.map(r => r.text)).toEqual(['هذه فاتورة اشتراك وليست إيصال سداد', 'شكرًا لثقتكم بأكاديمية تجريبية']);
  const full = buildFooter({ ...academy, address: 'Cairo', payment_details: 'Bank X\n\n IBAN 1 ', invoice_notes: 'Pay on time' }, 'en').map(r => r.text);
  expect(full).toEqual(expect.arrayContaining(['Pay on time', 'Payment details', 'Bank X', 'IBAN 1', 'Cairo']));
  expect(buildFooter({ ...academy, payment_details: '' }, 'en').some(r => r.text === 'Payment details')).toBe(false);
  expect(JSON.stringify(buildInvoiceImageModel(facts, data, '01JABCDEFGHJKMNPQRSTVW1234').footer)).not.toMatch(/wahy|@|\+20/i);
});
it('hides the discount parts when there is no discount', () => {
  const f = { ...facts, subtotal: 10000, total: 10000, discount_total: 0, invoice_discount: 0, lines: facts.lines.map(l => ({ ...l, invoice_discount: 0 })) } as unknown as Facts;
  const m = buildInvoiceImageModel(f, data, '01JABCDEFGHJKMNPQRSTVW1234');
  expect(m.totals.map(t => t.label)).toEqual(['Invoice total']); expect(m.lines.every(l => l.discount === undefined)).toBe(true);
});
it('issue date comes from the stored id time in Cairo, never today, and is unavailable for a malformed id', () => {
  // 2026-12-02T22:30:00Z = 03/12/2026 بتوقيت القاهرة (بعد منتصف الليل)
  const B = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; let ms = Date.parse('2026-12-02T22:30:00Z'), t = ''; for (let i = 0; i < 10; i++) { t = B[ms % 32] + t; ms = Math.floor(ms / 32); }
  expect(buildInvoiceImageModel(facts, data, t + 'ABCDEFGHJKMNPQRS').issued).toBe('03/12/2026');
  expect(buildInvoiceImageModel(facts, data, '!!').issued).toBe('N/A');
  expect(buildInvoiceImageModel(facts, data, 'X').reference).toBe('INV-X');
});
it('refuses to build when family, currency or totals do not match', () => {
  const id = '01JABCDEFGHJKMNPQRSTVW1234';
  expect(() => buildInvoiceImageModel({ ...facts, family_id: 'OTHER' } as Facts, data, id)).toThrow('family mismatch');
  expect(() => buildInvoiceImageModel({ ...facts, total: 9100 } as Facts, data, id)).toThrow('totals');
  expect(() => buildInvoiceImageModel({ ...facts, lines: [{ ...facts.lines[0]!, currency: 'EGP' }, facts.lines[1]!] } as Facts, data, id)).toThrow('line invalid');
  expect(() => buildInvoiceImageModel({ ...facts, lines: [{ ...facts.lines[0]!, subscription_id: 'ZZ' }, facts.lines[1]!] } as Facts, data, id)).toThrow('subscription');
  const m = buildInvoiceImageModel(facts, data, id);
  expect(m.totals.map(t => t.label)).toEqual(['Subtotal', 'Total discounts', 'Invoice total after discount']);
  expect(m.footer[0]!.text).toBe('This is a subscription invoice, not a payment receipt');
  expect(m.reference).toBe('INV-STVW1234');
  expect(m.period).toBe('01/12/2026 – 31/12/2026'); // النهاية المخزنة غير شاملة ← آخر يوم خدمة
  expect(m.due).toBe('09/12/2026');
});
it('shows per-line gross and discount, handles three children with a line discount and a long family name', () => {
  const f = { ...facts, subtotal: 15000, total: 13700, discount_total: 1300, invoice_discount: 1000,
    lines: [{ ...facts.lines[0]!, amount: 5000, line_discount: 300, invoice_discount: 333 }, { ...facts.lines[1]!, amount: 5000, line_discount: 0, invoice_discount: 333 }, { ...facts.lines[1]!, subscription_id: 'S3', amount: 5000, line_discount: 0, invoice_discount: 334 }] } as unknown as Facts;
  const d = { ...data, family: { ...data.family, name: 'أسرة ' + 'محمد عبد الرحمن '.repeat(8) }, subscriptions: [...data.subscriptions, { id: 'S3', childName: 'عمر', packageName: 'تجويد', currency: 'USD', agreedAmount: 5000, start: '2026-12-01', end: null }] } as FamilyData;
  const m = buildInvoiceImageModel(f, d, '01JABCDEFGHJKMNPQRSTVW1234');
  expect(m.lines).toHaveLength(3);
  expect(m.lines[0]).toMatchObject({ value: '43.67 USD', price: '50.00 USD', discount: '−6.33 USD' });
  expect(m.lines.map(l => l.value).join()).toBe('43.67 USD,46.67 USD,46.66 USD');
  expect(m.totals[1]!.value).toBe('−13.00 USD');
  expect(() => buildInvoiceImageModel({ ...f, discount_total: 1200 } as Facts, d, '01JABCDEFGHJKMNPQRSTVW1234')).toThrow('totals');
});
