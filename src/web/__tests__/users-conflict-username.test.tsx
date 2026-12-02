// مراجعة جزء ١٢ (Gemini M3): تعارض اسم المستخدم لازم يظهر رسالة واضحة مش رسالة تعارض عامة.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { Users } from '../../modules/core/ui/Users';

it('409 بسبب اسم مستخدم متاخد ← رسالة عربية واضحة بالسبب', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host);
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) === '/api/users' && (init?.method ?? 'GET') === 'GET') return new Response(JSON.stringify({ users: [] }), { status: 200 });
    if (String(input) === '/api/users' && init?.method === 'POST') return new Response(JSON.stringify({ error: { code: 'conflict', message: 'username already taken' } }), { status: 409 });
    throw new Error('Unexpected fictional request');
  }));
  try {
    await act(async () => root.render(<Users meId="u_owner_fake" />));
    const form = host.querySelector('form')!;
    const name = form.querySelector<HTMLInputElement>('input[aria-label="الاسم"]')!;
    const username = form.querySelector<HTMLInputElement>('input[aria-label="اسم المستخدم"]')!;
    const password = form.querySelector<HTMLInputElement>('input[type="password"]')!;
    const email = form.querySelector<HTMLInputElement>('input[aria-label="الإيميل"]')!;
    await act(async () => {
      for (const [el, v] of [[name, 'Fake Two'], [username, 'fake_two'], [email, 'fake_two@example.test'], [password, 'password-12345']] as const) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        setter.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    await act(async () => { form.requestSubmit(); });
    expect(host.textContent).toContain('اسم المستخدم ده متاخد قبل كده');
    expect(host.textContent).not.toContain('اتغيّر من حد تاني');
  } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});
