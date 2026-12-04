// دوت round70 (ثانيًا، رِلي 5:31:15 م): مفتاح موافقة المرتجع في الواجهة — زر «موافقة جديدة» هو اللي بيولّد المفتاح، قفل إرسال متزامن جوه المعالج، والمفتاح والبيانات بيفضلوا عند النتيجة غير المؤكدة.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRefundApproval } from '../Corrections';
function deferred<T>() { let resolve!: (v: T) => void, reject!: (e: unknown) => void; const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; }); return { promise, resolve, reject }; }
describe('refund approval key: explicit generation, synchronous lock, and retention on uncertain result', () => {
  let host: HTMLDivElement, root: Root, hook: ReturnType<typeof useRefundApproval>;
  function Harness() { hook = useRefundApproval(); return <output>{hook.key ?? 'none'}/{hook.done ?? 'open'}</output>; }
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  const render = async (node: ReactNode = <Harness />) => { await act(async () => root.render(node)); };
  it('no key until the explicit button generates one, and success needs a new button press for another approval', async () => {
    await render();
    expect(hook.key).toBeNull(); expect(hook.done).toBeNull();
    // مفيش إرسال من غير مفتاح.
    let called = 0;
    expect(await act(async () => hook.submit(async () => { called++; }))).toBe('locked');
    expect(called).toBe(0);
    let k!: string | null;
    await act(async () => { k = hook.begin(); });
    expect(k).toBeTruthy(); expect(hook.key).toBe(k);
    expect(await act(async () => hook.submit(async () => { called++; }))).toBe('ok');
    expect(hook.done).toBe(k);
    // بعد النجاح الإرسال مقفول — موافقة تانية محتاجة زر «موافقة جديدة» يولّد مفتاح مختلف.
    expect(await act(async () => hook.submit(async () => { called++; }))).toBe('locked');
    expect(called).toBe(1);
    let k2!: string | null;
    await act(async () => { k2 = hook.begin(); });
    expect(k2).toBeTruthy(); expect(k2).not.toBe(k); expect(hook.done).toBeNull();
  });
  it('same-tick submissions produce one request (synchronous lock inside the handler)', async () => {
    await render();
    await act(async () => { hook.begin(); });
    const slow = deferred<void>(); let called = 0;
    let a!: Promise<string>, b!: Promise<string>;
    await act(async () => { a = hook.submit(async () => { called++; await slow.promise; }); b = hook.submit(async () => { called++; }); });
    expect(await b).toBe('locked'); expect(called).toBe(1);
    await act(async () => slow.resolve());
    expect(await a).toBe('ok'); expect(called).toBe(1);
  });
  it('uncertain result keeps the same key for a safe retry; success then locks', async () => {
    await render();
    let k!: string | null;
    await act(async () => { k = hook.begin(); });
    let fail = true, called = 0;
    expect(await act(async () => hook.submit(async () => { called++; if (fail) throw new Error('network'); }))).toBe('error');
    expect(hook.key).toBe(k); expect(hook.done).toBeNull();
    fail = false;
    expect(await act(async () => hook.submit(async () => { called++; }))).toBe('ok');
    expect(called).toBe(2); expect(hook.done).toBe(k);
  });
});
