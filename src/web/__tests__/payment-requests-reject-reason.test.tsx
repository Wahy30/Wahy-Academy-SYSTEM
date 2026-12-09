// ٩ ديسمبر ٢٠٢٦: سبب الرفض بقى بحث مشترك. التست بيقيس اللي الموظف بيشوفه:
// الخيارات بتضيق بالكتابة، السبب المختار بيروح في جسم الطلب، وبعد الإرسال الصف بيعرض السبب ده.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PaymentRequests } from '../../modules/billing/ui/PaymentRequests';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { Me } from '../api';
import { chooseSearchOption, searchOptions } from './helpers/search-select';

const response = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
const me: Me = { user: { id: 'fictional-user', name: 'اسم تجريبي', username: 'fictional', role: 'owner', totp_enabled: true, mfa_required: false }, permissions: Object.keys(ROLE_GRANTS.owner) };
let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const settle = async () => { await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const click = async (label: string) => { const b = [...host.querySelectorAll<HTMLButtonElement>('button')].find(x => x.textContent === label); expect(b, label).toBeDefined(); await act(async () => b!.click()); };
const shown = () => searchOptions(host).map(o => o.textContent ?? '');
const row = (status: string, reason: string | null) => ({ id: '01JABCDEFGHJKMNPQRSTVWXYZ1', family_id: '01JABCDEFGHJKMNPQRSTVWXYZ2', amount: 500, currency: 'EGP', paid_at: '2026-12-08T10:00:00Z', created_at: '2026-12-08T09:00:00Z', status, created_by: 'user:other-operator', reason_code: reason, confirmed_payment_id: null, family_name: 'أسرة تجريبية', allocations: [{ invoice_id: '01JABCDEFGHJKMNPQRSTVWXYZ0', amount: 500 }] });

it('رفض طلب دفع: نبحث عن السبب، نختاره، السبب بيروح في الطلب وبيبان على الصف بعده', async () => {
  const posts: string[] = []; const urls: string[] = [];
  let rejected = false;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const p = new URL(String(url), 'https://fictional.test').pathname; urls.push(p + ' ' + (init?.method ?? 'GET'));
    if (p === '/api/billing/rejection-reasons') return response({ rows: [
      { code: 'wrong_amount', label: 'المبلغ غلط', active: true, requires_note: false },
      { code: 'duplicate_request', label: 'طلب مكرر', active: true, requires_note: false }] });
    if (p.startsWith('/api/billing/payment-requests') && (init?.method ?? 'GET') === 'GET') return response({ rows: [rejected ? row('rejected', 'wrong_amount') : row('pending', null)], next_cursor: null, total: 1 });
    if (p.endsWith('/reject')) { posts.push(String(init?.body ?? '')); rejected = true; return response({ request_id: '01JABCDEFGHJKMNPQRSTVWXYZ1', status: 'rejected', confirmed_payment_id: null }); }
    return response({ items: [] });
  }));
  await act(async () => root.render(<PaymentRequests me={me} familyName={(_id, fromRow) => fromRow ?? 'أسرة تجريبية'} onChanged={() => {}} status="" onStatus={() => {}} />));
  await settle(); await settle();
  await vi.waitFor(() => { expect(host.textContent, urls.join(' | ')).toContain('أسرة تجريبية'); });
  await click('رفض');
  const label = [...document.querySelectorAll('label')].find(x => (x.textContent ?? '').trim() === 'سبب الرفض');
  const box = (label?.control ?? label?.querySelector<HTMLInputElement>('input')) as HTMLInputElement | undefined;
  expect(box, 'حقل سبب الرفض').toBeTruthy();
  await act(async () => { box!.focus(); });
  await vi.waitFor(() => { expect(shown()).toEqual(['المبلغ غلط', 'طلب مكرر']); });
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box!, 'المبلغ'); box!.dispatchEvent(new Event('input', { bubbles: true })); });
  await vi.waitFor(() => { expect(shown()).toEqual(['المبلغ غلط']); });
  await chooseSearchOption(host, box!, 'wrong_amount');
  await click('رفض الطلب');
  await vi.waitFor(() => { expect(posts.length).toBe(1); });
  expect(JSON.parse(posts[0]).reason_code).toBe('wrong_amount');
  // بعد الإرسال: الصف بيعرض السبب اللي اتختار (من تفاصيل الصف).
  await settle(); await settle();
  await click('التفاصيل');
  await vi.waitFor(() => { expect(host.textContent).toContain('سبب الرفض: المبلغ غلط'); });
});
