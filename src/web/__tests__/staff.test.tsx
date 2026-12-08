import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canOpenPage } from '../access';
import type { Me, Role } from '../api';
import { Staff } from '../../modules/billing/ui/Staff';
import { PanelHost } from '../shell/ControlPanel';
import { pickDay } from './date-picker-helpers';
const perms = ['payroll.read', 'payroll.manage', 'billing.read', 'billing.recordPayment', 'account.self'];
const me = (role: Role, permissions = perms): Me => ({ user: { id: 'fictional-' + role, name: 'تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: true }, permissions });
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const departments = { departments: [{ code: 'administration', label_ar: 'الإدارة', active: 1 }, { code: 'sales', label_ar: 'المبيعات', active: 1 }] };
const members = { members: [{ id: 'st_1', user_id: null, teacher_id: null, display_label: 'عامل تجريبي', department_code: 'administration', department_label: 'الإدارة', active: 1, phone: '+201000000000', job_title: 'محاسب', hire_date: '2026-01-15', version: 3, anonymized_at: null }] };
function mock() {
  const calls: { url: string; method: string; body: unknown }[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ url: String(url), method, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (method === 'POST') return json({ id: 'st_new', version: 1 }, 201);
    if (String(url).startsWith('/api/billing/departments')) return json(departments);
    if (String(url).startsWith('/api/billing/staff-members')) return json(members);
    return json({});
  });
  vi.stubGlobal('fetch', fetch);
  return { fetch, calls };
}
describe('شاشة العاملين', () => {
  let host: HTMLDivElement, root: Root;
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  const button = (text: string) => Array.from(host.querySelectorAll('button')).find((b) => b.textContent === text);
  // الشاشة بتعلن شريطها والحاوية هي اللي بترسمه — فالتست لازم يركّب الحاوية ويستنى الشريط.
  const waitForToolbar = () => vi.waitFor(async () => { await act(async () => {}); expect(host.querySelector('.wahy-odoo-panel input[type="search"]')).not.toBeNull(); });
  it('بتفتح للمالك والأدمن والمحاسب، ومش بتفتح للمدرس', () => {
    expect(canOpenPage(me('owner'), 'staff')).toBe(true);
    expect(canOpenPage(me('admin'), 'staff')).toBe(true);
    expect(canOpenPage(me('teacher', ['payroll.read']), 'staff')).toBe(false);
  });
  it('بتعرض بطاقة العامل بكل خاناتها من القسم المختار', async () => {
    const { calls } = mock();
    await act(async () => root.render(<PanelHost page="staff" args={{}} onNavigate={() => {}}><Staff me={me('owner')} /></PanelHost>));
    await waitForToolbar();
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(host.textContent).toContain('عامل تجريبي');
    expect(host.textContent).toContain('محاسب');
    expect(host.textContent).toContain('+201000000000');
    const table=host.querySelector('table[aria-label="العاملين"]')!;expect(table).not.toBeNull();expect(table.closest('[role="region"]')?.getAttribute('tabindex')).toBe('0');expect([...table.querySelectorAll('th[scope="col"]')].map(h=>h.textContent)).toEqual(['الاسم','الوظيفة','التليفون','تاريخ التعيين','الحالة','إجراءات']);expect(table.querySelector('td[dir="ltr"]')?.textContent).toBe('+201000000000');expect(button('تعديل')).toBeTruthy();
    expect(calls.some((c) => c.url.includes('/billing/staff-members?department=administration'))).toBe(true);
  });
  it('إضافة عامل: الزرار شغال مع اسم ناقص، بيرجّع التركيز للاسم، ومفيش POST', async () => {
    const { calls } = mock();
    await act(async () => root.render(<PanelHost page="staff" args={{}} onNavigate={() => {}}><Staff me={me('owner')} /></PanelHost>));
    await waitForToolbar();
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    await act(async () => button('إضافة عامل')!.click());
    const save = button('إضافة العامل')!;
    expect(save.disabled).toBe(false);
    await act(async () => save.click());
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    expect(host.textContent).toContain('اكتب اسم العامل.');
    const form = host.querySelector('form')!;
    expect(form.contains(document.activeElement)).toBe(true);
  });
  it('تغيير القسم مبيقفلش فورم الإضافة (QA 5 ديسمبر: الفورم كان بيختفي أول ما تختار القسم)', async () => {
    mock();
    await act(async () => root.render(<PanelHost page="staff" args={{}} onNavigate={() => {}}><Staff me={me('owner')} /></PanelHost>));
    await waitForToolbar();
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    await act(async () => button('إضافة عامل')!.click());
    const select = host.querySelector('select')!;
    const setSel = (el: HTMLSelectElement, v: string) => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('change', { bubbles: true })); };
    await act(async () => { setSel(select, 'sales'); });
    await act(async () => { await Promise.resolve(); });
    expect(host.querySelector('form')).not.toBeNull();
    expect(host.querySelector('form')!.textContent).toContain('عامل جديد');
    expect(select.value).toBe('sales');
  });
  it('إضافة عامل مكتمل بيبعت البودي الصح للقسم المختار', async () => {
    const { calls } = mock();
    await act(async () => root.render(<PanelHost page="staff" args={{}} onNavigate={() => {}}><Staff me={me('owner')} /></PanelHost>));
    await waitForToolbar();
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    await act(async () => button('إضافة عامل')!.click());
    const form = host.querySelector('form')!;
    const inputs = Array.from(form.querySelectorAll('input'));
    const set = (el: HTMLInputElement, v: string) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
    await act(async () => { set(inputs[0]!, 'عامل جديد'); set(inputs[1]!, 'مسؤول'); set(inputs[2]!, '+201111111111'); });
    // رسالة أحمد ٨ ديسمبر ٢٠٢٦ ٢:٣٥ م: تاريخ التعيين بقى PICKER — بنفتحه ونختار اليوم.
    const hireTrigger=[...form.querySelectorAll<HTMLButtonElement>('button[data-date-field]')].find(b=>b.closest('label,div,section')?.textContent?.includes('تاريخ التعيين'))??form.querySelector<HTMLButtonElement>('button[data-date-field]')!;
    await pickDay(host, hireTrigger, '2026-02-01');
    await act(async () => button('إضافة العامل')!.click());
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.url).toBe('/api/billing/staff-members');
    // QA 5 ديسمبر (P1): السيرفر بيطلب user_id/teacher_id صريحين — من غيرهم الطلب بيرجع 400 «خانة مطلوبة»
    // حتى لو الصلاحية تمام. الفورم بيبعتهم null (عامل مش مربوط بحساب ولا مدرس).
    expect(post.body).toEqual({ user_id: null, teacher_id: null, department_code: 'administration', display_label: 'عامل جديد', job_title: 'مسؤول', phone: '+201111111111', hire_date: '2026-02-01', active: 1 });
  });
});
