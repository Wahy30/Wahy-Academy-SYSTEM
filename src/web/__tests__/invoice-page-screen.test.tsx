// صفحة الفاتورة (التصميم المقفول #18): الشارات والأرقام والأهلية كلها من قراءة واحدة، والفعل غير المؤهل معطّل بسبب.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

const renderBlob = vi.hoisted(() => vi.fn(async () => new Blob(['png'], { type: 'image/png' }) as Blob | null));
vi.mock('../../modules/billing/ui/invoice/invoice-render', () => ({ renderInvoiceBlob: renderBlob }));

const ID = '01JABCDEFGHJKMNPQRSTVW1234', FAM = '01JFAMABCDEFGHJKMNPQRSTVWX';
let host: HTMLDivElement, root: Root;
afterEach(() => { act(() => root?.unmount()); host?.remove(); vi.unstubAllGlobals(); vi.resetModules(); renderBlob.mockReset(); renderBlob.mockImplementation(async () => new Blob(['png'], { type: 'image/png' })); });

const issued = (over: Record<string, unknown> = {}) => ({
  // قرار اللجنة 7 ديسمبر 2026: الرد بيحمل حالة المستند وحالة التسوية المشتقة، والشريط بيقراهم.
  invoice: { id: ID, family_id: FAM, period_start: '2026-11-01', period_end: '2026-12-01', due_date: '2026-11-05', currency: 'USD', subtotal: 1000, discount_total: 100, total: 900, status: 'partial', document: 'issued', settlement: 'partially_settled' },
  reference: 'INV/2026/00161', family_name: 'أسرة محمد', paid_amount: 400, credit_applied: 0, credit_note_reduction: 0, remaining: 500,
  lines: [{ subscription_id: 'S1', amount: 1000, discount_amount: 100, child_name: 'يوسف', package_key: 'm30_w2' }],
  actions: { record_payment: { visible: true, allowed: true }, preview: { visible: true, allowed: true }, return_to_draft: { visible: true, allowed: false, reason: 'الفاتورة عليها دفعة مسجلة.' }, note: { visible: true, allowed: true }, ledger: { visible: true, allowed: true } },
  balances: { currency: 'USD', balance: null, reserved: null, available: null, max_apply: null },
  payments: [{ id: 'P1', reference: 'PAY/2026/00089', paid_at: '2026-11-10T10:00:00.000Z', amount: 400, currency: 'USD', reversed: false }],
  credit_notes: [], chatter: [{ kind: 'note', id: 'N1', at: '2026-11-12T09:00:00.000Z', body: 'ملاحظة داخلية' }], notes: [],
  ...over,
});
async function open(page: unknown, onClose: () => void = () => {}) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(page), { status: 200, headers: { 'content-type': 'application/json' } })));
  HTMLDialogElement.prototype.showModal ||= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close ||= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  const { InvoicePageScreen } = await import('../../modules/billing/ui/invoice/InvoicePageScreen');
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => { root.render(<InvoicePageScreen me={{ user: { role: 'admin' }, permissions: ['billing.read', 'billing.recordPayment','chatter.read','chatter.post','billing.notes'] } as never} id={ID} onClose={onClose} onRecordPayment={() => {}} />); });
  await act(async () => { await new Promise(r => setTimeout(r, 20)); });
}
const button = (t: string) => [...host.querySelectorAll('button')].find(b => b.textContent === t) as HTMLButtonElement | undefined;

it('فاتورة صادرة: شارة «صادرة» وشارة السداد من نفس القوايم، والأرقام والمتبقي معروضة', { timeout: 20000 }, async () => {
  await open(issued());
  expect(host.textContent).toContain('صادرة');
  // قرار اللجنة 7 ديسمبر 2026: نص حالة التسوية الجزئية بقى «مسددة جزئيًا» (تصنيف التسوية المشتق).
  expect(host.textContent).toContain('مسددة جزئيًا');
  // قرار أحمد 7 ديسمبر 2026: سطر العنوان فيه شارة المستند بس («صادرة») — شارة التسوية اتشالت منه
  // لأن الشريط المايل على الفاتورة بيقولها، وكانت مكرّرة في مكانين. النص والدرجة لسه في الشريط.
  // قرار أحمد 7 ديسمبر 2026 (8:39 م): صف شارات المستند جوه الورقة اتشال — الحالة في شريط الحالة بس.
  expect(host.querySelector('.invoice-badges')).toBeNull();
  expect(host.querySelectorAll('.invoice-badges .status-pill')).toHaveLength(0);
  expect(host.querySelector('.wahy-form-state.active')?.textContent).toBe('صادرة');
  const ribbon = host.querySelector('.state-ribbon')!;
  expect(ribbon.textContent).toBe('مسددة جزئيًا');
  expect(ribbon.getAttribute('data-tone')).toBe('success-soft');
  expect(host.textContent).toContain('INV/2026/00161');
  expect(host.textContent).toContain('المتبقي للتحصيل');
  expect(host.textContent).toContain('5.00 USD');
  expect(host.textContent).toContain('يوسف');
  expect(host.textContent).toContain('الرصيد مش متاح حاليًا.');
  expect(host.textContent).toContain('ملاحظة داخلية');
  const layout = host.querySelector('.wahy-form-layout')!, main = layout.querySelector('.wahy-form-main')!, aside = layout.querySelector('.wahy-form-aside')!;
  expect(main.querySelector('.wahy-form-statusbar-slot .wahy-form-statusbar')).not.toBeNull();
  expect(main.querySelector('.wahy-form-sheet .invoice-lines')).not.toBeNull();
  expect(aside.querySelector('.chatter')).not.toBeNull();expect(aside.querySelector('.wahy-form-statusbar')).toBeNull();
  expect(main.querySelectorAll('.wahy-form-grid-item')).toHaveLength(4);
  // قرار أحمد 7 ديسمبر 2026 («زي أودو»): أول تبويب «بنود الفاتورة» وفيه البنود والمجاميع؛ الدفعات تبويب جنبه بعدّاد.
  const tabs = Array.from(main.querySelectorAll<HTMLButtonElement>('.wahy-notebook-tab'));
  expect(tabs.map(b => b.textContent)).toEqual(['بنود الفاتورة', 'الدفعات', 'الإشعارات الدائنة', 'القيود']);
  expect(tabs[0]!.getAttribute('aria-selected')).toBe('true');
  expect(main.querySelector('[role="tabpanel"]:not([hidden]) .invoice-lines')).not.toBeNull();
  expect(main.querySelector('[role="tabpanel"]:not([hidden]) .invoice-due')?.getAttribute('data-state')).toBe('overdue') // استحقاق 2026 عدّى والمتبقي 5.00;
  const payments = tabs[1]!, notes = tabs[2]!;
  expect(payments.getAttribute('data-count')).toBe('1');
  await act(async () => payments.click());
  expect(main.querySelector('[role="tabpanel"]:not([hidden])')?.textContent).toContain('PAY/2026/00089');
  await act(async () => notes.click());expect(notes.getAttribute('aria-selected')).toBe('true');
  expect(main.querySelector('[role="tabpanel"]:not([hidden])')?.textContent).toContain('مفيش إشعارات دائنة');expect(main.textContent).not.toContain('PAY/2026/00089');
});

