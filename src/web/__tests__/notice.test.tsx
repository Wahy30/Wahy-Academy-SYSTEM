// مرحلة D — إشعارات الشاشة: منطقة واحدة للنجاح (role=status) وواحدة للفشل (role=alert)،
// وآخر إشعار هو اللي بيظهر. وuseAct بقت adapter عليها: جوه Provider بتكتب في المنطقة الموحدة، وبرّاه زي الأول.
import { Component, act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NoticeProvider, useNotice, useOptionalNotice } from '../ui/notice';
import { useAct } from '../../modules/conversations/ui/shared';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const render = async (node: ReactNode) => { await act(async () => root.render(node)); };
const button = (text: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === text)!;
const regions = () => Array.from(host.querySelectorAll<HTMLElement>('[role="status"],[role="alert"]'));

function Buttons() {
  const { notify } = useNotice();
  return <>
    <button type="button" onClick={() => notify('success', 'اتحفظ.')}>نجاح</button>
    <button type="button" onClick={() => notify('error', 'مقدرناش نحفظ، جرّب تاني.')}>فشل</button>
  </>;
}

it('النجاح بيتقال في منطقة role=status، والفشل في role=alert، ومفيش اتنين في نفس الوقت', async () => {
  await render(<NoticeProvider><Buttons /></NoticeProvider>);
  expect(regions()).toHaveLength(0);
  await act(async () => button('نجاح').click());
  expect(regions()).toHaveLength(1);
  expect(regions()[0]!.getAttribute('role')).toBe('status');
  expect(regions()[0]!.textContent).toContain('اتحفظ.');
  expect(regions()[0]!.className).toBe('note');
  await act(async () => button('فشل').click());
  expect(regions()).toHaveLength(1);
  expect(regions()[0]!.getAttribute('role')).toBe('alert');
  expect(regions()[0]!.className).toBe('error');
  expect(regions()[0]!.textContent).toContain('مقدرناش نحفظ');
});

it('إشعار جديد بيستبدل القديم (مفيش طابور رسايل قديمة على الشاشة)', async () => {
  await render(<NoticeProvider><Buttons /></NoticeProvider>);
  await act(async () => button('نجاح').click());
  await act(async () => button('نجاح').click());
  expect(regions()).toHaveLength(1);
});

it('زر الإغلاق بيشيل الرسالة، ومفيش رسالة من غير إغلاق ظاهر', async () => {
  await render(<NoticeProvider><Buttons /></NoticeProvider>);
  await act(async () => button('فشل').click());
  const close = host.querySelector<HTMLButtonElement>('[aria-label="إغلاق الرسالة"]')!;
  expect(close).not.toBeNull();
  await act(async () => close.click());
  expect(regions()).toHaveLength(0);
});

class Boundary extends Component<{ children: ReactNode; onError: (e: Error) => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { this.props.onError(error); }
  render() { return this.state.failed ? <p>فشل الرسم</p> : this.props.children; }
}
function NeedsProvider() { useNotice(); return <p>تمام</p>; }

it('useNotice برّه Provider بيفشل بوضوح (مش إشعار ضايع في السكوت)', async () => {
  const errors: Error[] = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await render(<Boundary onError={e => errors.push(e)}><NeedsProvider /></Boundary>);
  expect(errors).toHaveLength(1);
  expect(errors[0]!.message).toContain('NoticeProvider');
});

it('useOptionalNotice برّه Provider بيرجع null — الشاشات القديمة تفضل شغالة لوحدها', async () => {
  let seen: unknown = 'not-called';
  function Probe() { seen = useOptionalNotice(); return <p>فحص</p>; }
  await render(<Probe />);
  expect(seen).toBeNull();
});

function Screen() {
  const { act: run, Feedback } = useAct(() => {});
  return <>
    <button type="button" onClick={() => void run('POST', '/thing', {}, 'اتحفظ.')}>حفظ</button>
    <button type="button" onClick={() => void run('POST', '/broken', {}, 'اتحفظ.')}>حفظ فاشل</button>
    <Feedback />
  </>;
}
const respond = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

it('useAct جوه Provider: النجاح والفشل بيتقالوا في المنطقة الموحدة مش في نسخة محلية', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => String(input).endsWith('/broken') ? respond({ error: { code: 'conflict', message: 'x' } }, 409) : respond({ ok: true }, 200)));
  await render(<NoticeProvider><Screen /></NoticeProvider>);
  await act(async () => button('حفظ').click());
  await act(async () => {});
  expect(regions()).toHaveLength(1);
  expect(regions()[0]!.textContent).toContain('اتحفظ.');
  await act(async () => button('حفظ فاشل').click());
  await act(async () => {});
  expect(regions()).toHaveLength(1);
  expect(regions()[0]!.getAttribute('role')).toBe('alert');
});

it('useAct برّه Provider: نفس الرسالة بنفس الأدوار جوه الشاشة (adapter من غير تغيير سلوك)', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => respond({ ok: true }, 200)));
  await render(<Screen />);
  await act(async () => button('حفظ').click());
  await act(async () => {});
  const status = host.querySelector('p.note[role="status"]');
  expect(status).not.toBeNull();
  expect(status!.textContent).toBe('اتحفظ.');
});
