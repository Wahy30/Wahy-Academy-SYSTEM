import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Login } from '../Login';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** الحقل بليبل ظاهر — عبر `label.control` لأن الحقل بقى TextField والليبل مش أبو الـinput. */
function field(name: string): HTMLInputElement {
  const label = [...host.querySelectorAll('label')].find((l) => (l.textContent ?? '').replace(/\s*\*/, '').trim() === name);
  const el = label?.control as HTMLInputElement | null | undefined;
  expect(el, name).toBeTruthy();
  return el!;
}
/** كتابة زي المستخدم فعلًا: native setter + حدث input حقيقي (مش assignment على .value). */
async function type(el: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const click = async (name: string) => {
  const b = [...host.querySelectorAll('button')].find((x) => x.textContent === name);
  expect(b, name).toBeTruthy();
  await act(async () => { b!.click(); await new Promise((r) => setTimeout(r, 20)); });
};

describe('Login — شاشة الدخول', () => {
  it('دورة دخول كاملة: اللي اتكتب في الحقلين هو نفسه اللي اتبعت للسيرفر', async () => {
    const calls: { url: string; method?: string; body?: unknown }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: unknown, init?: RequestInit) => {
      calls.push({ url: String(input), method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return response({ next: 'done' });
    }));
    const done = vi.fn();
    await act(async () => root.render(<Login onDone={done} />));

    const user = field('اسم المستخدم'), pass = field('كلمة السر');
    expect(pass.type).toBe('password');
    expect(pass.getAttribute('autocomplete')).toBe('current-password');
    expect(user.required && pass.required).toBe(true);

    await type(user, 'admin.user');
    await type(pass, 'S3cret!pass');
    expect(user.value).toBe('admin.user');
    expect(pass.value).toBe('S3cret!pass');

    await click('دخول');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('/api/auth/login');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].body).toEqual({ username: 'admin.user', password: 'S3cret!pass' });
    expect(done).toHaveBeenCalledTimes(1);
    expect(pass.value).toBe('');
  });

  it('كلمة السر بتفضل password، وpattern/minLength/autoComplete موصولين بالـinput نفسه', async () => {
    await act(async () => root.render(<Login onDone={() => {}} resetLink={{ u: 'owner', c: 'ABC123' }} />));
    const user = field('اسم المستخدم'), code = field('كود الاستعادة');
    const newPass = field('كلمة السر الجديدة (10 حروف على الأقل)');
    const totp = field('كود التحقق بخطوتين (لو مفعّل على حسابك)');

    expect(user.value).toBe('owner');
    expect(code.value).toBe('ABC123');
    expect(newPass.type).toBe('password');
    expect(newPass.getAttribute('minlength')).toBe('10');
    expect(newPass.getAttribute('autocomplete')).toBe('new-password');
    expect(totp.getAttribute('pattern')).toBe('\\d{6}');
    expect(totp.getAttribute('maxlength')).toBe('6');
    expect(totp.getAttribute('inputmode')).toBe('numeric');
    expect(totp.getAttribute('autocomplete')).toBe('one-time-code');
    expect(totp.required).toBe(false);

    await type(totp, '12ab34cd');
    expect(totp.value).toBe('1234');
  });

  it('لو السيرفر رفض، رسالة الخطأ تظهر واسم المستخدم بيفضل زي ما هو', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network'); }));
    await act(async () => root.render(<Login onDone={() => {}} />));
    await type(field('اسم المستخدم'), 'owner');
    await type(field('كلمة السر'), 'wrong-pass');
    await click('دخول');
    expect(host.querySelector('.error')?.textContent?.trim()).toBeTruthy();
    expect(field('اسم المستخدم').value).toBe('owner');
    expect(field('كلمة السر').type).toBe('password');
  });
});
