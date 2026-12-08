// 8 ديسمبر 2026 — قرار المالك: الرجوع يقفل المحرر ويرجّع للقايمة، لكن ما يضيّعش اللي الموظف كتبه بصمت.
// مفيش تعديل ⇒ يقفل على طول. فيه تعديل ⇒ يسأل بنفس كومبوننت التأكيد؛ «سيب التعديل» يقفل، «رجوع» يكمّل تعديل.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { FamilyContacts } from '../../modules/families/ui/FamilyContacts';
import { FamilyChildren } from '../../modules/families/ui/FamilyChildren';
import { WeeklyAvailability } from '../../modules/teachers/ui/WeeklyAvailability';
import { FamilyDetail } from '../../modules/families/ui/FamilyDetail';
import type { Me, Role } from '../../web/api';
import { ROLE_GRANTS } from '../../contracts/permissions';
import { FAMILY_CATALOGS } from '../../modules/families/ui/client';

let host: HTMLDivElement, root: Root, pushes: string[], realPush: typeof window.history.pushState;
const showDescriptor = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
const closeDescriptor = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
function mount() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  pushes = [];
  realPush = window.history.pushState.bind(window.history);
  window.history.pushState = ((state: unknown, title: string, url?: string | URL | null) => { pushes.push(String(url)); return realPush(state as never, title, url); }) as typeof window.history.pushState;
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, writable: true, value: function (this: HTMLDialogElement) { this.setAttribute('open', ''); } });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, writable: true, value: function (this: HTMLDialogElement) { this.removeAttribute('open'); } });
}
afterEach(async () => {
  window.history.pushState = realPush;
  if (showDescriptor) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', showDescriptor); else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  if (closeDescriptor) Object.defineProperty(HTMLDialogElement.prototype, 'close', closeDescriptor); else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  await act(async () => root?.unmount()); host?.remove(); vi.unstubAllGlobals();
});
const back = async () => { await act(async () => { window.dispatchEvent(new PopStateEvent('popstate', { state: null })); }); };
const button = (text: string, scope: ParentNode = host) => Array.from(scope.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent === text);
const click = async (text: string, scope: ParentNode = host) => { const b = button(text, scope); expect(b, text).toBeTruthy(); await act(async () => b!.click()); };
const type = async (el: HTMLInputElement, v: string) => { await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }); };
const dialog = () => host.querySelector('dialog');

const CONTACT = { id: 'C1', phone_e164: '+201000000001', relation: 'father', has_whatsapp: true, is_primary: true, updated_at: '2026-01-01T00:00:00.000Z' };
const CHILD = { id: 'K1', name: 'يوسف', birth_year: 2016, age_at: null, age_recorded_at: null, level_key: null, goal_key: null, teacher_gender_pref: null, notes: null, updated_at: '2026-01-01T00:00:00.000Z' };
const SLOT = { id: 'S1', weekday: 0, start_local: '16:00', end_local: '18:00', tz: 'Africa/Cairo', updated_at: '2026-01-01T00:00:00.000Z' };
const TEACHER = { id: 'T1', user_id: null, name: 'مدرّس تجريبي', gender: 'male', subjects: [], languages: [], max_weekly_minutes: 600, active: true, updated_at: '2026-01-01T00:00:00.000Z' };

it('أرقام التواصل: الرجوع يقفل المحرر، ولو فيه تعديل بيسأل قبل ما يضيّع الشغل', async () => {
  mount();
  await act(async () => root.render(<FamilyContacts contacts={[CONTACT]} phones writable busy={false} onChange={() => {}} />));
  // مفيش تعديل: يقفل على طول.
  await click('إضافة رقم');
  expect(pushes).toHaveLength(1);
  await back();
  expect(host.querySelector('form.sales-form')).toBeNull();
  expect(dialog()).toBeNull();
  // فيه تعديل: يسأل، والمحرر يفضل مفتوح.
  await click('إضافة رقم');
  await type(host.querySelector<HTMLInputElement>('form.sales-form input[type="tel"]')!, '+201000000002');
  await back();
  expect(dialog()).not.toBeNull();
  expect(host.querySelector('form.sales-form')).not.toBeNull();
  expect(pushes).toHaveLength(3); // فتحتين + مدخل الرجوع اللي اترجع مكانه
  await click('سيب التعديل', dialog()!);
  expect(host.querySelector('form.sales-form')).toBeNull();
});

