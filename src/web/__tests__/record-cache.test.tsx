// قرار م٤ (الأب): الرجوع لسجل قديم يجيب من الكاش الأول.
// أقل من ٥ دقايق = رسم فوري من غير شبكة؛ أقدم = رسم الكاش فورًا + مؤشر تحديث + طلب في الخلفية؛ مفيش نسخة = skeleton.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { RECORD_STALE_MS, useResource } from '../useResource';
import { setResourceScope } from '../resource-cache';

let host: HTMLDivElement, root: Root;
afterEach(() => { act(() => root?.unmount()); host?.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

function Harness({ k, load, seen }: { k: string; load: () => Promise<string>; seen: { status: string; refreshing: boolean }[] }) {
  const { resource, refreshing } = useResource(k, load, RECORD_STALE_MS, true);
  seen.push({ status: resource.status === 'ready' ? 'ready:' + resource.data : resource.status, refreshing });
  return null;
}

const mount = async (k: string, load: () => Promise<string>, seen: { status: string; refreshing: boolean }[]) => {
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => { root.render(<Harness k={k} load={load} seen={seen} />); });
  await act(async () => { await Promise.resolve(); });
};
const last = (seen: { status: string; refreshing: boolean }[]) => seen[seen.length - 1]!;

it('نسخة أقل من ٥ دقايق بترسم من الكاش من غير أي طلب شبكة', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setResourceScope('cache-test-1');
  vi.useFakeTimers();
  const load = vi.fn(async () => 'البيانات');
  const seen: { status: string; refreshing: boolean }[] = [];
  await mount('record:a', load, seen);
  expect(last(seen).status).toBe('ready:البيانات');
  expect(load).toHaveBeenCalledTimes(1);
  await act(async () => root.unmount()); host.remove();
  vi.advanceTimersByTime(60_000);
  const seen2: { status: string; refreshing: boolean }[] = [];
  await mount('record:a', load, seen2);
  expect(last(seen2)).toEqual({ status: 'ready:البيانات', refreshing: false });
  expect(load).toHaveBeenCalledTimes(1); // مفيش نداء جديد: النسخة لسه طازة
});

it('نسخة أقدم من ٥ دقايق بترسم فورًا مع مؤشر تحديث، والطلب بيمشي في الخلفية', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setResourceScope('cache-test-2');
  vi.useFakeTimers();
  let resolveSecond: (v: string) => void = () => {};
  const load = vi.fn(async () => 'النسخة القديمة');
  const seen: { status: string; refreshing: boolean }[] = [];
  await mount('record:b', load, seen);
  await act(async () => root.unmount()); host.remove();
  vi.advanceTimersByTime(6 * 60_000);
  load.mockImplementationOnce(() => new Promise<string>((res) => { resolveSecond = res; }));
  const seen2: { status: string; refreshing: boolean }[] = [];
  await mount('record:b', load, seen2);
  // رسم فوري من الكاش + مؤشر تحديث، من غير skeleton
  expect(seen2.some((s) => s.status === 'ready:النسخة القديمة')).toBe(true);
  expect(last(seen2).refreshing).toBe(true);
  expect(load).toHaveBeenCalledTimes(2);
  await act(async () => { resolveSecond('النسخة الجديدة'); await Promise.resolve(); });
  expect(last(seen2)).toEqual({ status: 'ready:النسخة الجديدة', refreshing: false });
});

it('مفيش نسخة خالص ← skeleton (loading) وبعدها البيانات', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setResourceScope('cache-test-3');
  const seen: { status: string; refreshing: boolean }[] = [];
  await mount('record:c', async () => 'أول مرة', seen);
  expect(seen[0]!.status).toBe('loading');
  expect(last(seen)).toEqual({ status: 'ready:أول مرة', refreshing: false });
});
