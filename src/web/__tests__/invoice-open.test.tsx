// "فتح الفاتورة / صورة": the image model is built from the stored server record, and a draft gets a message instead of an image.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { buildStoredInvoiceModel } from '../../modules/billing/ui/invoice/invoice-image';
import { PACKAGE_LABELS } from '../../modules/subscriptions/keys';

const base = { id: '01JABCDEFGHJKMNPQRSTVW1234', period_start: '2026-11-01', period_end: '2026-12-01', due_date: '2026-11-05', currency: 'USD' as const, subtotal: 10000, discount_total: 1000, total: 9000, family_name: 'أسرة محمد',
  lines: [{ amount: 5000, discount_amount: 500, child_name: 'يوسف', package_key: 'm30_w2' }, { amount: 5000, discount_amount: 500, child_name: 'مريم', package_key: null }] };
let host: HTMLDivElement, root: Root;
afterEach(() => { act(() => root?.unmount()); host?.remove(); vi.restoreAllMocks(); vi.resetModules(); });

it('builds the image model from a stored invoice: names, package label, per-line discount, totals, no full id', () => {
  const m = buildStoredInvoiceModel(base, PACKAGE_LABELS, { lang: 'ar' });
  expect(m.family).toBe('أسرة محمد');
  expect(m.period).toBe('من \u20661\u2069 نوفمبر \u20662026\u2069 إلى \u206630\u2069 نوفمبر \u20662026\u2069');
  expect(buildStoredInvoiceModel(base, PACKAGE_LABELS).lines[0]!.sub).toBe('30 min × 2 per week');
  expect(m.lines.map(l => l.value)).toEqual(['45.00 USD', '45.00 USD']);
  expect(m.lines[0]).toMatchObject({ label: 'يوسف', sub: PACKAGE_LABELS.m30_w2, discount: '−5.00 USD' });
  expect(m.lines[1]!.sub).toBeUndefined();
  expect(m.totals.map(t => t.value)).toEqual(['100.00 USD', '−10.00 USD', '90.00 USD']);
  expect(JSON.stringify(m)).not.toContain(base.id);
});
it('refuses a stored invoice whose lines do not add up to its totals', () => {
  expect(() => buildStoredInvoiceModel({ ...base, total: 9100, discount_total: 900 }, PACKAGE_LABELS)).toThrow();
  expect(() => buildStoredInvoiceModel({ ...base, lines: [] }, PACKAGE_LABELS)).toThrow();
});
async function open(doc: unknown, canVoid = false, onEditDraft?: (familyId: string, draftId: string) => void, me: unknown = {}, voidImpl?: () => Promise<void>) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.doMock('../../modules/billing/ui/client', async (orig) => ({ ...(await orig<object>()), invoiceDocument: async () => doc, canVoid: () => canVoid, ...(voidImpl ? { voidInvoice: voidImpl } : {}) }));
  vi.doMock('../../modules/billing/ui/invoice/invoice-image', async (orig) => ({ ...(await orig<object>()), renderInvoicePng: async () => new Blob(['x'], { type: 'image/png' }) }));
  HTMLDialogElement.prototype.showModal ||= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close ||= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  URL.createObjectURL ||= () => 'blob:x'; URL.revokeObjectURL ||= () => {};
  const { OpenInvoice } = await import('../../modules/billing/ui/invoice/OpenInvoice');
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => { root.render(<OpenInvoice me={me as never} id={base.id} onClose={() => {}} onEditDraft={onEditDraft} />); });
  await act(async () => { await new Promise(r => setTimeout(r, 3300)); });
}
const btn = () => [...host.querySelectorAll('button')].find(b => b.textContent === 'حفظ / مشاركة الصورة') as HTMLButtonElement | undefined;
it('past issued invoice: shows the image and enables save/share', { timeout: 15000 }, async () => {
  await open({ invoice: { ...base, family_id: '01JFAMABCDEFGHJKMNPQRSTVWX', status: 'open' }, family_name: base.family_name, paid_amount: 0, credit_applied: 0, credit_note_reduction: 0, remaining: base.total, lines: base.lines.map(l => ({ ...l, subscription_id: 'S' })) });
  expect(btn()?.disabled).toBe(false);
  expect(host.querySelector('img[alt="معاينة صورة الفاتورة"]')).not.toBeNull();
});
it('issued invoice with unknown balance: export is blocked with a reason, never a zero balance', { timeout: 15000 }, async () => {
  await open({ invoice: { ...base, family_id: '01JFAMABCDEFGHJKMNPQRSTVWX', status: 'open' }, family_name: base.family_name, paid_amount: null, remaining: null, lines: base.lines.map(l => ({ ...l, subscription_id: 'S' })) });
  expect(btn()?.disabled).toBe(true);
  expect(host.querySelector('img[alt="معاينة صورة الفاتورة"]')).toBeNull();
  expect(host.textContent).toContain('رصيد الفاتورة غير متاح');
});
const voidBtn = () => [...host.querySelectorAll('button')].find(b => b.textContent === 'إلغاء الفاتورة');
const docWith = (status: string, paid: number) => ({ invoice: { ...base, family_id: '01JFAMABCDEFGHJKMNPQRSTVWX', status }, family_name: base.family_name, paid_amount: paid, credit_applied: 0, credit_note_reduction: 0, remaining: base.total - paid, lines: base.lines.map(l => ({ ...l, subscription_id: 'S' })) });
it('image dialog: defaults to Arabic for Arabic staff (Gemini 126)', { timeout: 30000 }, async () => {
  await open(docWith('open', 0), true);
  const ar = [...host.querySelectorAll('button')].find(b => b.textContent === 'العربية') as HTMLButtonElement | undefined;
  const en = [...host.querySelectorAll('button')].find(b => b.textContent === 'English') as HTMLButtonElement | undefined;
  expect(ar?.getAttribute('aria-pressed')).toBe('true');
  expect(en?.getAttribute('aria-pressed')).toBe('false');
});
it('void: a small destructive link away from the save actions, and the confirm needs a reason (Gemini 125)', { timeout: 30000 }, async () => {
  await open(docWith('open', 0), true);
  const entry = voidBtn() as HTMLButtonElement;
  expect(entry.className).toContain('billing-danger-link');
  const actions = [...host.querySelectorAll('.screen-actions')].find(a => a.textContent!.includes('حفظ / مشاركة الصورة'))!;
  expect(actions.contains(entry)).toBe(false);
  await act(async () => entry.click());
  const group = host.querySelector('[role="group"][aria-label="إلغاء الفاتورة"]')!;
  expect(group).not.toBeNull();
  const confirm = [...group.querySelectorAll('button')].find(b => b.textContent === 'تأكيد إلغاء الفاتورة') as HTMLButtonElement;
  expect(confirm.className).toContain('billing-danger');
  expect(confirm.disabled).toBe(true);
  const sel = group.querySelector('select')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(sel, sel.options[1]!.value); sel.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(confirm.disabled).toBe(false);
});
it('void button: shown to an owner on an open invoice with no payment', { timeout: 30000 }, async () => { await open(docWith('open', 0), true); expect(voidBtn()).toBeDefined(); });
it('void button: hidden for a non-owner', { timeout: 30000 }, async () => { await open(docWith('open', 0), false); expect(voidBtn()).toBeUndefined(); });
it('void button: shown with payments too (they are reversed first), hidden on a void invoice', { timeout: 30000 }, async () => { await open(docWith('partial', 1000), true); expect(voidBtn()).toBeDefined(); });
it('void: an invoice settled partly from credit or a credit note cannot be voided here (Gemini 35)', { timeout: 30000 }, async () => {
  // hasPay كانت نقدي بس، ففاتورة اتسددت من الرصيد كانت بتفتح إلغاء من غير تحذير ولا سبب مكتوب — والسيرفر بيرفض دلوقتي.
  const withCredit = (extra: Record<string, unknown>) => ({ ...docWith('partial', 0), credit_applied: 0, credit_note_reduction: 0, ...extra });
  await open(withCredit({ credit_applied: 400 }), true);
  expect(voidBtn()).toBeUndefined();
  expect(host.textContent).toContain('مينفعش تلغي الفاتورة أو ترجعها لمسودة، لأن اتطبق عليها رصيد من الأسرة. عكس تطبيق الرصيد مش متاح حاليًا.');
  await open(withCredit({ credit_note_reduction: 400 }), true);
  expect(voidBtn()).toBeUndefined();
});
it('void button: hidden on an already void invoice', { timeout: 30000 }, async () => { await open({ ...docWith('void', 0), remaining: 0 }, true); expect(voidBtn()).toBeUndefined(); });
async function tryVoid(err: unknown, paid = 0) {
  await open(docWith(paid ? 'partial' : 'open', paid), true, undefined, {}, async () => { throw err; });
  await act(async () => (voidBtn() as HTMLButtonElement).click());
  const group = host.querySelector('[role="group"][aria-label="إلغاء الفاتورة"]')!;
  const sel = group.querySelector('select')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(sel, sel.options[1]!.value); sel.dispatchEvent(new Event('change', { bubbles: true })); });
  if (paid) { const ta = group.querySelector('textarea,input') as HTMLInputElement | HTMLTextAreaElement; await act(async () => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(ta), 'value')!.set!.call(ta, 'سبب مكتوب كفاية'); ta.dispatchEvent(new Event('input', { bubbles: true })); }); }
  const confirm = [...group.querySelectorAll('button')].find(b => b.textContent === 'تأكيد إلغاء الفاتورة') as HTMLButtonElement;
  await act(async () => confirm.click());
}
it('Dot 13: void refused because the owner recorded the payment shows the specific Arabic reason, not the generic permission text', { timeout: 30000 }, async () => {
  const { HttpError } = await import('../api');
  const msg = 'مينفعش تلغي الفاتورة دي بنفسك لأنك أنت اللي سجلت دفعتها. لازم مالك تاني يلغيها.';
  await tryVoid(new HttpError(403, 'forbidden', undefined, msg), 1000);
  expect(host.textContent).toContain(msg);
  expect(host.textContent).not.toContain('مش مسموحلك');
});
it('Dot 13: void refused because a payment covers another invoice shows that reason', { timeout: 30000 }, async () => {
  const { HttpError } = await import('../api');
  const msg = 'فيه دفعة بتغطي الفاتورة دي وفاتورة تانية. اعكس الدفعة من شاشة التصحيحات الأول.';
  await tryVoid(new HttpError(409, 'conflict', undefined, msg), 1000);
  expect(host.textContent).toContain(msg);
});
it('draft: says it is a draft, no image and no share button', async () => {
  await open({ draft: { status: 'draft', invoice_id: null, family_id: '01JFAMABCDEFGHJKMNPQRSTVWX' } });
  expect(host.textContent).toContain('دي مسودة محفوظة. بعد ما تحفظ التعديل راجعها وبعدين أكّد الإصدار.');
  expect(host.querySelector('img')).toBeNull();
  expect(btn()).toBeUndefined();
});
// Ahmed 2:20: the draft dialog was a dead end with only «إغلاق»; it must offer opening the issue screen for that family.
it('draft: offers opening the issue screen for the draft family, and the button calls back with the family id', async () => {
  const onEditDraft = vi.fn();
  const issuer = { user: { id: 'u1', name: 'مالك', username: 'x', role: 'owner', totp_enabled: true, mfa_required: true }, permissions: ['billing.read', 'billing.recordPayment'] };
  await open({ draft: { status: 'draft', invoice_id: null, family_id: '01JFAMABCDEFGHJKMNPQRSTVWX' } }, false, onEditDraft, issuer);
  const b = [...host.querySelectorAll('button')].find(b => b.textContent === 'فتح شاشة إصدار الفاتورة') as HTMLButtonElement | undefined;
  expect(b).toBeDefined();
  await act(async () => b!.click());
  expect(onEditDraft).toHaveBeenCalledWith('01JFAMABCDEFGHJKMNPQRSTVWX',base.id);
});
it('draft: no editor button for a user who cannot open the issue screen', async () => {
  const onEditDraft = vi.fn();
  await open({ draft: { status: 'draft', invoice_id: null, family_id: '01JFAMABCDEFGHJKMNPQRSTVWX' } }, false, onEditDraft);
  expect([...host.querySelectorAll('button')].some(b => b.textContent === 'فتح شاشة إصدار الفاتورة')).toBe(false);
});