it('بيانات الطفل: نفس السلوك', async () => {
  mount();
  await act(async () => root.render(<FamilyChildren children={[CHILD]} labels={{ child_levels: [], child_goals: [] } as never} privateFields={false} writable busy={false} onChange={() => {}} />));
  await click('تعديل الطفل');
  expect(pushes).toHaveLength(1);
  await back();
  expect(host.querySelector('form.sales-form')).toBeNull();
  expect(dialog()).toBeNull();
  await click('تعديل الطفل');
  await type(host.querySelector<HTMLInputElement>('form.sales-form input')!, 'يوسف محمد');
  await back();
  expect(dialog()).not.toBeNull();
  expect(host.querySelector('form.sales-form')).not.toBeNull();
  await click('سيب التعديل', dialog()!);
  expect(host.querySelector('form.sales-form')).toBeNull();
});

it('أوقات التدريس: نفس السلوك', async () => {
  mount();
  await act(async () => root.render(<WeeklyAvailability profile={{ teacher: TEACHER, availability: [SLOT] } as never} writable busy={false} onSave={() => {}} onDelete={() => {}} />));
  await click('تعديل الفترة');
  expect(pushes).toHaveLength(1);
  await back();
  expect(host.querySelector('form.coordination-form')).toBeNull();
  expect(dialog()).toBeNull();
  await click('تعديل الفترة');
  const inputs = host.querySelectorAll<HTMLInputElement>('form.coordination-form input');
  await type(inputs[inputs.length - 1]!, '19:00');
  await back();
  expect(dialog()).not.toBeNull();
  expect(host.querySelector('form.coordination-form')).not.toBeNull();
  await click('سيب التعديل', dialog()!);
  expect(host.querySelector('form.coordination-form')).toBeNull();
});

const roleMe = (role: Role): Me => ({ user: { id: 'fake-' + role, name: 'حساب تجريبي', username: 'fake', role, totp_enabled: true, mfa_required: true }, permissions: Object.keys(ROLE_GRANTS[role]) });
const FAM_ID = '01JFAMABCDEFGHJKMNPQRSTVWX';
const CARD = {
  family: { id: FAM_ID, parent_name: 'أسرة تجريبية', stage_key: 'new', assignee_id: 'fake-owner', priority: 'warm', source_key: 'facebook', next_step: 'مكالمة', next_step_at: null, created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z', email: null, country: 'EG', state_city: null, language: 'ar', notes: null, timezone_source: 'auto', anonymized_at: null, merged_into_id: null, deleted_at: null, contact_opt_out: false, out_of_market: false },
  contacts: [], children: [], qualification_answers: [], objections: [],
};

it('بطاقة الأسرة: الرجوع يقفل فورم التعديل، ولو فيه تعديل بيسأل', async () => {
  mount();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(CARD), { status: 200, headers: { 'content-type': 'application/json' } })));
  await act(async () => root.render(<FamilyDetail me={roleMe('owner')} id={FAM_ID} labels={Object.fromEntries(FAMILY_CATALOGS.map((k) => [k, []])) as never} onBack={() => {}} />));
  await act(async () => {});
  await click('تعديل الأسرة');
  expect(pushes).toHaveLength(1);
  await back();
  expect(host.querySelector('.family-form-anchor')).toBeNull();
  expect(dialog()).toBeNull();
  await click('تعديل الأسرة');
  const name = host.querySelector<HTMLInputElement>('.family-form-anchor input');
  await type(name!, 'أسرة تجريبية معدّلة');
  await back();
  expect(dialog()).not.toBeNull();
  expect(host.querySelector('.family-form-anchor')).not.toBeNull();
  await click('سيب التعديل', dialog()!);
  expect(host.querySelector('.family-form-anchor')).toBeNull();
});
