// ٩ ديسمبر ٢٠٢٦ (أحمد: «كمبوننت عام ونعممه على كله»): الدفعة الأولى من التعميم — قوايم السجلات
// في المرتجعات (الرصيد · المسجّل · الموافقة المستنية). التست بيثبت إن الحقل بقى بحث فعلي:
// تكتب جزء من الاسم فالقايمة بتتفلتر، وصفر نتيجة بيطلع نص مش قايمة فاضية.
// قبل الإصلاح الحقل كان `<select>` — مفيش `combobox` ولا قايمة، فالتست بيفشل.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me } from '../api';
import { Corrections } from '../../modules/billing/ui/Corrections';

const me: Me = { user: { id: 'fictional-owner', name: 'تجريبي', username: 'fake', role: 'owner', totp_enabled: true, mfa_required: true }, permissions: ['billing.read', 'billing.recordPayment', 'settings.manage', 'families.read', 'account.self'] };
const PAY = '01J00000000000000000000001', INV = '01J00000000000000000000009', FAM = '01J00000000000000000000008', ALLOC = '01J00000000000000000000007', LOT = '01J00000000000000000000010', APPROVAL = '01J00000000000000000000011';
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

describe('batch 1: refund pickers search instead of scrolling', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    vi.stubGlobal('fetch', vi.fn(async (u: string) => {
      const url = String(u);
      if (url.includes('/allocations')) return json({ payment: { id: PAY, family_id: FAM, amount: 12000, currency: 'USD', paid_at: '2026-11-30T10:00:00.000Z', kind: 'payment', reversed: false, refunded: 0 }, allocations: [{ id: ALLOC, invoice_id: INV, amount: 12000 }] });
      if (url.includes('/credit')) return json({ lots: [{ id: LOT, family_id: FAM, payment_id: PAY, invoice_id: INV, currency: 'USD', balance: 5000, reference: 'INV-2026-00009' }] });
      if (url.includes('/billing/refund-setup')) return json({ enabled: true, requesters: [{ id: 'fictional-admin', name: 'إدارة تجريبية', role: 'admin' }], pending: [{ id: APPROVAL, payment_id: PAY, amount: 5000, currency: 'USD', reason_code: 'duplicate_payment', approved_by: 'إدارة تجريبية' }] });
      if (url.includes('/billing/overdue')) return json({ currency: 'USD', grace_days: 3, cutoff: '2026-11-27', invoices: [] });
      return json({ families: [], teachers: [], rows: [], next_cursor: null });
    }));
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

  // الحقل بيلاقى من الليبل، والقايمة بتتقري من `aria-controls` بتاعها (portal على المستند، مش جوه الشاشة).
  function box(name: string): HTMLInputElement {
    const label = Array.from(host.querySelectorAll('label')).find((l) => (l.textContent ?? '').trim().startsWith(name));
    const el = (label?.control ?? label?.querySelector<HTMLInputElement>('input')) as HTMLInputElement | null;
    expect(el, 'field ' + name).toBeTruthy();
    return el!;
  }
  const shown = (el: HTMLInputElement): string[] => {
    const listId = el.getAttribute('aria-controls');
    const menu = listId ? document.getElementById(listId) : null;
    return [...(menu?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])].map((o) => o.textContent ?? '');
  };
  async function options(name: string): Promise<string[]> {
    const el = box(name);
    expect(el.getAttribute('role'), name + ' لازم يكون بحث مش select').toBe('combobox');
    if (el.getAttribute('aria-expanded') !== 'true') await act(async () => { el.focus(); });
    return shown(el);
  }
  async function type(name: string, text: string): Promise<string[]> {
    const el = box(name);
    await act(async () => { el.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, text); el.dispatchEvent(new Event('input', { bubbles: true })); });
    return shown(el);
  }

  it('credit lot, recorder and pending approval are all search fields', async () => {
    await act(async () => root.render(<Corrections me={me} />));
    const sec = host.querySelector('[aria-labelledby="refund-h"]')!;
    const pay = sec.querySelector<HTMLInputElement>('input[placeholder="PAY/2026/00001"]')!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(pay, PAY); pay.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => Array.from(sec.querySelectorAll('button')).find((b) => b.textContent === 'هات بيانات الدفعة')!.click());

    // الرصيد: الاسم الطويل بيتفلتر بالكتابة.
    expect(await options('من رصيد الأسرة')).toContainEqual(expect.stringContaining('رصيد 50.00 USD'));
    expect(await type('من رصيد الأسرة', 'INV-2026')).toHaveLength(1);
    expect(await type('من رصيد الأسرة', 'مفيش')).toHaveLength(0);

    // المسجّل: بحث بالاسم، وصفر نتيجة = نص.
    expect(await options('اللي هيسجّل المرتجع')).toEqual(['إدارة تجريبية']);
    expect(await type('اللي هيسجّل المرتجع', 'إدارة')).toEqual(['إدارة تجريبية']);
    expect(await type('اللي هيسجّل المرتجع', 'مفيش')).toHaveLength(0);

    // الموافقة المستنية.
    expect(await options('المرتجع')).toHaveLength(1);
    expect(await type('المرتجع', 'دفعة متكررة')).toHaveLength(1);
  });
});
