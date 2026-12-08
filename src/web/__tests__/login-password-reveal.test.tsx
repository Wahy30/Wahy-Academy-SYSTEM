import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from '../App';
import { response } from '../../modules/subscriptions/ui/__tests__/fixtures';

// قرار المالك ٨ ديسمبر ٢٠٢٦ على شاشة الدخول: زرار عين جوه حقل كلمة السر، ومسار «نسيت كلمة السر»
// يبقى لينك نصي والمسار النادر يفضل زرار. الشاشة دي أول حاجة كل الموظفين بيشوفوها.
afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

async function openLogin() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  window.history.replaceState(null, '', '/');
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/auth/me') return response({ error: { code: 'unauthorized' } }, 401);
    throw new Error('unexpected ' + url);
  }));
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
  await act(async () => root.render(<App />));
  await act(async () => { await new Promise(r => setTimeout(r, 0)); });
  return { host, root };
}
const type = async (input: HTMLInputElement, value: string) => {
  // كاتب القيمة بالسيتر الأصلي عشان متتبع القيمة في React ميبلعش الحدث (نفس اللي بيحصل مع المستخدم).
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => { set.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); });
};
const button = (host: HTMLElement, text: string) =>
  Array.from(host.querySelectorAll('button')).find(b => b.textContent?.trim() === text);

it('login password field carries a labelled eye toggle that reveals and hides what was typed', async () => {
  const { host, root } = await openLogin();
  try {
    const field = host.querySelector<HTMLInputElement>('#login-password')!;
    expect(field).toBeTruthy();
    expect(field.type).toBe('password');
    expect(field.getAttribute('dir')).toBe('ltr');
    const reveal = host.querySelector<HTMLButtonElement>('.wahy-password-reveal')!;
    expect(reveal.getAttribute('aria-label')).toBe('إظهار كلمة السر');
    expect(reveal.getAttribute('aria-pressed')).toBe('false');
    expect(reveal.type).toBe('button'); // مش هيبعت الفورم
    expect(reveal.closest('.wahy-field-with-trailing')?.contains(field)).toBe(true); // جوه الحقل نفسه
    expect(reveal.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true'); // الأيقونة مش اسم الزرار

    await act(async () => field.focus());
    await type(field, 'Secret12345');
    await act(async () => host.querySelector<HTMLButtonElement>('.wahy-password-reveal')!.click());
    const shown = host.querySelector<HTMLInputElement>('#login-password')!;
    expect(shown.type).toBe('text');
    expect(shown.value).toBe('Secret12345'); // النص اللي اتكتب هو اللي بيظهر، مش حاجة تانية
    expect(shown.getAttribute('dir')).toBe('ltr');
    expect(host.querySelector('.wahy-password-reveal')!.getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(shown); // الفوكس بيفضل في الحقل عشان يكمّل كتابة على الموبايل

    await act(async () => host.querySelector<HTMLButtonElement>('.wahy-password-reveal')!.click());
    expect(host.querySelector<HTMLInputElement>('#login-password')!.type).toBe('password');
    expect(host.querySelector('.wahy-password-reveal')!.getAttribute('aria-pressed')).toBe('false');
  } finally { await act(async () => root.unmount()); host.remove(); }
});

it('the recovery-code field on the reset step has the same reveal, so a mistyped new password is visible before it locks the account', async () => {
  const { host, root } = await openLogin();
  try {
    await act(async () => button(host, 'عندي كود استعادة كلمة سر')!.click());
    const fresh = host.querySelector<HTMLInputElement>('#login-new-password')!;
    expect(fresh.type).toBe('password');
    await type(fresh, 'NewSecret12345');
    await act(async () => fresh.closest('.wahy-field-with-trailing')!.querySelector('button')!.click());
    const shown = host.querySelector<HTMLInputElement>('#login-new-password')!;
    expect(shown.type).toBe('text');
    expect(shown.value).toBe('NewSecret12345');
  } finally { await act(async () => root.unmount()); host.remove(); }
});

it('forgot-password is a text link, the rare recovery-code path stays a button, and neither label carries a question mark', async () => {
  const { host, root } = await openLogin();
  try {
    const forgot = button(host, 'نسيت كلمة السر')!;
    const code = button(host, 'عندي كود استعادة كلمة سر')!;
    expect(forgot).toBeDefined();
    expect(code).toBeDefined();
    // مسارين مختلفين في الأهمية لازم يبانوا مختلفين: واحد لينك نصي، والتاني زرار.
    expect(forgot.classList.contains('link')).toBe(true);
    expect(code.classList.contains('link')).toBe(false);
    // العلامة موحّدة: الاتنين جُمل عن حالة المستخدم، مفيش «؟» في واحدة منهم.
    expect(host.textContent).not.toContain('نسيت كلمة السر؟');
    expect(host.textContent).not.toContain('عندي كود استعادة كلمة سر؟');
    // واللينك لسه بيفتح خطوة الإيميل
    await act(async () => forgot.click());
    expect(host.querySelector('input[type="email"]')).not.toBeNull();
  } finally { await act(async () => root.unmount()); host.remove(); }
});