it('إخفاء المسودة: تأكيد صريح، وبعد الحذف الشاشة بتقفل والقايمة بترجع، والمسودة المؤكدة قبل كده بتتقال لها السبب', { timeout: 20000 }, async () => {
  const draftPage = (actions: Record<string, unknown>) => ({ draft: { id: '01M8ZKTKX8X225JVQSEYE2SSG0', family_id: FAM, reference: null, period_start: '2026-11-01', period_end: '2026-12-01', due_date: '2026-11-05', currency: 'USD', subtotal: 1000, discount_total: 0, total: 1000, status: 'draft', family_name: 'أسرة محمد', lines: [], returned: false },
    actions: { edit_draft: { visible: true, allowed: true }, confirm_draft: { visible: true, allowed: true }, cancel_draft: { visible: true, allowed: true }, delete_draft: { visible: true, allowed: true }, note: { visible: false }, ...actions },
    balances: null, payments: null, credit_notes: null, chatter: [], notes: [] });
  const closed = vi.fn();
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(draftPage({})), { status: 200, headers: { 'content-type': 'application/json' } }));
  vi.stubGlobal('fetch', fetch);
  HTMLDialogElement.prototype.showModal ||= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close ||= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  const { InvoicePageScreen } = await import('../../modules/billing/ui/invoice/InvoicePageScreen');
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => { root.render(<InvoicePageScreen me={{ user: { role: 'admin' }, permissions: ['billing.read', 'billing.recordPayment'] } as never} id="01M8ZKTKX8X225JVQSEYE2SSG0" onClose={closed} onRecordPayment={() => {}} />); });
  await act(async () => { await new Promise(r => setTimeout(r, 20)); });
  expect(button('إخفاء المسودة')).toBeDefined();
  expect(fetch.mock.calls.filter(c => c[1]?.method === 'DELETE')).toHaveLength(0);
  await act(async () => { button('إخفاء المسودة')!.click(); });
  expect(host.textContent).toContain('الإخفاء بيشيل المسودة من القايمة');
  await act(async () => { button('تأكيد الإخفاء')!.click(); });
  await act(async () => { await new Promise(r => setTimeout(r, 20)); });
  expect(fetch.mock.calls.filter(c => c[1]?.method === 'DELETE')).toHaveLength(1);
  expect(closed).toHaveBeenCalled();
});

it('فاتورة ملغاة: «ملغاة» هي الحالة النشطة، والسداد «لا ينطبق»، ومفيش تسجيل دفعة', { timeout: 20000 }, async () => {
  const page = issued();
  await open({ ...page, invoice: { ...(page.invoice as Record<string, unknown>), status: 'void', document: 'void' }, actions: { ...(page.actions as Record<string, unknown>), record_payment: { visible: false, allowed: false } } });
  const active = host.querySelector('.wahy-form-state.active');
  expect(active?.textContent).toContain('ملغاة');
  // قرار أحمد 7 ديسمبر 2026 (8:39 م): مفيش صف شارات جوه الورقة — «ملغاة» في شريط الحالة بس.
  expect(host.querySelector('.invoice-badges')).toBeNull();
  expect(host.querySelectorAll('.invoice-badges .status-pill')).toHaveLength(0);
  expect(host.querySelector('.state-ribbon')?.textContent).toBe('ملغاة');
  expect(button('تسجيل دفعة')).toBeUndefined();
});

