// ٩ ديسمبر ٢٠٢٦ (أحمد ٣:١١ ص): فشل قراءة بيانات الأكاديمية كان بيطلع «تعذر تجهيز نسخة الطباعة، حاول تاني.»
// — رسالة عامة تخلّي الموظف يعيد المحاولة على الطابعة والمشكلة في الإعدادات. التست بيثبت إن السبب بيتقال.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { useDocumentPrint } from '../documents/print';
import { printFailureText, INVOICE_IDENTITY_REASON } from '../../modules/billing/ui/invoice/invoice-print-text';
import { identityUnavailable } from '../../modules/billing/ui/invoice/invoice-render';
describe('print failure text', () => {
  it('names the academy identity failure and the fix step instead of a generic retry', () => {
    const err = identityUnavailable();
    expect((err as { reason?: string }).reason).toBe(INVOICE_IDENTITY_REASON);
    const text = printFailureText(err);
    expect(text).toContain('مش قادر أقرأ بيانات الأكاديمية');
    expect(text).toContain('فمش هطبع فاتورة بلا اسم');
    expect(text).toContain('راجع إعدادات الأكاديمية');
    expect(text).not.toBe('تعذر تجهيز نسخة الطباعة، حاول تاني.');
  });
  it('shows that text to the employee when the print load fails on the academy identity', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
    function Harness() {
      const p = useDocumentPrint(async () => { throw identityUnavailable(); }, { unavailable: 'مش متاح', failed: printFailureText, blocked: 'ممنوع' });
      return <><button onClick={() => void p.print()}>اطبع</button><span data-note>{p.note}</span></>;
    }
    await act(async () => root.render(<Harness />));
    await act(async () => host.querySelector('button')!.click());
    await act(async () => { await Promise.resolve(); });
    const note = host.querySelector('[data-note]')!.textContent;
    expect(note).toContain('مش قادر أقرأ بيانات الأكاديمية');
    expect(note).not.toBe('تعذر تجهيز نسخة الطباعة، حاول تاني.');
    await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals();
  });
  it('keeps the generic retry text for every other print failure', () => {
    expect(printFailureText(new Error('canvas'))).toBe('تعذر تجهيز نسخة الطباعة، حاول تاني.');
    expect(printFailureText(null)).toBe('تعذر تجهيز نسخة الطباعة، حاول تاني.');
  });
});
