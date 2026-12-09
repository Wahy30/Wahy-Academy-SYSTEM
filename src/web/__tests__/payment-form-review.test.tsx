// QA المرحلة 2 (5 ديسمبر): شاشة تسجيل الدفعة — اسم الأسرة والفاتورة في المراجعة، ورسالة التخصيص الأكبر من المتبقي.
/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PaymentForm } from '../../modules/billing/ui/PaymentForm';
import { chooseSearchOption } from '../__tests__/helpers/search-select';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom ما بيعرفهوش showModal/close — بنحاكيه هنا عشان دايلوج التأكيد يفتح في الاختبار.
HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.open = false; };
const me = { user: { id: 'fictional-admin', name: 'ادمن تجريبي', username: 'fake', role: 'admin', totp_enabled: true, mfa_required: true }, permissions: ['billing.read', 'billing.recordPayment', 'families.read'] } as never;
const FAM = '01M8S3DZSZAR5SQ47A94BTH8MR', INV = '01M8S3DZSZAR5SQ47A94BTH8MS';
// ٩ ديسمبر ٢٠٢٦: صف الفاتورة من السيرفر بييجي فيه `family_name` (لقطة الاسم — `billing/service.ts:235`)،
// وبقى هو مصدر اسم الأسرة في الفورم اللي بيتفتح من فاتورة: قايمة الأسر مبقتش بتتحمّل مع فتح الشاشة.
const invoice = { id: INV, family_id: FAM, family_name: 'أسرة QA-Fin-12', reference: 'INV/2026/0001', currency: 'USD', status: 'open', total: 200000, allocated: 50000, due_date: '2026-12-20', period_start: '2026-12-01', period_end: '2026-12-31', subtotal: 200000, discount_total: 0 };
let root: Root | null = null;
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ''; vi.unstubAllGlobals(); });
let posts: unknown[] = [];
const fire = (el: Element, v: string) => { const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!; set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
async function render(opts: { families?: unknown[]; invoice?: Record<string, unknown> } = {}) {
  posts = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (init?.method === 'POST' && u.includes('/billing/payments')) {
      const body = JSON.parse(String(init.body)) as { amount: number; currency: string; allocations: { invoice_id: string; amount: number }[] };
      posts.push(body);
      return new Response(JSON.stringify({ payment_id: INV, reference: 'PAY/2026/00099', amount: body.amount, currency: body.currency, allocations: body.allocations.map((a) => ({ ...a, status: 'partial', invoice_reference: 'INV/2026/0001' })) }), { headers: { 'content-type': 'application/json' } });
    }
    const body = u.includes('cash-accounts') ? { accounts: [] }
      : u.includes('/billing/invoices') ? { rows: [invoice], next_cursor: null }
      : u.includes('/families') ? { families: opts.families ?? [{ id: FAM, parent_name: 'أسرة QA-Fin-12', stage_key: 'active' }], next_cursor: null }
      : {};
    return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  }));
  const el = document.createElement('div'); document.body.append(el); root = createRoot(el);
  await act(async () => root!.render(<PaymentForm me={me} mode="record" initialInvoice={{ ...invoice, ...(opts.invoice ?? {}) } as never} />));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  return el;
}
/**
 * الحقل بيتلاقى من اللابل مهما كان شكل الغلاف: `label for` → الحقل بالمعرّف، لابل ملفوفة → الحقل جوّاها،
 * وبعدها `aria-label`. الهيلبر القديم كان بيفترض إن الحقل جوّه الـ`label` بالحرف، فأول ما الحقل بقى
 * `TextField` مشترك (ليبل بـ`htmlFor` وشقيق) رجع `null` ووقع بـTypeError بدل ما يقول الحقل الناقص.
 */