// عيب 00165 (7 ديسمبر 2026): الفاتورة الملغاة اللي اترجعت لمسودة كانت الشارة فيها «رجعت لمسودة»
// والمستند نفسه «ملغاة» — قرار المالك: الشارة تقرا من نفس مصدر المستند (`documentText`).
it('فاتورة ملغاة اترجعت لمسودة: الحالة «ملغاة» في شريط الحالة والشريط المايل، ومفيش صف شارات', { timeout: 20000 }, async () => {
  const page = issued();
  await open({ ...page, returned: true, invoice: { ...(page.invoice as Record<string, unknown>), status: 'void', document: 'void', settlement: 'unsettled' } });
  // الحالة من مصدر المستند نفسه (`documentText`) وبتظهر في مكانها الوحيد: شريط الحالة.
  expect(host.querySelector('.wahy-form-state.active')?.textContent).toBe('ملغاة');
  expect(host.querySelector('.state-ribbon')?.textContent).toBe('ملغاة');
  expect(host.querySelector('.invoice-badges')).toBeNull();
});
it('فاتورة بلا رقم: مفيش رقم باهت ومفيش رقم مخترع في العنوان', { timeout: 20000 }, async () => {
  const page = issued();
  await open({ ...page, reference: null });
  expect(host.querySelector('.invoice-ghost-ref')).toBeNull();
  expect(host.querySelector('.invoice-title-wrap bdi')).toBeNull();
});

it('طباعة PDF: سبب واضح لو التجهيز فشل، ورسالة للمسودة لو المستند بقى مسودة، وتنضيف بعد إغلاق حوار الطباعة', { timeout: 20000 }, async () => {
  let revoked = 0;
  (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = () => 'blob:print';
  (URL as unknown as { revokeObjectURL: (u: string) => void }).revokeObjectURL = () => { revoked += 1; };
  const printed = vi.fn();
  Object.defineProperty(window, 'print', { value: printed, writable: true, configurable: true });
  renderBlob.mockRejectedValueOnce(new Error('boom'));
  await open(issued());
  await act(async () => { button('طباعة PDF')!.click(); });
  await act(async () => { await new Promise(r => setTimeout(r, 60)); });
  expect(host.textContent).toContain('تعذر تجهيز نسخة الطباعة');
  expect(printed).not.toHaveBeenCalled();
  renderBlob.mockResolvedValueOnce(null);
  await act(async () => { button('طباعة PDF')!.click(); });
  await act(async () => { await new Promise(r => setTimeout(r, 60)); });
  expect(host.textContent).toContain('المسودة مالهاش نسخة للطباعة قبل الإصدار.');
  await act(async () => { button('طباعة PDF')!.click(); });
  await act(async () => { await new Promise(r => setTimeout(r, 150)); });
  expect(printed).toHaveBeenCalledTimes(1);
  expect(document.querySelector('.invoice-print-area')).not.toBeNull();
  await act(async () => { window.dispatchEvent(new Event('afterprint')); });
  expect(document.querySelector('.invoice-print-area')).toBeNull();
  expect(revoked).toBe(1);
});

it('زر طباعة PDF بيجهّز صورة الفاتورة ويفتح حوار الطباعة، والمسودة مالهاش زرار طباعة', { timeout: 20000 }, async () => {
  const created: string[] = [];
  (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = () => { created.push('blob:print'); return 'blob:print'; };
  (URL as unknown as { revokeObjectURL: (u: string) => void }).revokeObjectURL = () => {};
  const printed = vi.fn();
  Object.defineProperty(window, 'print', { value: printed, writable: true, configurable: true });
  await open(issued());
  const print = button('طباعة PDF')!;
  expect(print).toBeDefined();
  await act(async () => { print.click(); });
  await act(async () => { await new Promise(r => setTimeout(r, 150)); });
  expect(created).toHaveLength(1);
  expect(document.querySelector('.invoice-print-area img')?.getAttribute('src')).toBe('blob:print');
  expect(printed).toHaveBeenCalledTimes(1);
  await act(async () => { root.unmount(); host.remove(); });
  await open({ draft: { id: '01M8ZKTKX8X225JVQSEYE2SSG0', family_id: FAM, reference: null, period_start: '2026-11-01', period_end: '2026-12-01', due_date: '2026-11-05', currency: 'USD', subtotal: 1000, discount_total: 0, total: 1000, status: 'draft', family_name: 'أسرة محمد', lines: [], returned: false },
    actions: { edit_draft: { visible: true, allowed: true }, confirm_draft: { visible: true, allowed: true }, cancel_draft: { visible: true, allowed: true }, note: { visible: false } },
    balances: null, payments: null, credit_notes: null, chatter: [], notes: [] });
  expect(button('طباعة PDF')).toBeUndefined();
});

it('رقم الفاتورة الحقيقي يظهر في العنوان فقط دون علامة مائية، والمسودة بلا رقم مخترع', { timeout: 20000 }, async () => {
  await open(issued());
  expect(host.querySelector('.invoice-ghost-ref')).toBeNull();
  expect(host.querySelector('.invoice-title-wrap bdi')?.textContent).toBe('INV/2026/00161');
  await act(async () => { root.unmount(); host.remove(); });
  await open({ draft: { id: '01M8ZKTKX8X225JVQSEYE2SSG0', family_id: FAM, reference: null, period_start: '2026-11-01', period_end: '2026-12-01', due_date: '2026-11-05', currency: 'USD', subtotal: 1000, discount_total: 0, total: 1000, status: 'draft', family_name: 'أسرة محمد', lines: [], returned: false },
    actions: { edit_draft: { visible: true, allowed: true }, confirm_draft: { visible: true, allowed: true }, cancel_draft: { visible: true, allowed: true }, note: { visible: false } },
    balances: null, payments: null, credit_notes: null, chatter: [], notes: [] });
  expect(host.querySelector('.invoice-ghost-ref')).toBeNull();
});

it('الفعل المصرّح به غير المؤهل يظهر معطّل بسبب عربي، وغير المصرّح به مخفي', { timeout: 20000 }, async () => {
  await open(issued());
  const ret = button('إرجاع لمسودة')!;
  expect(ret).toBeDefined(); expect(ret.disabled).toBe(true); expect(ret.title).toBe('الفاتورة عليها دفعة مسجلة.');
  expect(button('تسجيل دفعة')?.disabled).toBe(false);
  expect(button('إلغاء المسودة')).toBeUndefined();
  expect(button('إصدار الفاتورة')).toBeUndefined();
});

it('مسودة: شارة «مسودة»، مفيش سداد ولا أزرار فلوس، وأزرار المسودة ظاهرة', { timeout: 20000 }, async () => {
  await open({ draft: { id: '01M8ZKTKX8X225JVQSEYE2SSG0', family_id: FAM, reference: null, period_start: '2026-11-01', period_end: '2026-12-01', due_date: '2026-11-05', currency: 'USD', subtotal: 1000, discount_total: 0, total: 1000, status: 'draft', family_name: 'أسرة محمد', lines: [], returned: false },
    actions: { edit_draft: { visible: true, allowed: true }, confirm_draft: { visible: true, allowed: true }, cancel_draft: { visible: true, allowed: true }, note: { visible: false } },
    balances: null, payments: null, credit_notes: null, chatter: [], notes: [] });
  expect(host.textContent).toContain('مسودة');
  // قرار أحمد 7 ديسمبر 2026 (8:39 م): مفيش صف شارات جوه الورقة — «مسودة» في شريط الحالة بس.
  expect(host.querySelector('.invoice-badges')).toBeNull();
  expect(host.querySelectorAll('.invoice-badges .status-pill')).toHaveLength(0);
  expect(host.querySelector('.wahy-form-state.active')?.textContent).toBe('مسودة');
  expect(host.querySelector('.state-ribbon')).toBeNull();
  expect(button('إصدار الفاتورة')?.disabled).toBe(false);
  expect(button('تسجيل دفعة')).toBeUndefined();
  expect(host.textContent).toContain('دي مسودة ولسه ما اتصدرتش.');
});

// R1 (QA 5 ديسمبر): الإصدار من زرار «إصدار الفاتورة» جوه صفحة المسودة لازم ينقل لصفحة الفاتورة الجديدة.
it('إصدار المسودة من صفحة المسودة ينقل لمعرّف الفاتورة الجديدة مش مسار المسودة', { timeout: 20000 }, async () => {
  const NEW_ID = '01M91SVDN3KPDRCYMNC28K7BH0';
  const issuedIds: string[] = [];
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.includes('/confirm') && init?.method === 'POST') return new Response(JSON.stringify({ invoice_id: NEW_ID }), { status: 200, headers: { 'content-type': 'application/json' } });
    return new Response(JSON.stringify({ draft: { id: '01M8ZKTKX8X225JVQSEYE2SSG0', family_id: FAM, reference: null, period_start: '2026-11-01', period_end: '2026-12-01', due_date: '2026-11-05', currency: 'USD', subtotal: 1000, discount_total: 0, total: 1000, status: 'draft', family_name: 'أسرة محمد', lines: [], returned: false }, actions: { confirm_draft: { visible: true, allowed: true }, cancel_draft: { visible: true, allowed: true }, note: { visible: false } }, balances: null, payments: null, credit_notes: null, chatter: [], notes: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  const { InvoicePageScreen } = await import('../../modules/billing/ui/invoice/InvoicePageScreen');
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<InvoicePageScreen me={{ user: { id: 'u_owner', name: 'المالك', username: 'o', role: 'owner', totp_enabled: true, mfa_required: true }, permissions: ['billing.read', 'billing.voidInvoice', 'billing.recordPayment', 'billing.notes', 'billing.readLedger'] } as never} id="01M8ZKTKX8X225JVQSEYE2SSG0" onClose={() => {}} onIssued={(id) => issuedIds.push(id)} />));
  await act(async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); });
  const confirmBtn = button('إصدار الفاتورة');
  expect(confirmBtn, host.textContent?.slice(0, 200)).toBeDefined();
  await act(async () => { confirmBtn!.click(); for (let i = 0; i < 6; i += 1) await Promise.resolve(); });
  expect(issuedIds).toEqual([NEW_ID]);
});

