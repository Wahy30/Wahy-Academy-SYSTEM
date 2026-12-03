import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from '../App';
import { response } from '../../modules/subscriptions/ui/__tests__/fixtures';

// QA-I47 / QA-I50: الرابط اللي في إيميل الاستعادة لازم يفتح فورم كود الاستعادة باسم المستخدم والكود معبيين.
afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });
async function open(hash: string) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  window.history.replaceState(null, '', '/' + hash);
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/auth/me') return response({ error: { code: 'unauthorized' } }, 401);
    throw new Error('unexpected ' + url);
  }));
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
  await act(async () => root.render(<App />));
  await act(async () => { await new Promise(r => setTimeout(r, 0)); });
  return { host, root };
}
const values = (host: HTMLElement) => Array.from(host.querySelectorAll('input')).map(i => i.value);
it('reset link from the email opens the recovery form with username and code prefilled, and clears the hash', async () => {
  const { host, root } = await open('#reset?u=qa_email1&c=abcd-efgh');
  try {
    expect(values(host)).toContain('qa_email1');
    expect(values(host)).toContain('ABCD-EFGH');
    expect(host.textContent).toContain('كود الاستعادة');
    expect(window.location.hash).toBe('');
  } finally { await act(async () => root.unmount()); host.remove(); }
});
it('reset link opens the recovery form even when a staff session is already open in that browser (QA-I50), without ending that session', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  window.history.replaceState(null, '', '/#reset?u=qa_email1&c=abcd-efgh');
  const meBody = { user: { id: 'u1', name: 'موظف تجريبي', username: 'fictional', role: 'owner', totp_enabled: true, mfa_required: false }, permissions: ['users.manage'] };
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    calls.push(url);
    if (url === '/api/auth/me') return response(meBody);
    return response({ error: { code: 'not_found' } }, 404);
  }));
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
  try {
    await act(async () => root.render(<App />));
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(values(host)).toContain('qa_email1');
    expect(values(host)).toContain('ABCD-EFGH');
    expect(calls).not.toContain('/api/auth/logout');
  } finally { await act(async () => root.unmount()); host.remove(); }
});
// طلب أحمد 3 ديسمبر (رِلي المنسق 1:37): إيميل مش مسجل ← تنبيه صريح، ومسجل ← «هيوصلك كود استعادة»
it('forgot-password: unregistered email gets an explicit alert, a registered one gets the recovery-code note', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  window.history.replaceState(null, '', '/');
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/auth/me') return response({ error: { code: 'unauthorized' } }, 401);
    if (url === '/api/auth/password-reset/request') return response({ ok: true, registered: false });
    throw new Error('unexpected ' + url);
  }));
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
  try {
    await act(async () => root.render(<App />));
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    const forgot = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes('نسيت كلمة السر'))!;
    await act(async () => forgot.click());
    const email = host.querySelector('input[type="email"]')!;
    await act(async () => { (email as HTMLInputElement).value = 'ghost@example.test'; email.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(host.textContent).toContain('الإيميل ده مش مسجل عندنا');
    expect(host.textContent).not.toContain('هيوصلك كود استعادة');
  } finally { await act(async () => root.unmount()); host.remove(); }
});
// رِلي المنسق 2:20:45 (Dot round55): لو آخر إرسال فشل، الواجهة تقول إن الإرسال فيه مشكلة بدل «بعتنالك الكود»
it('forgot-password: send_issue response shows the sending-problem note instead of the delivery promise', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  window.history.replaceState(null, '', '/');
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/auth/me') return response({ error: { code: 'unauthorized' } }, 401);
    if (url === '/api/auth/password-reset/request') return response({ ok: true, registered: true, send_issue: true });
    throw new Error('unexpected ' + url);
  }));
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
  try {
    await act(async () => root.render(<App />));
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    const forgot = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes('نسيت كلمة السر'))!;
    await act(async () => forgot.click());
    const email = host.querySelector('input[type="email"]')!;
    await act(async () => { (email as HTMLInputElement).value = 'staff@example.test'; email.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(host.textContent).toContain('إرسال الإيميل فيه مشكلة');
    expect(host.textContent).not.toContain('بعتنالك كود استعادة');
  } finally { await act(async () => root.unmount()); host.remove(); }
});
it('pasting the reset link into a tab that is already open on the sign-in page (hash-only navigation, no reload) opens the recovery form', async () => {
  const { host, root } = await open('');
  try {
    expect(values(host)).not.toContain('qa_email1');
    await act(async () => { window.history.replaceState(null, '', '/#reset?u=qa_email1&c=abcd-efgh'); window.dispatchEvent(new HashChangeEvent('hashchange')); });
    expect(values(host)).toContain('qa_email1');
    expect(values(host)).toContain('ABCD-EFGH');
    expect(window.location.hash).toBe('');
  } finally { await act(async () => root.unmount()); host.remove(); }
});