it('PDF writer: valid single A4 page embedding the JPEG with a correct xref table', async () => {
  const { buildImagePdf } = await import('../../modules/billing/ui/invoice/invoice-pdf');
  const jpg = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
  const pdf = buildImagePdf(jpg, 1080, 1500), txt = new TextDecoder('latin1').decode(pdf);
  expect(txt.startsWith('%PDF-1.4')).toBe(true); expect(txt.trimEnd().endsWith('%%EOF')).toBe(true);
  expect(txt).toContain('/MediaBox [0 0 595 842]'); expect(txt).toContain('/Filter /DCTDecode');
  const xr = Number(/startxref\n(\d+)/.exec(txt)![1]); expect(txt.slice(xr, xr + 4)).toBe('xref');
  const offs = [...txt.slice(xr).matchAll(/(\d{10}) 00000 n/g)].map(m => Number(m[1]));
  expect(offs).toHaveLength(5); offs.forEach((o, i) => expect(txt.slice(o, o + 7)).toBe(`${i + 1} 0 obj`));
  expect(() => buildImagePdf(new Uint8Array([1, 2, 3, 4]), 10, 10)).toThrow();
});

// return-to-draft button (queue item 1): unpaid issued invoice only, Arabic reason required, success opens the replacement draft
async function openRet(doc: unknown, retImpl: (me: unknown, id: string, reason: string) => Promise<{ invoice_id: string; draft_id: string; replay: boolean }>, onEditDraft?: (familyId: string, draftId: string) => void) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.doMock('../../modules/billing/ui/client', async (orig) => ({ ...(await orig<object>()), invoiceDocument: async () => doc, canVoid: () => true, returnToDraft: retImpl }));
  vi.doMock('../../modules/billing/ui/invoice/invoice-image', async (orig) => ({ ...(await orig<object>()), renderInvoicePng: async () => new Blob(['x'], { type: 'image/png' }) }));
  HTMLDialogElement.prototype.showModal ||= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close ||= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  URL.createObjectURL ||= () => 'blob:x'; URL.revokeObjectURL ||= () => {};
  const { OpenInvoice } = await import('../../modules/billing/ui/invoice/OpenInvoice');
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => { root.render(<OpenInvoice me={{ user: { role: 'owner' }, permissions: ['billing.recordPayment'] } as never} id={base.id} onClose={() => {}} onEditDraft={onEditDraft} />); });
  await act(async () => { await new Promise(r => setTimeout(r, 3300)); });
}
const retBtn = () => [...host.querySelectorAll('button')].find(b => b.textContent === 'إرجاع لمسودة');
// قرار المالك (رِلي المنسق 6:42 م): زر الإرجاع لمسودة للمالك أو أمين الحسابات زي السيرفر بالظبط — الشرط الحقيقي مش mocked.
async function openRetAs(role: string, permissions: string[]) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.doMock('../../modules/billing/ui/client', async (orig) => ({ ...(await orig<object>()), invoiceDocument: async () => docWith('open', 0), returnToDraft: async () => { throw new Error('must not be called'); } }));
  vi.doMock('../../modules/billing/ui/invoice/invoice-image', async (orig) => ({ ...(await orig<object>()), renderInvoicePng: async () => new Blob(['x'], { type: 'image/png' }) }));
  HTMLDialogElement.prototype.showModal ||= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close ||= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  URL.createObjectURL ||= () => 'blob:x'; URL.revokeObjectURL ||= () => {};
  const { OpenInvoice } = await import('../../modules/billing/ui/invoice/OpenInvoice');
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => { root.render(<OpenInvoice me={{ user: { role }, permissions } as never} id={base.id} onClose={() => {}} onEditDraft={() => {}} />); });
  await act(async () => { await new Promise(r => setTimeout(r, 3300)); });
}
it('return-to-draft button matches the server permission: visible for owner and admin, hidden for sales and the permissionless', { timeout: 30000 }, async () => {
  await openRetAs('owner', ['billing.recordPayment']);
  expect(retBtn()).toBeDefined();
  await act(async () => { root.unmount(); }); host.remove(); vi.resetModules();
  await openRetAs('admin', ['billing.recordPayment']);
  expect(retBtn()).toBeDefined();
  await act(async () => { root.unmount(); }); host.remove(); vi.resetModules();
  await openRetAs('sales', ['billing.recordPayment']);
  expect(retBtn()).toBeUndefined();
  await act(async () => { root.unmount(); }); host.remove(); vi.resetModules();
  await openRetAs('admin', []);
  expect(retBtn()).toBeUndefined();
});
it('unpaid issued invoice: return-to-draft asks for an Arabic reason and opens the replacement draft', { timeout: 30000 }, async () => {
  const calls: string[] = [];
  const retImpl = async (_me: unknown, _id: string, reason: string) => { calls.push(reason); return { invoice_id: base.id, draft_id: '01JDRAFTABCDEFGHJKMNPQRSTV', replay: false }; };
  const edits: string[] = [];
  await openRet(docWith('open', 0), retImpl, (fam, draft) => edits.push(fam + '|' + draft));
  expect(retBtn()).toBeDefined();
  await act(async () => { retBtn()!.click(); });
  const input = host.querySelector('.open-invoice-void input') as HTMLInputElement;
  const confirm = [...host.querySelectorAll('button')].find(b => b.textContent === 'تأكيد الإرجاع لمسودة') as HTMLButtonElement;
  expect(confirm.disabled).toBe(true);
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'غلط في بند الاشتراك'); input.dispatchEvent(new Event('input', { bubbles: true })); });
  await act(async () => { confirm.click(); });
  expect(calls).toEqual(['غلط في بند الاشتراك']);
  expect(edits).toEqual(['01JFAMABCDEFGHJKMNPQRSTVWX|01JDRAFTABCDEFGHJKMNPQRSTV']);
});
it('paid or void invoice: no return-to-draft button; credit hint uses the agreed wording', { timeout: 30000 }, async () => {
  await openRet(docWith('paid', 500), async () => { throw new Error('must not be called'); });
  expect(retBtn()).toBeUndefined();
  await act(async () => { root.unmount(); }); host.remove(); vi.resetModules();
  await openRet(docWith('void', 0), async () => { throw new Error('must not be called'); });
  expect(retBtn()).toBeUndefined();
  await act(async () => { root.unmount(); }); host.remove(); vi.resetModules();
  await openRet({ ...docWith('open', 0), credit_applied: 100 }, async () => { throw new Error('must not be called'); });
  expect(retBtn()).toBeUndefined();
  expect(host.textContent).toContain('مينفعش تلغي الفاتورة أو ترجعها لمسودة، لأن اتطبق عليها رصيد من الأسرة. عكس تطبيق الرصيد مش متاح حاليًا.');
  expect(host.textContent).not.toContain('شاشة المتأخرات والتصحيحات');
});