// QA 5 ديسمبر: تعارض إصدار المسودة من صفحتها لازم يقول السبب الحقيقي، مش «السجل ده موجود قبل كده» ولا تعارض مبهم.
it('إصدار مسودة فترة متداخلة يقول إن فيه فاتورة للأسرة في نفس الفترة', { timeout: 20000 }, async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).includes('/confirm') && init?.method === 'POST') return new Response(JSON.stringify({ error: { code: 'conflict', message: 'invoice period already issued' } }), { status: 409, headers: { 'content-type': 'application/json' } });
    return new Response(JSON.stringify({ draft: { id: '01M8ZKTKX8X225JVQSEYE2SSG0', family_id: FAM, reference: 'INV/2026/00138', period_start: '2026-11-01', period_end: '2026-12-01', due_date: '2026-11-05', currency: 'USD', subtotal: 1000, discount_total: 0, total: 1000, status: 'draft', family_name: 'أسرة محمد', lines: [], returned: false }, actions: { confirm_draft: { visible: true, allowed: true }, cancel_draft: { visible: true, allowed: true }, note: { visible: false } }, balances: null, payments: null, credit_notes: null, chatter: [], notes: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  const { InvoicePageScreen } = await import('../../modules/billing/ui/invoice/InvoicePageScreen');
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<InvoicePageScreen me={{ user: { id: 'u_owner', name: 'المالك', username: 'o', role: 'owner', totp_enabled: true, mfa_required: true }, permissions: ['billing.read', 'billing.voidInvoice', 'billing.recordPayment', 'billing.notes', 'billing.readLedger'] } as never} id="01M8ZKTKX8X225JVQSEYE2SSG0" onClose={() => {}} onIssued={() => {}} />));
  await act(async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); });
  await act(async () => { button('إصدار الفاتورة')!.click(); for (let i = 0; i < 6; i += 1) await Promise.resolve(); });
  expect(host.textContent).toContain('فيه فاتورة للأسرة في فترة متداخلة');
  expect(host.textContent).not.toContain('السجل ده موجود قبل كده');
});

