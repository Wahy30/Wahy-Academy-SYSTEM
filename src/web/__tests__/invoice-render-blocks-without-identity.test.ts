// ٩ ديسمبر ٢٠٢٦ — عيب الستيدج: فشل قراءة إعدادات الأكاديمية كان بيرجّع NO_ACADEMY،
// فصورة الفاتورة تتولد بهيدر فاضي (مفيش اسم ولا شعار ولا تواصل) وتتسلّم للأسرة.
// العقد: مستند رسمي بلا هوية ميتولّدش — الطبع يفشل بسبب واضح.
import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  renderInvoicePng: vi.fn(async () => new Blob(['x'])),
  buildStoredInvoiceModel: vi.fn(() => ({})),
}));
vi.mock('../../modules/billing/ui/invoice/invoice-image', () => ({
  NO_ACADEMY: { name: '', logo_url: null, phone: null, email: null, address: null, invoice_notes: '' },
  buildStoredInvoiceModel: mocks.buildStoredInvoiceModel,
  renderInvoicePng: mocks.renderInvoicePng,
}));
vi.mock('../../modules/billing/ui/invoice/academy', () => ({
  loadAcademy: vi.fn(async () => { throw new Error('settings read failed'); }),
  loadLogo: vi.fn(async () => null),
}));
vi.mock('../../modules/billing/ui/client', () => ({
  invoiceDocument: vi.fn(async () => ({ invoice: { id: 'inv-1' }, reference: 'INV/2026/00001', void_reason: null, returned_as_credit: false, family_name: 'أسرة', family_name_state: 'ready', paid_amount: 0, credit_applied: 0, credit_note_reduction: 0, remaining: 100, lines: [] })),
}));

import { renderInvoiceBlob } from '../../modules/billing/ui/invoice/invoice-render';
import type { Me } from '../../web/api';

const me = { user: { id: 'fictional-owner', name: 'تجريبي', username: 'fake', role: 'owner', totp_enabled: true, mfa_required: true }, permissions: ['billing.read'] } as unknown as Me;

describe('صورة الفاتورة محتاجة هوية الأكاديمية', () => {
  it('لو إعدادات الأكاديمية مش مقروءة، المستند ميتولّدش خالص', async () => {
    await expect(renderInvoiceBlob(me, 'inv-1')).rejects.toMatchObject({ status: 500 });
    expect(mocks.renderInvoicePng).not.toHaveBeenCalled();
    expect(mocks.buildStoredInvoiceModel).not.toHaveBeenCalled();
  });
});
