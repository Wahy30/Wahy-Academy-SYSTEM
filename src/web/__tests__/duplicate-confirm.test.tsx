// 8 ديسمبر 2026: السيرفر بيرفض الاسم المكرر بكود conflict وسبب possible_duplicate، والواجهة كانت بتعرض
// نص خام من غير مخرج. المطلوب: سؤال بنفس كومبونت التأكيد، والإعادة بعلم confirm_duplicate في نفس الطلب.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Me } from '../api';
import { ROLE_GRANTS } from '../../contracts/permissions';
import { Teachers } from '../../modules/teachers/ui/Teachers';
import { pickDateTime } from './date-picker-helpers';
import { Families } from '../../modules/families/ui/Families';

const me: Me = { user: { id: 'fictional-owner', name: 'موظف تجريبي', username: 'fictional', role: 'owner', totp_enabled: true, mfa_required: true }, permissions: Object.keys(ROLE_GRANTS.owner) };
const stamp = '2026-11-25T12:00:00.000Z';
const label = (key: string, text: string) => ({ key, label: text, default_label: text, customized: false });
const labels: Record<string, unknown[]> = {
  teacher_genders: [label('male', 'ولد'), label('female', 'بنت')],
  teacher_subjects: [label('tajweed', 'تجويد')],
  teacher_languages: [label('ar', 'عربي')],
  teacher_suspend_reasons: [label('other', 'سبب تاني')],
};
const created = { teacher: { id: 'fictional-teacher', user_id: null, name: 'مدرس مكرر', gender: 'male', subjects: [], languages: [], max_weekly_minutes: 600, active: true, updated_at: stamp }, availability: [], default_join_url: null };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

let host: HTMLDivElement, root: Root, posts: { body: Record<string, unknown> }[];
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  posts = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const p = new URL(url, 'https://fictional.test').pathname;
    if (p.startsWith('/api/settings/labels/')) return json({ labels: labels[p.split('/').at(-1) ?? ''] ?? [] });
    if (p === '/api/teachers' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      posts.push({ body });
      if (posts.length === 1) return json({ error: { code: 'conflict', reason: 'possible_duplicate', message: 'duplicate' } }, 409);
      return json(created, 201);
    }
    if (p === '/api/teachers') return json({ teachers: [] });
    return json({});
  }));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const type = async (el: HTMLInputElement | HTMLSelectElement, v: string) => {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); });
};

it('اسم المدرس المكرر بيسأل الأول، والإعادة بتروح بعلم confirm_duplicate', async () => {
  const showD = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
  const closeD = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, writable: true, value: function (this: HTMLDialogElement) { this.setAttribute('open', ''); } });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, writable: true, value: function (this: HTMLDialogElement) { this.removeAttribute('open'); } });
  try {
    await act(async () => root.render(<Teachers me={me} record="new" onOpen={() => {}} onCreate={() => {}} onBack={() => {}} />));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    await type(host.querySelector<HTMLInputElement>('#teacher-name')!, 'مدرس مكرر');
    await type(host.querySelector<HTMLSelectElement>('#teacher-gender')!, 'male');
    await type(host.querySelector<HTMLInputElement>('#teacher-max_weekly_minutes')!, '600');
    const save = [...host.querySelectorAll('button')].find((b) => b.textContent === 'حفظ الملف')!;
    await act(async () => save.click());
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(posts).toHaveLength(1);
    expect(posts[0]!.body.confirm_duplicate).toBeUndefined();
    const dialog = host.querySelector('dialog[open]');
    expect(dialog).not.toBeNull();
    expect(dialog!.textContent).toContain('فيه سجل بنفس الاسم');
    const confirm = [...dialog!.querySelectorAll('button')].find((b) => b.textContent === 'أضفه')!;
    await act(async () => confirm.click());
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(posts).toHaveLength(2);
    expect(posts[1]!.body.confirm_duplicate).toBe(true);
  } finally {
    if (showD) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', showD); else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    if (closeD) Object.defineProperty(HTMLDialogElement.prototype, 'close', closeD); else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  }
});