it('إصدار مسودة اتستبدلت بتصحيح يقول إن المسودة مش قابلة للإصدار', { timeout: 20000 }, async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).includes('/confirm') && init?.method === 'POST') return new Response(JSON.stringify({ error: { code: 'conflict', message: 'invoice issuance unavailable' } }), { status: 409, headers: { 'content-type': 'application/json' } });
    return new Response(JSON.stringify({ draft: { id: '01M8ZFFZMHF3Z712Y4NQZQ07JR', family_id: FAM, reference: 'INV/2026/00166', period_start: '2026-11-01', period_end: '2026-12-01', due_date: '2026-11-05', currency: 'USD', subtotal: 1000, discount_total: 0, total: 1000, status: 'draft', family_name: 'أسرة محمد', lines: [], returned: false }, actions: { confirm_draft: { visible: true, allowed: true }, cancel_draft: { visible: true, allowed: true }, note: { visible: false } }, balances: null, payments: null, credit_notes: null, chatter: [], notes: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  const { InvoicePageScreen } = await import('../../modules/billing/ui/invoice/InvoicePageScreen');
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<InvoicePageScreen me={{ user: { id: 'u_owner', name: 'المالك', username: 'o', role: 'owner', totp_enabled: true, mfa_required: true }, permissions: ['billing.read', 'billing.voidInvoice', 'billing.recordPayment', 'billing.notes', 'billing.readLedger'] } as never} id="01M8ZFFZMHF3Z712Y4NQZQ07JR" onClose={() => {}} onIssued={() => {}} />));
  await act(async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); });
  await act(async () => { button('إصدار الفاتورة')!.click(); for (let i = 0; i < 6; i += 1) await Promise.resolve(); });
  expect(host.textContent).toContain('المسودة مش قابلة للإصدار');
  expect(host.textContent).not.toContain('النظام مش بيحدد سبب التعارض بدقة');
});

// QA 5 ديسمبر (طلب أحمد): سبب منع الإصدار مكتوب على الصفحة من أول ما تفتح، والزرار معطّل.
it('مسودة فترة عليها فاتورة تانية: السبب مكتوب والزرار معطّل من غير أي إرسال', { timeout: 20000 }, async () => {
  const BLOCK = 'الفترة دي عليها فاتورة تانية للأسرة رقم INV/2026/00144. مينفعش تتصدر مسودة تانية لنفس الفترة؛ راجع الفواتير الصادرة.';
  const calls: string[] = [];
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(String(init?.method ?? 'GET') + ' ' + String(url));
    return new Response(JSON.stringify({ draft: { id: '01M8YDET4ZYXRGXFGPX0QQDXT0', family_id: FAM, reference: 'INV/2026/00138', period_start: '2026-11-01', period_end: '2026-12-01', due_date: '2026-11-05', currency: 'USD', subtotal: 1000, discount_total: 0, total: 1000, status: 'draft', family_name: 'أسرة محمد', lines: [], returned: false }, actions: { confirm_draft: { visible: true, allowed: false, reason: BLOCK }, cancel_draft: { visible: true, allowed: true }, note: { visible: false } }, balances: null, payments: null, credit_notes: null, chatter: [], notes: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  const { InvoicePageScreen } = await import('../../modules/billing/ui/invoice/InvoicePageScreen');
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<InvoicePageScreen me={{ user: { id: 'u_owner', name: 'المالك', username: 'o', role: 'owner', totp_enabled: true, mfa_required: true }, permissions: ['billing.read', 'billing.voidInvoice', 'billing.recordPayment', 'billing.notes', 'billing.readLedger'] } as never} id="01M8YDET4ZYXRGXFGPX0QQDXT0" onClose={() => {}} onIssued={() => {}} />));
  await act(async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); });
  expect(host.textContent).toContain('فاتورة تانية للأسرة رقم INV/2026/00144');
  const btn = button('إصدار الفاتورة')!;
  expect(btn.disabled).toBe(true);
  await act(async () => { btn.click(); for (let i = 0; i < 6; i += 1) await Promise.resolve(); });
  expect(calls.filter(c => c.includes('/confirm'))).toHaveLength(0);
});

