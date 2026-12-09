// 8 ديسمبر 2026 — عيب قياس QA: زر الرجوع في المتصفح كان بيطلّع الموظف من شاشة المستخدمين
// وهو فاتح محرر دور أو قايمة «⋯»، بدل ما يقفل العنصر المؤقت. العقد هنا: كل فتحة = مدخل هيستوري
// واحد بنفس الرابط (مفيش مسار جديد)، والرجوع بيقفل العنصر وبيسيب الشاشة زي ما هي.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { Users } from '../../modules/core/ui/Users';

const setup = () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host);
  const user = { id: 'u_fake', name: 'Fake User', username: 'fake_user', role: 'sales', active: true, totp_enabled: false, mfa_required: false, last_login_at: null, updated_at: '2026-01-01T00:00:00.000Z', email: null };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) === '/api/users' && (init?.method ?? 'GET') === 'GET') return new Response(JSON.stringify({ users: [user] }), { status: 200 });
    return new Response(JSON.stringify({ user }), { status: 200 });
  }));
  return { host, root };
};

const back = async () => { await act(async () => { window.dispatchEvent(new PopStateEvent('popstate', { state: null })); }); };
const roleButton = (host: HTMLElement) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent === 'تغيير')!;

it('الرجوع بيقفل محرر الدور وقايمة «⋯» وبيسيب الشاشة مكانها، وكل فتحة مدخل واحد', async () => {
  const { host, root } = setup();
  const hrefBefore = window.location.href;
  const lenBefore = window.history.length;
  // عدّاد pushState: بيقيس "مدخل واحد لكل فتحة، وصفر للقفل" بشكل حتمي (history.length لوحدها
  // بتتأثر بحركة المؤشر جوه الهيستوري، فالاعتماد عليها في القياس بيبقى متقلب).
  const pushed: string[] = [];
  const realPush = window.history.pushState.bind(window.history);
  window.history.pushState = ((state: unknown, title: string, url?: string | URL | null) => { pushed.push(String(url)); return realPush(state as never, title, url); }) as typeof window.history.pushState;
  try {
    await act(async () => root.render(<Users meId="u_owner_fake" />));
    // محرر الدور: بقى حوار (`Dialog`) بدل select جوه الخلية — فتحة واحدة = مدخل واحد، بنفس الرابط.
    await act(async () => roleButton(host).click());
    expect(host.querySelector('dialog select')).not.toBeNull();
    expect(pushed).toEqual([hrefBefore]);
    expect(window.history.length).toBe(lenBefore + 1);
    expect((window.history.state as { panel?: string } | null)?.panel).toBeTruthy();
    // الرجوع: المحرر يتقفل، والشاشة ما اتغيّرتش، ومفيش مدخل جديد للقفل.
    await back();
    expect(host.querySelector('dialog select')).toBeNull();
    expect(roleButton(host)).toBeTruthy();
    expect(pushed).toEqual([hrefBefore]);
    expect(window.location.href).toBe(hrefBefore);
    // قايمة الصف: نفس السلوك.
    const menu = host.querySelector<HTMLDetailsElement>('tbody td.cell-actions details')!;
    // حدث toggle على <details> بيتبعت في مهمة منفصلة (زي المتصفح)، فبنستنى دورة كاملة.
    await act(async () => { menu.querySelector('summary')!.click(); await new Promise((r) => setTimeout(r, 0)); });
    expect(menu.open).toBe(true);
    expect(pushed).toEqual([hrefBefore, hrefBefore]);
    expect(window.location.href).toBe(hrefBefore);
    await back();
    expect(host.querySelector<HTMLDetailsElement>('tbody td.cell-actions details')!.open).toBe(false);
    expect(pushed).toEqual([hrefBefore, hrefBefore]);
    expect(window.location.href).toBe(hrefBefore);
  } finally {
    window.history.pushState = realPush;
    await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals();
  }
});
