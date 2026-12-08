// زرار «حاول تاني» في OpenInvoice: بيضغط فعلًا وبيعيد الطلب اللي فشل — ونص تالت لو فشل تاني.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const invoiceDocument = vi.fn();
vi.mock('../../client', () => ({ invoiceDocument: (...args: unknown[]) => invoiceDocument(...args) }));
vi.mock('../../../../../web/ui/dialog', () => ({ Dialog: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock('../../../../../web/access', () => ({ canOpenPage: () => false }));
vi.mock('../../../../../web/documents/download', () => ({ objectUrlLease: () => ({ url: 'blob:test' }) }));
vi.mock('../../../../subscriptions/keys', () => ({ PACKAGE_LABELS: {} }));
vi.mock('../academy', () => ({ loadAcademy: async () => ({ name: 'x' }), loadLogo: async () => null }));
vi.mock('../invoice-image', () => ({
  FAMILY_NAME_UNAVAILABLE_NOTE: 'الاسم مش متاح',
  FamilyNameUnavailableError: class extends Error {},
  NO_ACADEMY: { name: 'x' },
  buildStoredInvoiceModel: () => ({}),
  invoiceFileName: () => 'invoice.png',
  renderInvoicePng: async () => new Blob(),
  shareOrDownload: async () => 'saved',
}));

import { OpenInvoice } from '../OpenInvoice';

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  invoiceDocument.mockReset();
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const me = { user: { id: 'u1', role: 'owner' } } as never;

describe('OpenInvoice — إعادة المحاولة', () => {
  it('الزرار بيعيد الطلب فعلًا، والنص التاني بيقول للموظف يبعت للمالك', async () => {
    invoiceDocument.mockRejectedValueOnce(new Error('boom')).mockRejectedValueOnce(new Error('boom'));
    await act(async () => root.render(<OpenInvoice me={me} id="INV/1" onClose={() => {}} />));
    await flush();
    expect(invoiceDocument).toHaveBeenCalledTimes(1);
    const btn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'حاول تاني');
    expect(btn).toBeTruthy();
    await act(async () => btn!.click());
    await flush();
    expect(invoiceDocument).toHaveBeenCalledTimes(2);
    expect(host.textContent).toContain('ابعت للمالك رقم الفاتورة');
    expect(host.textContent).not.toContain('«حاول تاني» تحت');
  });
});
