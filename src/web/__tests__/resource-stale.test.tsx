// أداء: useResource مع staleMs بيرجّع نفس النتيجة من غير طلب جديد، وreload() بيجبر طلب، والافتراضي من غير كاش.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useResource } from '../useResource';
import { advanceApiSession } from '../api';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let reloadFn: () => void = () => {};
function Probe({ load, staleMs }: { load: () => Promise<string>; staleMs?: number }) {
  const { resource, reload } = useResource('k', () => load(), staleMs); reloadFn = reload;
  return <p>{resource.status === 'ready' ? resource.data : resource.status}</p>;
}
async function mount(load: () => Promise<string>, staleMs?: number) {
  const host = document.createElement('div'), root = createRoot(host);
  await act(async () => { root.render(<Probe load={load} staleMs={staleMs} />); });
  return { host, root };
}
afterEach(() => { advanceApiSession(); });

describe('useResource staleMs', () => {
  it('SWR: النسخة المخزنة بتظهر فورًا وبتتحدث لما إعادة التحقق ترجع', async () => {
    const load = vi.fn(async () => 'v1');
    const a = await mount(load, 60_000); expect(a.host.textContent).toBe('v1'); await act(async () => a.root.unmount());
    let resolve!: (v: string) => void;
    const slow = vi.fn(() => new Promise<string>(r => { resolve = r; }));
    const b = await mount(slow, 60_000);
    expect(b.host.textContent).toBe('v1'); // المخزن ظهر قبل ما الطلب يخلص
    await act(async () => { resolve('v2'); });
    expect(b.host.textContent).toBe('v2'); // واتحدث في الخلفية
    expect(slow).toHaveBeenCalledTimes(1);
  });
  it('فشل إعادة التحقق بيسيب النسخة المخزنة معروضة بدل شاشة خطأ', async () => {
    const load = vi.fn(async () => 'v1');
    const a = await mount(load, 60_000); await act(async () => a.root.unmount());
    const bad = vi.fn(async () => { throw new Error('boom'); });
    const b = await mount(bad, 60_000);
    expect(b.host.textContent).toBe('v1');
    expect(bad).toHaveBeenCalledTimes(1);
  });
  it('without staleMs every mount requests again (old behaviour)', async () => {
    const load = vi.fn(async () => 'v');
    const a = await mount(load); await act(async () => a.root.unmount()); await mount(load);
    expect(load).toHaveBeenCalledTimes(2);
  });
  it('explicit reload() and a session change both bypass the cache', async () => {
    let n = 0; const load = vi.fn(async () => 'v' + ++n);
    const a = await mount(load, 60_000); expect(a.host.textContent).toBe('v1');
    await act(async () => { reloadFn(); }); expect(a.host.textContent).toBe('v2');
    await act(async () => a.root.unmount()); advanceApiSession();
    const b = await mount(load, 60_000); expect(b.host.textContent).toBe('v3');
  });
  it('expires after the window', async () => {
    vi.useFakeTimers(); try {
      const load = vi.fn(async () => 'x');
      const a = await mount(load, 1000); await act(async () => a.root.unmount());
      vi.setSystemTime(Date.now() + 1500);
      await mount(load, 1000); expect(load).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });
});