it('المعالجات جوه الصفحة: استخدام رصيد الأسرة وإضافة إشعار دائن والقيود', { timeout: 20000 }, async () => {
  const page = issued({
    actions: { apply_credit: { visible: true, allowed: true }, credit_note: { visible: true, allowed: true }, ledger: { visible: true, allowed: true }, note: { visible: false } },
    remaining: 90000,
    balances: { currency: 'USD', balance: 5000, reserved: 0, available: 5000, max_apply: 5000, lots: [{ id: 'L1', reference: 'CN/2026/00007', balance: 5000, reserved: 0, available: 5000 }] },
    credit_notes: [{ id: 'CN1', reference: 'CN/2026/00008', amount: 2000, currency: 'USD', status: 'draft', debt_reduction: 2000, credit_amount: 0 }],
  });
  const calls: { url: string; method?: string; body?: unknown }[] = [];
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (String(url).includes('/credit')) return new Response(JSON.stringify({ creditable: 900, reasons: ['correction'] }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (String(url).includes('/ledger')) return new Response(JSON.stringify({ entries: [{ id: 'J1', posting_date: '2026-11-01', posting_kind: 'issue', source_type: 'invoice', currency: 'USD', amount: 900, lines: [{ account_code: 'la_receivable', account_label: 'ذمم الأسر', debit: 900, credit: 0 }] }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (String(url).includes('/billing/credit-applications')) return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (String(url).includes('/billing/credit-notes')) return new Response(JSON.stringify({ note_id: 'CN2' }), { status: 200, headers: { 'content-type': 'application/json' } });
    return new Response(JSON.stringify(page), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  HTMLDialogElement.prototype.showModal ||= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close ||= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  const { InvoicePageScreen } = await import('../../modules/billing/ui/invoice/InvoicePageScreen');
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => { root.render(<InvoicePageScreen me={{ user: { role: 'admin' }, permissions: ['billing.read', 'billing.recordPayment'] } as never} id={ID} onClose={() => {}} />); });
  await act(async () => { await new Promise(r => setTimeout(r, 20)); });

  const applyBtn = [...host.querySelectorAll('button')].find(b => b.textContent === 'استخدم رصيد الأسرة') as HTMLButtonElement;
  await act(async () => applyBtn.click());
  const applyGroup = host.querySelector('[role="group"][aria-label="استخدام رصيد الأسرة"]')!;
  expect(applyGroup).not.toBeNull();
  const amount = applyGroup.querySelectorAll('input')[0] as HTMLInputElement;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(amount, '12.50'); amount.dispatchEvent(new Event('input', { bubbles: true })); });
  await act(async () => { (applyGroup.querySelector('button[type="submit"]') as HTMLButtonElement).click(); await new Promise(r => setTimeout(r, 20)); });
  const creditCall = calls.find(c => c.url.includes('/billing/credit-applications'));
  expect(creditCall?.body).toMatchObject({ origin_id: 'L1', invoice_id: ID, amount: 1250, currency: 'USD' });

  const cnBtn = [...host.querySelectorAll('button')].find(b => b.textContent === 'إضافة إشعار دائن') as HTMLButtonElement;
  await act(async () => { cnBtn.click(); await new Promise(r => setTimeout(r, 20)); });
  const cnGroup = host.querySelector('[role="group"][aria-label="إضافة إشعار دائن"]')!;
  expect(cnGroup).not.toBeNull();
  const cnInput = cnGroup.querySelectorAll('input')[0] as HTMLInputElement;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(cnInput, '5.00'); cnInput.dispatchEvent(new Event('input', { bubbles: true })); });
  await act(async () => { (cnGroup.querySelector('button[type="submit"]') as HTMLButtonElement).click(); await new Promise(r => setTimeout(r, 20)); });
  expect(calls.find(c => c.url.includes('/billing/credit-notes'))?.body).toMatchObject({ invoice_id: ID, amount: 500, currency: 'USD', reason_code: 'correction' });

  const ledgerTab = [...host.querySelectorAll('[role="tab"]')].find(b => b.textContent === 'القيود') as HTMLButtonElement;
  await act(async () => { ledgerTab.click(); await new Promise(r => setTimeout(r, 20)); });
  expect(calls.some(c => c.url.includes('/billing/invoices/' + ID + '/ledger'))).toBe(true);
  expect(host.textContent).toContain('ذمم الأسر');
});

// قرار أحمد 4 Dec 2026: قسم «أرصدة متاحة» — كل رصيد بسطر (المبلغ والتاريخ و«إضافة»)، وبيختفي خالص لو مفيش أرصدة.
const lot = (over: Record<string, unknown> = {}) => ({ id: 'L1', source_type: 'credit_note', reference: 'CN/2026/00012', original_amount: 30000, balance: 30000, reserved: 0, available: 30000, created_at: '2026-11-20T09:00:00.000Z', ...over });
// قرار 7 ديسمبر 2026: أقصى مبلغ للتطبيق بقى بياخد المتبقي على الفاتورة في الحساب، فالـfixture لازم يسمح
// بـ300.00 (لوت 30000) — غير كده الزرار بيفتح على المتبقي الحقيقي (5.00).
const withLots = (lots: unknown[]) => issued({ remaining: 90000, balances: { currency: 'USD', balance: 30000, reserved: 0, available: 30000, max_apply: 30000, lots }, actions: { ...issued().actions, apply_credit: { visible: true, allowed: true } } });

it('فاتورة صادرة بأرصدة: القسم ظاهر بالمبلغ والتاريخ وزرار «إضافة»، والزرار يفتح الفورم ويحط المبلغ', { timeout: 20000 }, async () => {
  await open(withLots([lot()]));
  const section = host.querySelector('section.invoice-credit-lots')!;
  expect(section).toBeTruthy();
  expect(section.getAttribute('aria-label')).toBe('أرصدة متاحة');
  expect(section.textContent).toContain('CN/2026/00012');
  expect(section.textContent).toContain('300.00 USD');
  expect(section.querySelector('time')?.textContent).toContain('2026');
  const add = [...section.querySelectorAll('button')].find(b => b.textContent === 'إضافة') as HTMLButtonElement;
  expect(add.disabled).toBe(false);
  await act(async () => { add.click(); });
  const form = host.querySelector('form[aria-label="استخدام رصيد الأسرة"]')!;
  expect(form).toBeTruthy();
  expect((form.querySelector('input') as HTMLInputElement).value).toBe('300.00');
});

it('مسودة بأرصدة: نفس القسم ظاهر', { timeout: 20000 }, async () => {
  await open({ draft: { id: '01M8ZKTKX8X225JVQSEYE2SSG0', family_id: FAM, reference: null, period_start: '2026-11-01', period_end: '2026-12-01', due_date: '2026-11-05', currency: 'USD', subtotal: 1000, discount_total: 0, total: 1000, family_name: 'أسرة محمد', lines: [] },
    actions: { edit_draft: { visible: true, allowed: true }, confirm_draft: { visible: true, allowed: true }, cancel_draft: { visible: true, allowed: true }, apply_credit: { visible: true, allowed: true } },
    balances: { currency: 'USD', balance: 30000, reserved: 0, available: 30000, max_apply: 30000, lots: [lot()] }, payments: null, credit_notes: null, chatter: [], notes: [] });
  expect(host.querySelector('section.invoice-credit-lots')).not.toBeNull();
  expect(host.textContent).toContain('أرصدة متاحة');
});

it('مفيش أرصدة: القسم مش موجود خالص', { timeout: 20000 }, async () => {
  await open(withLots([]));
  expect(host.querySelector('section.invoice-credit-lots')).toBeNull();
  expect(host.textContent).not.toContain('أرصدة متاحة');
  expect(host.textContent).toContain('رصيد الأسرة');
});

// QA 5 Dec 2026: سطر شارة المراجعة كان مكتوب «ات راجعت في …» والصح «اتراجعت في …».
it('سطر المراجعة يقرأ «اتراجعت في» ومش «ات راجعت»', { timeout: 20000 }, async () => {
  await open(issued({ review: { reviewed_at: '2026-12-05T09:00:00.000Z', reviewer_name: 'منى', note: null } }));
  const line = host.querySelector('p.hint[role="status"]')!;
  expect(line.textContent).toContain('اتراجعت في');
  expect(host.textContent).not.toContain('ات راجعت');
});

// قرار 7 ديسمبر 2026 بعد القياس: السطر المشترك خلّى «إرجاع لمسودة» بلا سطر، وقارئ الشاشة كان بيسمع
// سبب زرار على زرار تاني. كل زرار مقفول بقى ليه سطره وربطه لوحده — النص بيتكرر على قد الأزرار، وده مقصود.
it('فاتورة مسددة: كل زرار مقفول ليه سطره وربطه لوحده', { timeout: 20000 }, async () => {
  await open(issued({
    invoice: { ...issued().invoice, status: 'paid' },
    actions: { ...issued().actions, record_payment: { visible: true, allowed: false, reason: 'الفاتورة مسددة.' }, apply_credit: { visible: true, allowed: false, reason: 'الفاتورة مسددة.' } },
    balances: { currency: 'USD', balance: 30000, reserved: 0, available: 30000, max_apply: 30000, lots: [lot()] },
  }));
  const hits = (host.textContent ?? '').match(/الفاتورة مسددة\./g) ?? [];
  // تلات أزرار مقفولة بنفس السبب: «تسجيل دفعة»، «تطبيق رصيد»، و«استخدام الرصيد» — تلات سطور، واحد لكل زرار.
  expect(hits.length).toBe(3);
  const buttons = [...host.querySelectorAll<HTMLButtonElement>('button[aria-describedby]')].filter(b => b.disabled);
  const ids = buttons.map(b => b.getAttribute('aria-describedby')!);
  expect(new Set(ids).size).toBe(ids.length);
  // كل زرار بيشاور على السطر بتاعه (مش سطر زرار تاني)، وكل سطر بيقول سبب حقيقي.
  for (const b of buttons) expect(document.getElementById(b.getAttribute('aria-describedby')!)!.textContent!.trim().length).toBeGreaterThan(0);
});

// شريط حالة الفاتورة (بند 1 من قايمة إصدار الفاتورة): الحالات الخمسة في سطر واحد والحالية مضغوطة،
// والأزرار بتتغير بحسب الحالة.
it('شريط الحالة بيعلّم الحالة الحالية وأزرارها بس', { timeout: 20000 }, async () => {
  await open(issued());
  const states = [...host.querySelectorAll('.wahy-form-state')];
  // قرار أحمد 7 ديسمبر 2026: الأسهم لدورة حياة المستند بس، وشارة التسوية اتشالت من الشريط (مكرّرة مع الشريط المايل).
  expect(states.map(s => s.textContent)).toEqual(['مسودة', 'صادرة']);
  expect(states.filter(s => s.className.includes('active')).map(s => s.textContent)).toEqual(['صادرة']);
  expect(host.querySelector('.wahy-form-status-badge')).toBeNull();
  expect(host.querySelector('.wahy-form-state.active')?.getAttribute('aria-current')).toBe('step');
  // الأزرار على نفس سطر الحالة
  const bar = host.querySelector('.wahy-form-statusbar')!;
  expect([...bar.querySelectorAll('button')].map(b => b.textContent)).toContain('تسجيل دفعة');
  expect([...bar.querySelectorAll('button')].map(b => b.textContent)).not.toContain('إصدار الفاتورة');
});

// شريط الركن: مكوّن كلود المشترك (`web/ribbon/StateRibbon`)، والنص والدرجة من `invoiceRibbonState`
// — الشاشة مالهاش منطق حالة ولا نص مكتوب فيها (قرار المنسق 7 ديسمبر 2026).
it('شريط الركن: «مسددة جزئيًا» على صادرة جزئية، ابن مباشر للكارت، والدرجة success-soft', { timeout: 20000 }, async () => {
  await open(issued());
  const ribbon = host.querySelector('.state-ribbon')!;
  expect(ribbon).not.toBeNull();
  expect(ribbon.textContent).toBe('مسددة جزئيًا');
  expect(ribbon.getAttribute('data-tone')).toBe('success-soft');
  expect(ribbon.getAttribute('aria-label')).toBe('حالة الدفع: مسددة جزئيًا');
  expect(ribbon.parentElement?.className).toContain('wahy-form-sheet');
});

it('شريط الركن: تغطية الإشعار الدائن بتظهر في نص الشريط', { timeout: 20000 }, async () => {
  await open(issued({ credit_note_reduction: 150 }));
  expect(host.querySelector('.state-ribbon')?.textContent).toBe('مسددة جزئيًا بإشعار دائن');
});

it('شريط الركن: «مسددة بالكامل» على مدفوعة، و«ملغاة» على ملغاة', { timeout: 20000 }, async () => {
  const paid = issued();
  await open({ ...paid, invoice: { ...(paid.invoice as Record<string, unknown>), status: 'paid', settlement: 'settled_in_full' } });
  expect(host.querySelector('.state-ribbon')?.textContent).toBe('مسددة بالكامل');
  expect(host.querySelector('.state-ribbon')?.getAttribute('data-tone')).toBe('success');
});

it('شريط الركن: «ملغاة» بدرجة danger', { timeout: 20000 }, async () => {
  const page = issued();
  await open({ ...page, invoice: { ...(page.invoice as Record<string, unknown>), status: 'void' } });
  expect(host.querySelector('.state-ribbon')?.textContent).toBe('ملغاة');
  expect(host.querySelector('.state-ribbon')?.getAttribute('data-tone')).toBe('danger');
});

it('شريط الركن: المسودة وغير المسددة مفيش ليهم شريط خالص', { timeout: 20000 }, async () => {
  await open(issued({ invoice: { ...(issued().invoice as Record<string, unknown>), status: 'open', settlement: 'unsettled' } }));
  expect(host.querySelector('.state-ribbon')).toBeNull();
});

it('شريط الركن: المسودة مالهاش شريط', { timeout: 20000 }, async () => {
  await open({ draft: { id: '01M8ZKTKX8X225JVQSEYE2SSG0', family_id: FAM, reference: null, period_start: '2026-11-01', period_end: '2026-12-01', due_date: '2026-11-05', currency: 'USD', subtotal: 1000, discount_total: 0, total: 1000, status: 'draft', family_name: 'أسرة محمد', lines: [], returned: false },
    actions: { edit_draft: { visible: true, allowed: true }, confirm_draft: { visible: true, allowed: true }, cancel_draft: { visible: true, allowed: true }, note: { visible: false } } });
  expect(host.querySelector('.state-ribbon')).toBeNull();
});


it('hosted invoice draft separates generic record commands from the workflow header', { timeout: 20000 }, async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const page = {
    draft: { id: ID, family_id: FAM, reference: null, period_start: '2026-11-01', period_end: '2026-12-01', due_date: '2026-12-10', currency: 'USD', subtotal: 1000, discount_total: 0, total: 1000, status: 'draft', family_name: 'أسرة محمد', lines: [] },
    actions: { edit_draft: { visible: true, allowed: true }, confirm_draft: { visible: true, allowed: true }, cancel_draft: { visible: true, allowed: true }, delete_draft: { visible: true, allowed: true } },
    balances: null, payments: null, credit_notes: null, chatter: [], notes: [],
  };
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(page), { status: 200, headers: { 'content-type': 'application/json' } }));
  vi.stubGlobal('fetch', fetch);
  const { InvoicePageScreen } = await import('../../modules/billing/ui/invoice/InvoicePageScreen');
  const { PanelHost } = await import('../shell/ControlPanel');
  const edit = vi.fn(), close = vi.fn();
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<PanelHost page="billing" args={{record:ID}} familyId={ID} onNavigate={()=>{}}>
    <InvoicePageScreen me={{ user: { role: 'admin' }, permissions: ['billing.read','billing.recordPayment'] } as never} id={ID} onClose={close} onEditDraft={edit}/>
  </PanelHost>));
  await vi.waitFor(()=>expect(host.querySelector('.control-panel-fallback')).toBeNull());
  await vi.waitFor(()=>expect(host.querySelector('.wahy-odoo-panel')?.textContent).toContain('تعديل المسودة'));
  expect(host.querySelector('.o_control_panel_breadcrumbs_actions summary[aria-label="إجراءات السجل"]')).not.toBeNull();
  expect(host.querySelector('.wahy-odoo-actions summary[aria-label="إجراءات السجل"]')).toBeNull();
  const header = host.querySelector('.wahy-form-statusbar')!;
  expect(header.textContent).toContain('إصدار الفاتورة');
  expect(header.textContent).toContain('إلغاء المسودة');
  expect(header.textContent).not.toContain('تعديل المسودة');
  expect(header.textContent).not.toContain('إخفاء المسودة');
  expect(header.textContent).not.toContain('إغلاق');
  await act(async()=>button('تعديل المسودة')!.click());
  expect(edit).toHaveBeenCalledWith(FAM,ID);
  await act(async()=>host.querySelector<HTMLElement>('summary[aria-label="إجراءات السجل"]')!.click());
  const hide = [...document.querySelectorAll<HTMLButtonElement>('.row-menu-panel button')].find(b=>b.textContent==='إخفاء المسودة')!;
  await act(async()=>hide.click());
  expect(host.textContent).toContain('الإخفاء بيشيل المسودة من القايمة');
  expect(fetch.mock.calls.filter(c=>c[1]?.method==='DELETE')).toHaveLength(0);
});