const field = (el: HTMLElement, label: string): HTMLInputElement | HTMLSelectElement => {
  const labels = [...el.querySelectorAll('label')];
  const lab = labels.find((l) => (l.textContent ?? '').trim().startsWith(label));
  const inside = (root: Element | null | undefined) => root?.querySelector<HTMLElement>('input, select, textarea') ?? null;
  let ctl: HTMLElement | null = null;
  if (lab) {
    const forId = lab.getAttribute('for');
    ctl = (forId ? el.querySelector<HTMLElement>('[id="' + forId.replace(/"/g, '') + '"]') : null) ?? inside(lab) ?? inside(lab.parentElement);
  }
  ctl ??= [...el.querySelectorAll<HTMLElement>('[aria-label]')].find((n) => (n.getAttribute('aria-label') ?? '').startsWith(label)) ?? null;
  if (!ctl) throw new Error('مفيش حقل باللابل ده: ' + label);
  return ctl as HTMLInputElement | HTMLSelectElement;
};

describe('payment form review', () => {
  it('sends only invoice_id and amount for each allocation (no display-only fields)', async () => {
    const el = await render();
    await act(async () => { fire(field(el, 'المبلغ المستلم')!, '1500'); });
    await act(async () => { fire(field(el, 'مبلغ التخصيص')!, '1500'); });
    await act(async () => [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('مراجعة الدفعة'))!.click());
    const confirm = [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'تسجيل الدفعة')!;
    await act(async () => { confirm.click(); await Promise.resolve(); await Promise.resolve(); });
    expect(posts).toHaveLength(1);
    expect((posts[0] as { allocations: unknown[] }).allocations).toEqual([{ invoice_id: INV, amount: 150000 }]);
  });
  it('names the family and the invoice in the review dialog when the form opens from an invoice', async () => {
    const el = await render();
    await act(async () => { fire(field(el, 'المبلغ المستلم')!, '1500'); });
    await act(async () => { fire(field(el, 'مبلغ التخصيص')!, '1500'); });
    const review = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('مراجعة الدفعة'))!;
    await act(async () => review.click());
    expect(el.textContent).toContain('أسرة QA-Fin-12');
    expect((field(el, 'الأسرة') as HTMLInputElement).value).toBe('أسرة QA-Fin-12');
    expect(el.textContent).toContain('INV/2026/0001');
    expect(el.textContent).not.toContain('غير متاح');
  });
  it('الاسم المعروض بيتبع الاختيار الحالي مش لقطة الفاتورة', async () => {
    const other = '01M8S3DZSZAR5SQ47A94BTH8MT';
    const el = await render({ families: [{ id: FAM, parent_name: 'أسرة QA-Fin-12', stage_key: 'active', assignee_id: 'fictional-admin' }, { id: other, parent_name: 'أسرة تانية خالص', stage_key: 'active', assignee_id: 'fictional-admin' }] });
    const box = field(el, 'الأسرة') as HTMLInputElement;
    await act(async () => { box.focus(); await new Promise(r => setTimeout(r, 400)); });
    await act(async () => { await chooseSearchOption(el, box, other); });
    expect((field(el, 'الأسرة') as HTMLInputElement).value).toBe('أسرة تانية خالص');
    expect((field(el, 'الأسرة') as HTMLInputElement).value).not.toBe('أسرة QA-Fin-12');
  });
  it('takes the family name from the invoice when the family is outside the loaded page', async () => {
    const el = await render({ families: [], invoice: { family_name: 'أسرة خارج الصفحة الأولى' } });
    await act(async () => { fire(field(el, 'المبلغ المستلم')!, '1500'); });
    await act(async () => { fire(field(el, 'مبلغ التخصيص')!, '1500'); });
    await act(async () => [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('مراجعة الدفعة'))!.click());
    expect(el.textContent).toContain('أسرة خارج الصفحة الأولى');
    expect(el.textContent).not.toContain('أسرة بدون اسم');
  });
  it('refuses an allocation above the remaining balance and names the remaining amount', async () => {
    const el = await render();
    await act(async () => { fire(field(el, 'المبلغ المستلم')!, '2000'); });
    await act(async () => { fire(field(el, 'مبلغ التخصيص')!, '2000'); });
    const review = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('مراجعة الدفعة'))!;
    await act(async () => review.click());
    expect(el.textContent).toContain('المتبقي');
    expect(el.textContent).toContain('1,500.00');
    expect(el.textContent).not.toContain('السجل في حالة مينفعش معاها الإجراء ده');
  });

  // 8 ديسمبر 2026: مودال تأكيد الدفعة خطوة جوه الشاشة، فبيدخل الهيستوري؛ الرجوع بيقفله والفورم بيفضل زي ما هو.
  it('review dialog closes on back and keeps the typed form', async () => {
    const realPush = window.history.pushState.bind(window.history), pushes: string[] = [];
    window.history.pushState = ((s: unknown, t: string, u?: string | URL | null) => { pushes.push(String(u)); return realPush(s as never, t, u); }) as typeof window.history.pushState;
    try {
      const el = await render();
      await act(async () => { fire(field(el, 'المبلغ المستلم')!, '1500'); });
      await act(async () => { fire(field(el, 'مبلغ التخصيص')!, '1500'); });
      await act(async () => [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('مراجعة الدفعة'))!.click());
      expect(pushes).toHaveLength(1);
      expect(el.querySelector('dialog[open]')).not.toBeNull();
      await act(async () => { window.dispatchEvent(new PopStateEvent('popstate', { state: null })); });
      expect(pushes).toHaveLength(1);
      expect(el.querySelector('dialog[open]')).toBeNull();
    } finally { window.history.pushState = realPush; }
  });
});

