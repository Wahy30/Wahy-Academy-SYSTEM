// 8 ديسمبر 2026 — WAHY-QA-001 (بلاغ QA مسجّل):
// السيرفر بيبعت على 401/429 نص عربي مقصود للموظف، والعميل كان بيرميه لأي حالة مش 400/403/409،
// فالموظف على شاشة الدخول كان بيشوف «الجلسة انتهت أو بيانات الدخول مش مقبولة» وهو لسه ما دخلش.
// الإصلاح مقصود بالنيّة مش بالحالة: 401 على /auth/* = رسالة للموظف، و401 على أي مسار تاني = جلسة انتهت.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Login } from '../../modules/core/ui/Login';
import { api, errorText } from '../api';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const PASSWORD_TEXT = 'اسم المستخدم أو كلمة السر غلط. اتأكد من البيانات وجرّب تاني.';
const CODE_TEXT = 'كود التحقق مش صح. اكتب الستة أرقام اللي في تطبيق التحقق وجرّب تاني.';
const LOCK_TEXT = 'الحساب مقفول مؤقتًا بعد محاولات دخول غلط كتير. حاول تاني بعد ١٥ دقيقة.';
const SESSION_TEXT = 'الجلسة انتهت';

function field(name: string): HTMLInputElement {
  const label = [...host.querySelectorAll('label')].find((l) => (l.textContent ?? '').replace(/\s*\*/, '').trim() === name);
  const el = label?.control as HTMLInputElement | null | undefined;
  expect(el, name).toBeTruthy();
  return el!;
}
async function type(el: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function click(name: string) {
  const b = [...host.querySelectorAll('button')].find((x) => x.textContent === name);
  expect(b, name).toBeTruthy();
  await act(async () => { b!.click(); await new Promise((r) => setTimeout(r, 20)); });
}
const shown = () => (host.querySelector('.error')?.textContent ?? '');

describe('WAHY-QA-001 — رسالة الخطأ اللي الموظف بيشوفها', () => {
  it('كلمة سر غلط على شاشة الدخول: نص السيرفر هو اللي بيظهر، مش «الجلسة انتهت»', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: { code: 'unauthorized', message: PASSWORD_TEXT } }, 401)));
    await act(async () => root.render(<Login onDone={() => {}} />));
    await type(field('اسم المستخدم'), 'owner');
    await type(field('كلمة السر'), 'ghost-pass');
    await click('دخول');
    expect(shown()).toContain(PASSWORD_TEXT);
    expect(shown()).not.toContain(SESSION_TEXT);
  });

  it('كود التحقق الثنائي الغلط: نصه هو، مش نص كلمة السر ولا نص الجلسة', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.endsWith('/auth/login')) return json({ next: 'totp' });
      return json({ error: { code: 'unauthorized', message: CODE_TEXT } }, 401);
    }));
    await act(async () => root.render(<Login onDone={() => {}} />));
    await type(field('اسم المستخدم'), 'owner');
    await type(field('كلمة السر'), 'right-pass');
    await click('دخول');
    await type(field('الكود من تطبيق التحقق (6 أرقام)'), '123456');
    await click('تأكيد');
    expect(shown()).toContain(CODE_TEXT);
    expect(shown()).not.toContain(PASSWORD_TEXT);
    expect(shown()).not.toContain(SESSION_TEXT);
  });

  it('قفل الحساب المؤقت على الدخول: نص السيرفر بالمدة، مش النص العام', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: { code: 'rate_limited', message: LOCK_TEXT } }, 429)));
    await act(async () => root.render(<Login onDone={() => {}} />));
    await type(field('اسم المستخدم'), 'owner');
    await type(field('كلمة السر'), 'ghost-pass');
    await click('دخول');
    expect(shown()).toContain(LOCK_TEXT);
  });

  // الحارس: 401 على مسار غير الدخول معناها الجلسة انتهت. النص ده هو الصح، ونص السيرفر فيها مش للموظف.
  // لو حد وسّع الفلتر لحالة 401 وخلاص، التست ده هو اللي هيقع.
  it('401 على مسار عادي بعد الجلسة: النص بيفضل «الجلسة انتهت»', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: { code: 'unauthorized', message: 'الأسرة اتدمجت في كارت تاني. افتح الكارت الجديد من القائمة.' } }, 401)));
    let thrown: unknown;
    await act(async () => { try { await api('GET', '/families'); } catch (e) { thrown = e; } });
    expect(thrown).toBeTruthy();
    const text = errorText(thrown);
    expect(text).toContain(SESSION_TEXT);
    expect(text).not.toContain('الأسرة اتدمجت');
  });
});
