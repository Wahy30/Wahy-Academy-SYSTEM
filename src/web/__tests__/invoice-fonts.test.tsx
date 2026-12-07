// خط الفاتورة: الرسم على الكانفس بيستخدم Cairo، وكل وزن ملف لوحده. لو وزن مش محمّل
// الكانفس بيرسم بخط بديل بمقاسات مختلفة — ورقة بتوصل لأهل بشكل تاني. التست ده بيثبت
// إن كل الأوزان بتتحمّل، وإن الوزن الناقص بيظهر في اللوج وفي حدث على window مش بيسقط في السكوت.
import { afterEach, expect, it, vi } from 'vitest';
import {
  INVOICE_FONT_MISSING_EVENT, INVOICE_FONT_WEIGHTS, buildStoredInvoiceModel, loadInvoiceFonts, renderInvoicePng,
} from '../../modules/billing/ui/invoice/invoice-image';

const NOW = new Date('2027-02-20T10:30:00Z');
const stored = { id: '01JABCDEFGHJKMNPQRSTVW1234', period_start: '2027-02-01', period_end: '2027-03-01', due_date: '2027-02-10', currency: 'USD' as const,
  subtotal: 6000, discount_total: 0, total: 6000, family_name: 'Fictional Family', family_name_state: 'named',
  status: 'open', paid_amount: 0, remaining: 6000, credit_applied: 0, credit_note_reduction: 0, lines: [{ amount: 6000, discount_amount: 0, child_name: 'Child', package_key: 'm30_w2' }] };

/** document.fonts مزيّف: available = الأوزان اللي بترجّع check عليها true. */
function stubFonts(available: string[]) {
  const load = vi.fn(async (spec: string) => { const weight = spec.split(' ')[0]; if (!available.includes(weight)) throw new Error('missing'); return []; });
  const check = vi.fn((spec: string) => available.includes(spec.split(' ')[0]));
  Object.defineProperty(document, 'fonts', { configurable: true, value: { load, check, ready: Promise.resolve() } });
  return { load, check };
}

function stubCanvas() {
  const ctx = new Proxy({ measureText: (t: string) => ({ width: t.length * 10 }), fillText() {}, roundRect() {}, drawImage() {}, save() {}, restore() {}, translate() {}, scale() {}, beginPath() {}, fill() {}, stroke() {}, fillRect() {} } as Record<string, unknown>, { get: (t, k) => k in t ? t[k as string] : () => {}, set: (t, k, v) => { t[k as string] = v; return true; } });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(cb => cb(new Blob(['x'])));
  vi.stubGlobal('Path2D', class {});
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('loads every weight the invoice draws with — 400, 500, 600 and 700', async () => {
  const { load } = stubFonts([...INVOICE_FONT_WEIGHTS]);
  expect(await loadInvoiceFonts()).toEqual([]);
  expect(load.mock.calls.map(c => String(c[0]).split(' ')[0])).toEqual(['400', '500', '600', '700']);
});

it('reports the weights that are missing instead of pretending the font is there', async () => {
  stubFonts(['400', '700']);
  expect(await loadInvoiceFonts()).toEqual(['500', '600']);
});

it('drawing with a missing weight warns and fires the event; a loaded font warns about nothing', async () => {
  stubCanvas();
  const model = buildStoredInvoiceModel(stored as never, {}, { lang: 'en', now: NOW });

  stubFonts([...INVOICE_FONT_WEIGHTS]);
  const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const events: CustomEvent[] = [];
  const listener = (e: Event) => events.push(e as CustomEvent);
  window.addEventListener(INVOICE_FONT_MISSING_EVENT, listener);
  await renderInvoicePng(model, null);
  expect(quiet).not.toHaveBeenCalled();
  expect(events).toEqual([]);

  stubFonts(['400', '700']);
  await renderInvoicePng(model, null);
  expect(quiet).toHaveBeenCalledTimes(1);
  expect(String(quiet.mock.calls[0][0])).toContain('500, 600');
  expect(events).toHaveLength(1);
  expect(events[0].detail).toEqual({ missing: ['500', '600'], family: 'Cairo' });
  window.removeEventListener(INVOICE_FONT_MISSING_EVENT, listener);
});