it('اسم الأسرة المكرر بيسأل الأول، والإعادة بتروح بعلم confirm_duplicate', async () => {
  posts = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const p = new URL(url, 'https://fictional.test').pathname;
    if (p.startsWith('/api/settings/labels/')) {
      const key = p.split('/').at(-1) ?? '';
      const rows = key === 'family_sources' || key === 'sources' ? [label('website', 'الموقع'), label('referral', 'ترشيح')] : [label('new_conversation', 'محادثة جديدة')];
      return json({ labels: rows });
    }
    if (p === '/api/families' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      posts.push({ body });
      if (posts.length === 1) return json({ error: { code: 'conflict', reason: 'possible_duplicate', message: 'duplicate' } }, 409);
      return json({ family: { id: 'fictional-family', parent_name: 'أسرة مكررة', stage_key: 'new_conversation' } }, 201);
    }
    if (p === '/api/families') return json({ families: [], next_cursor: null });
    return json({ exists: false });
  }));
  const showD = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
  const closeD = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, writable: true, value: function (this: HTMLDialogElement) { this.setAttribute('open', ''); } });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, writable: true, value: function (this: HTMLDialogElement) { this.removeAttribute('open'); } });
  try {
    await act(async () => root.render(<Families me={me} record="new" onOpen={() => {}} onCreate={() => {}} onLost={() => {}} onBack={() => {}} onOpenInvoice={() => {}} onOpenStatement={() => {}} />));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const byLabel = (text: string) => {
      const lab = [...host.querySelectorAll('label')].find((l) => (l.textContent ?? '').trim().startsWith(text));
      const id = lab?.getAttribute('for');
      return (id ? host.querySelector<HTMLInputElement>('[id="' + id + '"]') : null) ?? lab?.querySelector<HTMLInputElement>('input') ?? null;
    };
    await type(host.querySelector<HTMLInputElement>('#family-parent_name')!, 'أسرة مكررة');
    const source = host.querySelector<HTMLSelectElement>('#family-source_key');
    if (source) await type(source, 'website');
    const next = host.querySelector<HTMLInputElement>('#family-next_step');
    if (next) await type(next, 'متابعة أولى');
    // رسالة أحمد ٨ ديسمبر ٢٠٢٦ ٢:٣٥ م: موعد المتابعة بقى PICKER — بنفتح التقويم ونختار اليوم والوقت.
    const when = [...host.querySelectorAll<HTMLButtonElement>('button[data-date-field]')].find((b) => (b.getAttribute('aria-label') ?? '').includes('موعد المتابعة'));
    if (when) await pickDateTime(host, when, '2027-01-01T10:00');
    const phone = host.querySelector<HTMLInputElement>('#family-phone-0') ?? byLabel('رقم التواصل');
    if (phone) await type(phone, '+201000000001');
    const save = [...host.querySelectorAll('button')].find((b) => b.textContent === 'حفظ الأسرة');
    expect(save, 'زرار حفظ الأسرة').toBeDefined();
    await act(async () => save!.click());
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(posts.length).toBeGreaterThan(0);
    expect(posts[0]!.body.confirm_duplicate).toBeUndefined();
    const dialog = host.querySelector('dialog[open]');
    expect(dialog, 'دايلوج التأكيد').not.toBeNull();
    expect(dialog!.textContent).toContain('فيه سجل بنفس الاسم');
    const confirm = [...dialog!.querySelectorAll('button')].find((b) => b.textContent === 'أضفها')!;
    await act(async () => confirm.click());
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(posts).toHaveLength(2);
    expect(posts[1]!.body.confirm_duplicate).toBe(true);
  } finally {
    if (showD) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', showD); else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    if (closeD) Object.defineProperty(HTMLDialogElement.prototype, 'close', closeD); else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  }
});

// 8 ديسمبر 2026: مسار إضافة الطفل جوه بطاقة الأسرة كان لسه بيقف عند الرفض من غير أي مخرج.
const FAM_ID = '01JFAMABCDEFGHJKMNPQRSTVWX';
const CARD = {
  family: { id: FAM_ID, parent_name: 'أسرة تجريبية', stage_key: 'new', assignee_id: 'fictional-owner', priority: 'warm', source_key: 'facebook', next_step: 'مكالمة', next_step_at: null, created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z', email: null, country: 'EG', state_city: null, language: 'ar', notes: null, timezone_source: 'auto', anonymized_at: null, merged_into_id: null, deleted_at: null, contact_opt_out: false, out_of_market: false },
  contacts: [], children: [], qualification_answers: [], objections: [],
};

it('اسم الطفل المكرر جوه بطاقة الأسرة بيسأل الأول، والإعادة بتروح بعلم confirm_duplicate', async () => {
  const { FamilyDetail } = await import('../../modules/families/ui/FamilyDetail');
  const { FAMILY_CATALOGS } = await import('../../modules/families/ui/client');
  posts = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const p = new URL(url, 'https://fictional.test').pathname;
    if (p === '/api/families/' + FAM_ID + '/children' && init?.method === 'POST') {
      posts.push({ body: JSON.parse(String(init.body)) as Record<string, unknown> });
      if (posts.length === 1) return json({ error: { code: 'conflict', reason: 'possible_duplicate', message: 'duplicate' } }, 409);
      return json({ family: CARD.family, contacts: [], children: [], qualification_answers: [], objections: [] }, 201);
    }
    if (p === '/api/families/' + FAM_ID) return json(CARD);
    if (p.startsWith('/api/settings/labels/')) return json({ labels: [] });
    return json({});
  }));
  const showD = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
  const closeD = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, writable: true, value: function (this: HTMLDialogElement) { this.setAttribute('open', ''); } });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, writable: true, value: function (this: HTMLDialogElement) { this.removeAttribute('open'); } });
  try {
    await act(async () => root.render(<FamilyDetail me={me} id={FAM_ID} labels={Object.fromEntries(FAMILY_CATALOGS.map((k) => [k, []])) as never} onBack={() => {}} />));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const addChild = [...host.querySelectorAll('button')].find((b) => b.textContent === 'إضافة طفل')!;
    await act(async () => addChild.click());
    await type(host.querySelector<HTMLInputElement>('form.sales-form input')!, 'يوسف');
    const save = host.querySelector<HTMLButtonElement>('form.sales-form button.primary-action')!;
    await act(async () => save.click());
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(posts).toHaveLength(1);
    expect(posts[0]!.body.confirm_duplicate).toBeUndefined();
    const dialog = host.querySelector('dialog[open]');
    expect(dialog, 'دايلوج التأكيد').not.toBeNull();
    expect(dialog!.textContent).toContain('فيه سجل بنفس الاسم');
    const confirm = [...dialog!.querySelectorAll('button')].find((b) => b.textContent === 'أضفه')!;
    await act(async () => confirm.click());
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(posts).toHaveLength(2);
    expect(posts[1]!.body.confirm_duplicate).toBe(true);
    expect(posts[1]!.body.name).toBe('يوسف');
  } finally {
    if (showD) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', showD); else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    if (closeD) Object.defineProperty(HTMLDialogElement.prototype, 'close', closeD); else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  }
});
