// 8 ديسمبر 2026 — قرار المالك: أي عنصر مؤقت جوه الشاشة (فورم/حوار) بيدخل الهيستوري، والرجوع بيقفله
// ويفضل على الشاشة. فيه تعديل غير محفوظ ⇒ يسأل بنفس كومبوننت التأكيد قبل ما يضيّعه.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import type { Me } from '../api';
import { Staff } from '../../modules/billing/ui/Staff';
import { TeacherProfile } from '../../modules/teachers/ui/TeacherProfile';
import { PanelHost } from '../shell/ControlPanel';
import type { Profile, TeacherLabels } from '../../modules/teachers/ui/client';

let host: HTMLDivElement, root: Root, pushes: string[], realPush: typeof window.history.pushState;
const showDescriptor = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
const closeDescriptor = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const me = (role: Me['user']['role'], permissions: string[], scopes?: Record<string, string>): Me => ({ user: { id: 'fictional-' + role, name: 'موظف تجريبي', username: 'fictional', role, totp_enabled: true, mfa_required: true }, permissions, ...(scopes ? { scopes } : {}) } as Me);
const owner = me('owner', ['billing.read', 'payroll.read', 'payroll.manage', 'billing.recordPayment', 'account.self']);
const admin = me('admin', ['teachers.read', 'teachers.write', 'teachers.availability.write', 'users.read'], { 'teachers.read': 'all', 'teachers.write': 'all', 'teachers.availability.write': 'all' });
const departments = { departments: [{ code: 'administration', label_ar: 'الإدارة', active: 1 }] };
const members = { members: [{ id: 'st_1', user_id: null, teacher_id: null, display_label: 'عامل تجريبي', department_code: 'administration', department_label: 'الإدارة', active: 1, phone: '+201000000000', job_title: 'محاسب', hire_date: '2026-01-01', anonymized_at: null, version: 1 }] };
const stamp = '2026-11-25T12:00:00.000Z';
const PROFILE: Profile = { teacher: { id: 'fictional-teacher', user_id: null, name: 'مدرس تجريبي', gender: 'male', subjects: [], languages: [], max_weekly_minutes: 600, active: true, updated_at: stamp }, availability: [], default_join_url: null } as unknown as Profile;
const LABELS: TeacherLabels = {
  teacher_genders: [{ key: 'male', label: 'ولد', default_label: 'ولد', customized: false }, { key: 'female', label: 'بنت', default_label: 'بنت', customized: false }],
  teacher_subjects: [], teacher_languages: [], teacher_suspend_reasons: [],
};
function mount() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  pushes = [];
  realPush = window.history.pushState.bind(window.history);
  window.history.pushState = ((state: unknown, title: string, url?: string | URL | null) => { pushes.push(String(url)); return realPush(state as never, title, url); }) as typeof window.history.pushState;
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, writable: true, value: function (this: HTMLDialogElement) { this.setAttribute('open', ''); } });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, writable: true, value: function (this: HTMLDialogElement) { this.removeAttribute('open'); } });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const p = String(url);
    if ((init?.method ?? 'GET') === 'GET' && p.includes('/billing/departments')) return json(departments);
    if ((init?.method ?? 'GET') === 'GET' && p.includes('/billing/staff-members')) return json(members);
    return json({});
  }));
}
afterEach(async () => {
  window.history.pushState = realPush;
  if (showDescriptor) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', showDescriptor); else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  if (closeDescriptor) Object.defineProperty(HTMLDialogElement.prototype, 'close', closeDescriptor); else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  await act(async () => root?.unmount()); host?.remove(); vi.unstubAllGlobals();
});
const back = async () => { await act(async () => { window.dispatchEvent(new PopStateEvent('popstate', { state: null })); }); };
const click = async (text: string) => { const b = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((x) => x.textContent === text); expect(b, text).toBeTruthy(); await act(async () => b!.click()); };
const type = async (el: HTMLInputElement, v: string) => { await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }); };
const dialogOpen = () => !!host.querySelector('dialog[open]');

it('شاشة العاملين: الرجوع يقفل فورم الإضافة ويفضل على القايمة', async () => {
  mount();
  await act(async () => root.render(<PanelHost page="staff" args={{}} onNavigate={() => {}}><Staff me={owner} /></PanelHost>));
  await vi.waitFor(async () => { await act(async () => {}); expect(host.querySelector('.wahy-odoo-panel input[type="search"]')).not.toBeNull(); });
  await click('إضافة عامل');
  expect(pushes).toHaveLength(1);
  expect(host.textContent).toContain('عامل جديد');
  await back();
  expect(pushes).toHaveLength(1);
  expect(host.textContent).not.toContain('عامل جديد');
});

it('شاشة العاملين: تعديل غير محفوظ ⇒ الرجوع بيسأل والفورم بيفضل', async () => {
  mount();
  await act(async () => root.render(<PanelHost page="staff" args={{}} onNavigate={() => {}}><Staff me={owner} /></PanelHost>));
  await vi.waitFor(async () => { await act(async () => {}); expect(host.querySelector('.wahy-odoo-panel input[type="search"]')).not.toBeNull(); });
  await click('إضافة عامل');
  const name = Array.from(host.querySelectorAll<HTMLInputElement>('input')).find((el) => el.closest('.billing-form') !== null)!;
  await type(name, 'عامل جديد بالاسم');
  await back();
  expect(dialogOpen()).toBe(true);
  expect(host.textContent).toContain('عامل جديد');
});

it('ملف المدرس: الرجوع يقفل فورم التعديل ويفضل على الملف', async () => {
  mount();
  await act(async () => root.render(<TeacherProfile me={admin} profile={PROFILE} labels={LABELS} busy={false} onSave={() => {}} onSlotSave={() => {}} onSlotDelete={() => {}} onSuspend={() => {}} />));
  await click('تعديل الملف');
  expect(pushes).toHaveLength(1);
  expect(host.textContent).toContain('تعديل ملف المدرس');
  await back();
  expect(pushes).toHaveLength(1);
  expect(host.textContent).not.toContain('تعديل ملف المدرس');
});

it('ملف المدرس: تعديل غير محفوظ ⇒ الرجوع بيسأل والفورم بيفضل', async () => {
  mount();
  await act(async () => root.render(<TeacherProfile me={admin} profile={PROFILE} labels={LABELS} busy={false} onSave={() => {}} onSlotSave={() => {}} onSlotDelete={() => {}} onSuspend={() => {}} />));
  await click('تعديل الملف');
  await type(host.querySelector<HTMLInputElement>('#teacher-name')!, 'مدرس بالاسم الجديد');
  await back();
  expect(dialogOpen()).toBe(true);
  expect(host.textContent).toContain('تعديل ملف المدرس');
});
