// ٨ ديسمبر ٢٠٢٦ — QA: «إيقاف حساب مدرس عليه حصص جاية» رجع 409 بالسيرفر، والحوار اتقفل، والصف فضل «نشط»،
// ومفيش أي نص ظهر في `[role=alert]` ولا `[role=status]`. المنع نفسه صح ومقصود؛ العيب إنه صامت.
// العقود اللي التست بيثبتها: السبب والأعداد بتظهر **جوه الحوار اللي المدير فتحه**، الحوار بيفضل مفتوح،
// والمنع مبيتعاملش كأنه «حد تاني عدّل» (مفيش إعادة تحميل ولا نص «اتغيّر من حد تاني»).
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { Users } from '../../modules/core/ui/Users';
import { api, errorText } from '../api';

const USER = { id: 'u_teacher', name: 'Fake Teacher User', username: 'fake_teacher', role: 'teacher', active: true, totp_enabled: false, mfa_required: false, last_login_at: null, updated_at: '2026-01-01T00:00:00.000Z' };

/** نفس جسم ٤٠٩ اللي `assertNoAssignments` بيبعته: سبب منظم + أعداد في `counts` (مش في النص). */
const BLOCKED = {
  error: {
    code: 'conflict',
    reason: 'teacher_unavailable',
    message: 'affected_trials=0 affected_lessons=96 affected_subscriptions=26: reassign them first, or suspend the teacher profile (POST /teachers/:id/suspend) for an emergency',
    counts: { trials: 0, lessons: 96, subscriptions: 26 },
  },
};

afterEach(() => { vi.unstubAllGlobals(); });

it('سبب المنع وأعداد المتأثر بيوصلوا نص الخطأ المشترك — مش بيضيعوا في الطريق', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(BLOCKED), { status: 409 })));
  const caught = await api('PATCH', '/users/u_teacher', { active: false }).then(() => null, (e: unknown) => e);
  expect(caught).not.toBeNull();
  const text = errorText(caught);
  expect(text).toContain('96 حصة');
  expect(text).toContain('26 اشتراك');
  expect(text).not.toMatch(/[A-Za-z]{4,}/); // مفيش نص إنجليزي بيتسرب لواجهة عربية
});

it('منع إيقاف مدرس: الحوار بيفضل مفتوح وجواه role=alert فيه السبب والأعداد، والصف مبيتغيرش', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host);
  const reads: string[] = [];
  const patches: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    if (String(input) === '/api/users' && method === 'GET') { reads.push(String(input)); return new Response(JSON.stringify({ users: [USER] }), { status: 200 }); }
    if (String(input) === '/api/users/u_teacher' && method === 'PATCH') { patches.push(JSON.parse(String(init!.body))); return new Response(JSON.stringify(BLOCKED), { status: 409 }); }
    throw new Error('طلب مش متوقع: ' + method + ' ' + String(input));
  }));
  const proto = HTMLDialogElement.prototype;
  const showDescriptor = Object.getOwnPropertyDescriptor(proto, 'showModal'), closeDescriptor = Object.getOwnPropertyDescriptor(proto, 'close');
  Object.defineProperty(proto, 'showModal', { configurable: true, writable: true, value: function (this: HTMLDialogElement) { this.setAttribute('open', ''); } });
  Object.defineProperty(proto, 'close', { configurable: true, writable: true, value: function (this: HTMLDialogElement) { this.removeAttribute('open'); } });
  try {
    await act(async () => root.render(<Users meId="u_owner_fake" />));
    await act(async () => host.querySelector<HTMLElement>('tbody details.row-menu > summary')!.click());
    const toggle = () => Array.from(document.body.querySelectorAll<HTMLButtonElement>('.row-menu-panel button')).find((b) => b.textContent === 'إيقاف الحساب')!;
    const inDialog = (text: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('dialog button')).find((b) => b.textContent === text)!;
    await act(async () => toggle().click());
    expect(host.querySelector('dialog')).not.toBeNull();
    await act(async () => inDialog('إيقاف الحساب').click());
    await act(async () => {});
    expect(patches).toEqual([{ active: false, expected_updated_at: USER.updated_at }]);
    // ١) الحوار لسه مفتوح — السبب بيتقال في المكان اللي المدير داس فيه
    expect(host.querySelector('dialog')).not.toBeNull();
    // ٢) فيه إعلان مقروء للقارئ الشاشي جوه الحوار
    const alert = host.querySelector('dialog [role="alert"]');
    expect(alert, 'مفيش role=alert جوه الحوار').not.toBeNull();
    expect(alert!.textContent).toContain('96 حصة');
    expect(alert!.textContent).toContain('26 اشتراك');
    // ٣) المنع مش «حد تاني عدّل»: مفيش إعادة تحميل ولا نص التضارب
    expect(reads).toHaveLength(1);
    expect(host.textContent).not.toContain('اتغيّر من حد تاني');
    // ٤) الصف زي ما هو — مفيش تغيير حصل
    expect(host.textContent).toContain('نشط');
    expect(host.textContent).not.toContain('موقوف');
  } finally {
    if (showDescriptor) Object.defineProperty(proto, 'showModal', showDescriptor); else Reflect.deleteProperty(proto, 'showModal');
    if (closeDescriptor) Object.defineProperty(proto, 'close', closeDescriptor); else Reflect.deleteProperty(proto, 'close');
    await act(async () => root.unmount()); host.remove();
  }
});