// ٩ ديسمبر ٢٠٢٦: الشاشة على عقد الحقول الإجبارية. الملخص فوق الخانات بيسمّي الناقص، ورسالة الخانة
// المحددة (تخصيص أكبر من المتبقي) بتحل محل «إجباري» — فمفيش رسالتين على نفس المشكلة (قاعدة D9).
describe('payment form on the field contract', () => {
  const summary = (el: HTMLElement) => el.querySelector<HTMLElement>('[data-wahy-form-error-summary]');
  const summaryLines = (el: HTMLElement) => [...(summary(el)?.querySelectorAll('a') ?? [])].map(a => a.textContent ?? '');
  const review = (el: HTMLElement) => [...el.querySelectorAll('button')].find(b => b.textContent?.includes('مراجعة الدفعة'))!;

  it('الملخص بيسمّي سطر التوزيع الناقص، ومفيش بانر عام', async () => {
    const el = await render();
    await act(async () => { fire(field(el, 'المبلغ المستلم')!, '1500'); });
    await act(async () => review(el).click());
    expect(summary(el)).not.toBeNull();
    expect(summaryLines(el)).toEqual(['مبلغ التخصيص 1: اكتب مبلغ التخصيص 1.']);
    expect([...el.querySelectorAll('.wahy-form-field-error')].map(n => n.textContent)).toEqual(['اكتب مبلغ التخصيص 1.']);
    expect(el.querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(el.textContent).not.toContain('فيه بيانات مش مقبولة');
  });

  it('تخصيص أكبر من المتبقي: السبب الحقيقي تحت الخانة وفي الملخص، مش «إجباري»', async () => {
    const el = await render();
    await act(async () => { fire(field(el, 'المبلغ المستلم')!, '1500'); });
    await act(async () => { fire(field(el, 'مبلغ التخصيص')!, '2000'); });
    await act(async () => review(el).click());
    const bound = [...el.querySelectorAll('.field-error, .wahy-form-field-error')].map(n => n.textContent ?? '').find(t => t.includes('المبلغ المخصص أكبر من المتبقي'))!;
    expect(bound).toContain('1,500.00');
    expect(summaryLines(el).some(line => line === 'مبلغ التخصيص 1: ' + bound)).toBe(true);
    expect(summary(el)!.textContent).not.toContain('اكتب مبلغ التخصيص 1.');
    expect([...el.querySelectorAll('.field-error, .wahy-form-field-error')].filter(n => n.textContent === bound)).toHaveLength(1);
  });
});
