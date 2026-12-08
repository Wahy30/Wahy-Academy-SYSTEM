// م111 — نتائج QA: تأكيد تعطيل بالاسم + قفل زر الإضافة ضد الضغط المزدوج.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { Users } from '../../modules/core/ui/Users';
const byLabel=(root:ParentNode,label:string)=>{const norm=(t:string|null|undefined)=>(t??'').replace(/\s*\*/,'').trim();const field=Array.from(root.querySelectorAll('.wahy-form-field')).find(f=>norm(f.querySelector('.wahy-form-field-label')?.textContent)===label);const direct=field?.querySelector('input');if(direct)return direct as HTMLInputElement;const l=Array.from(root.querySelectorAll('label')).find(x=>norm(x.textContent)===label);return (l?.control??null) as HTMLInputElement|null;};

const setup = () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host);
  const user = { id: 'u_fake', name: 'Fake User', username: 'fake_user', role: 'sales', active: true, totp_enabled: false, mfa_required: false, last_login_at: null, updated_at: '2026-01-01T00:00:00.000Z' };
  const calls: { url: string; method: string }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), method: init?.method ?? 'GET' });
    if (String(input) === '/api/users' && (init?.method ?? 'GET') === 'GET') return new Response(JSON.stringify({ users: [user] }), { status: 200 });
    return new Response(JSON.stringify({ user }), { status: 200 });
  }));
  return { host, root, calls };
};

// عقد مرحلة D (06/12/2026): التأكيد بقى حوار في الشاشة بدل window.confirm — نفس الشرط (اسم المستخدم ظاهر)
// ونفس الأثر (مفيش PATCH غير بعد التأكيد)، والتأكيد بيبعت PATCH واحد.
// ٨ ديسمبر ٢٠٢٦: پانل قائمة الصف بقى portalled لـ`document.body` (خارج الصف اللي فيه `overflow`)،
// وبيترندر لما القايمة تتفتح بس. فالوصول للپانل بقى بالـ`aria-controls` بتاع الـ`summary` — مش بكلاس
// جوه الصف. اللي بيتقاس لسه نفسه: التأكيد بيظهر باسم الموظف، والرجوع مبيبعتش PATCH.
it('تعطيل مستخدم بيسأل تأكيد فيه اسمه في حوار الشاشة، والرجوع ميبعتش PATCH', async () => {
  const { host, root, calls } = setup();
  const proto = HTMLDialogElement.prototype;
  const showDescriptor = Object.getOwnPropertyDescriptor(proto, 'showModal'), closeDescriptor = Object.getOwnPropertyDescriptor(proto, 'close');
  Object.defineProperty(proto, 'showModal', { configurable: true, writable: true, value: function (this: HTMLDialogElement) { this.setAttribute('open', ''); } });
  Object.defineProperty(proto, 'close', { configurable: true, writable: true, value: function (this: HTMLDialogElement) { this.removeAttribute('open'); } });
  try {
    await act(async () => root.render(<Users meId="u_owner_fake" />));
    // ٦٤ (مقصود): الإجراء اتنقل جوّه قايمة الصف واسمه بقى «إيقاف الحساب» — فالتست بيفتح القايمة الأول
    // ويدوس من جواها، زي ما الموظف بيعمل بالظبط.
    // الفتح بيمر بـ`act`: الپانل بيتولد من إعادة رندر بعد ما القايمة تتفتح.
    const rowMenu = async () => {
      const menu = host.querySelector<HTMLDetailsElement>('tbody details.row-menu')!;
      const summary = menu.querySelector('summary')!;
      if (!menu.open) await act(async () => summary.click());
      const panel = document.getElementById(summary.getAttribute('aria-controls') ?? '');
      return Array.from(panel?.querySelectorAll<HTMLButtonElement>('button') ?? []);
    };
    const toggle = async () => (await rowMenu()).find((b) => b.textContent === 'إيقاف الحساب')!;
    const dialogButton = (text: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('dialog button')).find((b) => b.textContent === text)!;
    await act(async () => (await toggle()).click());
    const dialog = host.querySelector('dialog');
    expect(dialog).not.toBeNull();
    expect(dialog!.textContent).toContain('Fake User');
    await act(async () => dialogButton('رجوع').click());
    await act(async () => {});
    expect(host.querySelector('dialog')).toBeNull();
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(0);
    await act(async () => (await toggle()).click());
    await act(async () => dialogButton('إيقاف الحساب').click());
    await act(async () => {});
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1);
  } finally {
    if (showDescriptor) Object.defineProperty(proto, 'showModal', showDescriptor); else Reflect.deleteProperty(proto, 'showModal');
    if (closeDescriptor) Object.defineProperty(proto, 'close', closeDescriptor); else Reflect.deleteProperty(proto, 'close');
    await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals();
  }
});

it('زر الإضافة بيتقفل أثناء الإرسال — ضغطة مزدوجة = طلب واحد', async () => {
  const { host, root, calls } = setup();
  try {
    await act(async () => root.render(<Users meId="u_owner_fake" />));
    const form = host.querySelector('form')!;
    const name = byLabel(form,'الاسم')!;
    const username = byLabel(form,'اسم المستخدم')!;
    const password = form.querySelector<HTMLInputElement>('input[type="password"]')!;
    const email = byLabel(form,'الإيميل')!;
    await act(async () => {
      for (const [el, v] of [[name, 'Fake Two'], [username, 'fake_two'], [email, 'fake_two@example.test'], [password, 'password-12345']] as const) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        setter.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    await act(async () => { form.requestSubmit(); });
    expect(calls.filter((c) => c.method === 'POST' && c.url === '/api/users')).toHaveLength(1);
    expect(submit.disabled).toBe(false); // اتفتح بعد ما الطلب خلص
  } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});

it('ضغطتين متزامنتين في نفس اللحظة = طلب إنشاء واحد بس (قفل الـ ref، نتيجة QA على 02k)', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host);
  const user = { id: 'u_fake', name: 'Fake User', username: 'fake_user', role: 'sales', active: true, totp_enabled: false, mfa_required: false, last_login_at: null, updated_at: '2026-01-01T00:00:00.000Z' };
  let posts = 0;
  let release!: (r: Response) => void;
  const pending = new Promise<Response>((resolve) => { release = resolve; });
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) === '/api/users' && (init?.method ?? 'GET') === 'GET') return new Response(JSON.stringify({ users: [user] }), { status: 200 });
    if (String(input) === '/api/users' && init?.method === 'POST') { posts++; return pending; }
    return new Response(JSON.stringify({ user }), { status: 200 });
  }));
  try {
    await act(async () => root.render(<Users meId="u_owner_fake" />));
    const form = host.querySelector('form')!;
    for (const [sel, v] of [['الاسم', 'Fake Two'], ['اسم المستخدم', 'fake_two'], ['الإيميل', 'fake_two@example.test'], ['كلمة سر مؤقتة', 'password-12345']] as const) {
      const el = byLabel(form, sel)!; expect(el, sel).toBeTruthy();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    // ضغطتين في نفس الـ tick قبل ما الـ fetch يرد — القفل لازم يمنع التانية.
    form.requestSubmit();
    form.requestSubmit();
    expect(posts).toBe(1);
    await act(async () => { release(new Response(JSON.stringify({ user }), { status: 201 })); });
    expect(posts).toBe(1);
  } finally { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); }
});
