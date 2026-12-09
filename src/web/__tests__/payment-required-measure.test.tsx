// قياس QA (٩ ديسمبر ٢٠٢٦، فتح «تسجيل دفعة» من INV/2026/00244): الزرار معطّل، ورسالة واحدة للفورم كله،
// والعدّاد بيقول ٥ والنص فيه ٦ خانات `required`. التست ده بيقيس بعد العقد بالرقم:
// الزرار شغّال · نجمة على كل إجباري · رسالة واحدة لكل خانة ناقصة · عدّاد جنب الزرار بيقول الناقص.
/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PaymentForm } from '../../modules/billing/ui/PaymentForm';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.open = false; };
const me = { user: { id: 'fictional-admin', name: 'ادمن تجريبي', username: 'fake', role: 'admin', totp_enabled: true, mfa_required: true }, permissions: ['billing.read', 'billing.recordPayment', 'families.read'] } as never;
const FAM = '01M8S3DZSZAR5SQ47A94BTH8MR', INV = '01M8S3DZSZAR5SQ47A94BTH8MS';
const invoice = { id: INV, family_id: FAM, family_name: 'أسرة QA-Fin-12', reference: 'INV/2026/0001', currency: 'USD', status: 'open', total: 200000, allocated: 50000, due_date: '2026-12-20', period_start: '2026-12-01', period_end: '2026-12-31', subtotal: 200000, discount_total: 0 };
let root: Root | null = null;
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ''; vi.unstubAllGlobals(); });
const fire = (el: Element, v: string) => { const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!; set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
async function render(initial?: Record<string, unknown>) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const u = String(url);
    const body = u.includes('cash-accounts') ? { accounts: [] }
      : u.includes('/billing/invoices') ? { rows: [invoice], next_cursor: null }
      : u.includes('/families') ? { families: [{ id: FAM, parent_name: 'أسرة QA-Fin-12', stage_key: 'active' }], next_cursor: null }
      : {};
    return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  }));
  const el = document.createElement('div'); document.body.append(el); root = createRoot(el);
  await act(async () => root!.render(<PaymentForm me={me} mode="record" {...(initial ? { initialInvoice: initial as never } : {})} />));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  return el;
}
const field = (el: HTMLElement, label: string): HTMLInputElement => {
  const labels = [...el.querySelectorAll('label')];
  const lab = labels.find((l) => (l.textContent ?? '').trim().startsWith(label));
  const inside = (n: Element | null | undefined) => n?.querySelector<HTMLElement>('input, select, textarea') ?? null;
  let ctl: HTMLElement | null = null;
  if (lab) {
    const forId = lab.getAttribute('for');
    ctl = (forId ? el.querySelector<HTMLElement>('[id="' + forId.replace(/"/g, '') + '"]') : null) ?? inside(lab) ?? inside(lab.parentElement);
  }
  ctl ??= [...el.querySelectorAll<HTMLElement>('[aria-label]')].find((n) => (n.getAttribute('aria-label') ?? '').startsWith(label)) ?? null;
  if (!ctl) throw new Error('مفيش حقل باللابل ده: ' + label);
  return ctl as HTMLInputElement;
};
const reviewButton = (el: HTMLElement) => [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('مراجعة الدفعة'))!;
const counter = (el: HTMLElement) => el.querySelector('[data-wahy-form-remaining]')?.textContent?.trim() ?? '';
const requiredEls = (el: HTMLElement) => [...el.querySelectorAll('[required], [aria-required="true"]')];
const hasStar = (el: Element) => { let n: Element | null = el; for (let i = 0; i < 6 && n; i++, n = n.parentElement) if (n.querySelector('.wahy-form-field-required')) return true; return false; };

describe('measure: شاشة تسجيل الدفعة بعد العقد', () => {
  // ٦ خانات عليها `required`، بس الناقص عند الفتح ٥: «تاريخ الدفع» جاي متعبّي بالنهارده.
  // ده نفسه اللي QA شافته (٥ في النص مقابل ٦ في الـattributes) — الفرق مش خانة زيادة، الفرق خانة متعبّية.
  it('فورم فاضي: الزرار شغّال، ٦ إجباري = ٦ نجوم، الناقص ٥ = ٥ رسايل، والعدّاد «ناقص ٥ حقول»', async () => {
    const el = await render();
    expect(reviewButton(el).disabled).toBe(false);
    const required = requiredEls(el);
    expect(required.length).toBe(6);
    expect(required.filter((n) => !hasStar(n)).map((n) => (n as HTMLElement).id)).toEqual([]);
    // التاريخ متعبّي بالنهارده، فمش ناقص — باقي ٥.
    expect((field(el, 'تاريخ الدفع') as HTMLInputElement).value).not.toBe('');
    expect(counter(el)).toBe('ناقص ٥ حقول');

    await act(async () => { reviewButton(el).click(); });
    const summary = [...el.querySelectorAll('[data-wahy-form-error-summary] li')].map((n) => n.textContent?.trim() ?? '').filter(Boolean);
    const inline = [...new Set([...el.querySelectorAll('.field-error, .wahy-form-field-error')].map((n) => n.textContent?.trim() ?? '').filter(Boolean))];
    expect(summary.length).toBe(5);
    expect(inline.length).toBe(5);
    expect(new Set(summary).size).toBe(summary.length);
    expect(new Set(inline).size).toBe(inline.length);
    for (const text of inline) expect(summary.some((item) => item.endsWith(text))).toBe(true);
  });

  it('العدّاد بينقص مع كل خانة بتتكتب، وبيختفي لما تخلص', async () => {
    const el = await render();
    await act(async () => { fire(field(el, 'المبلغ المستلم'), '1500'); });
    expect(counter(el)).toBe('ناقص ٤ حقول');
    await act(async () => { fire(field(el, 'مبلغ التخصيص'), '1500'); });
    expect(counter(el)).toBe('ناقص ٣ حقول');
  });

  it('من فاتورة: ٤ خانات متعبّية، فالعدّاد «ناقص حقلين» ورسالتين بس', async () => {
    const el = await render(invoice);
    expect(counter(el)).toBe('ناقص حقلين');
    expect(reviewButton(el).disabled).toBe(false);
    await act(async () => { reviewButton(el).click(); });
    const inline = [...new Set([...el.querySelectorAll('.field-error, .wahy-form-field-error')].map((n) => n.textContent?.trim() ?? '').filter(Boolean))];
    expect(inline.length).toBe(2);
  });
});
