// عيب QA R-49 (٩ ديسمبر ٢٠٢٦): `#/ledgerAudit` كان سجل بيتقرأ بالعين — مفيش مستخدم ولا نوع حدث ولا فترة ولا بحث.
// التست ده بيثبت إن الفلاتر موجودة على الشاشة، وإن تغييرها بيغيّر عنوان الطلب (والفلترة على السيرفر).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me, Role } from '../api';
import { LedgerAudit, auditPath, type AuditEvent } from '../../modules/billing/ui/LedgerAudit';

// صلاحيات صريحة زي التست الأصلي للشاشة: `billing.readLedger` هي شرط فتح السجل.
const me = (role: Role): Me => ({ user: { id: 'fake-' + role, name: 'حساب تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: true }, permissions: ['billing.read', 'billing.recordPayment', 'billing.readLedger', 'account.self'] });
const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
const ev = (o: Partial<AuditEvent> = {}): AuditEvent => ({ id: 'e1', at: '2026-12-01T10:00:00.000Z', actor: 'user:u_owner', actor_name: 'مالك تجريبي', entity: 'payments', action: 'create', source_code: null, account_code: null, before: null, after: { amount: 15000 }, ...o });

describe('فلاتر سجل المراجعة (R-49)', () => {
  let host: HTMLDivElement, root: Root, fetch: ReturnType<typeof vi.fn>, events: AuditEvent[];
  const urls = () => fetch.mock.calls.map(([u]) => String(u));
  // الليبل بيحتوي الـselect وخياراته، فالمقارنة بالبادئة مش بالتساوي.
  const label = (text: string) => Array.from(host.querySelectorAll('label')).find(l => (l.textContent ?? '').trim().startsWith(text));
  const select = (text: string) => (label(text) as HTMLLabelElement | undefined)?.control as HTMLSelectElement | undefined;
  async function choose(text: string, value: string) {
    const el = select(text); expect(el, text).toBeDefined();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value);
      el!.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div'); document.body.append(host); root = createRoot(host); events = [ev({})];
    fetch = vi.fn(async (url: string) => {
      const p = new URL(url, 'https://fictional.test').pathname;
      if (p === '/api/billing/ledger/audit/actors') return json({ actors: [{ value: 'u_owner', name: 'مالك تجريبي', count: 3 }] });
      if (p === '/api/billing/ledger/audit') return json({ events, next_cursor: null, total: events.length ? 12 : 0 });
      return json({ rows: [] });
    });
    vi.stubGlobal('fetch', fetch);
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

  it('عنوان الطلب بيحمل الفلاتر كلها، ومن غيرها بيبقى الصفحة الأولى بس', () => {
    expect(auditPath({ after: null, search: '', entity: '', actor: '', from: '', to: '' })).toBe('/billing/ledger/audit?limit=50');
    const full = auditPath({ after: '2026-12-01T10:00:00.000Z|e1', search: 'PAY/2026/00174', entity: 'payments', actor: 'u_owner', from: '2026-12-01', to: '2026-12-09' }, 25);
    for (const part of ['limit=25', 'entity=payments', 'actor=u_owner', 'from=2026-12-01', 'to=2026-12-09', 'after=2026-12-01T10%3A00%3A00.000Z%7Ce1']) expect(full).toContain(part);
    expect(full).toContain('q=PAY%2F2026%2F00174');
  });

  it('الشاشة بتعرض فلتر المستخدم ونوع الحدث والفترة وبحث، وتغيير الفلتر بيغيّر الطلب', async () => {
    await act(async () => root.render(<LedgerAudit me={me('owner')} />));
    // البحث والفلترة ظاهرين للمالك (مش سجل عريان زي العيب الأصلي).
    for (const l of ['المستخدم', 'نوع الحدث', 'من تاريخ', 'إلى تاريخ']) expect(label(l), l).toBeDefined();
    expect(host.querySelector('input[type="search"],input[placeholder="رقم الفاتورة أو اسم المستخدم أو السبب"]')).not.toBeNull();
    expect(urls().some(u => u.includes('/api/billing/ledger/audit?limit=50'))).toBe(true);
    // عدد الأحداث المطابقة من السيرفر (العدّ على الفلتر كله، مش الصفحة).
    expect(host.textContent).toContain('عدد الأحداث المطابقة');
    expect(host.textContent).toContain('12');
    // «نوع الحدث» = الدفعات ⇒ الطلب الجاي بيحمل entity=payments.
    await choose('نوع الحدث', 'payments');
    expect(urls().some(u => u.includes('entity=payments'))).toBe(true);
    // «المستخدم» من قاموس الأسماء (اسم عربي، مش معرّف خام) ⇒ actor=u_owner.
    expect(select('المستخدم')!.textContent).toContain('مالك تجريبي');
    await choose('المستخدم', 'u_owner');
    expect(urls().some(u => u.includes('actor=u_owner'))).toBe(true);
  });

  it('سجل فاضي بفلتر بيقول «مفيش أحداث مطابقة» مش «مفيش تغييرات مسجلة»', async () => {
    events = [];
    await act(async () => root.render(<LedgerAudit me={me('owner')} />));
    expect(host.textContent).toContain('مفيش تغييرات مسجلة');
    await choose('نوع الحدث', 'payments');
    expect(host.textContent).toContain('مفيش أحداث مطابقة للفلاتر');
  });
});
