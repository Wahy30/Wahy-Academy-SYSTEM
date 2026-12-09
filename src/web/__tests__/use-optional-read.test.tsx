// ٩ ديسمبر ٢٠٢٦ — عقد الهيلبر المشترك: فشل القراءة ≠ «مفيش بيانات».
// ده اللي بيمنع الغلطة ترجع في شاشة جديدة: أي بلوك بيستخدمه بياخد `failed` صريحة.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useOptionalRead, type OptionalRead } from '../use-optional-read';

let host: HTMLDivElement, root: Root, seen: OptionalRead<string> | null = null;
function Probe({ read }: { read: OptionalRead<string> }) { seen = read; return null; }
function Host({ k, load }: { k: string | null; load: (s: AbortSignal) => Promise<string> }) { return <Probe read={useOptionalRead(k, load)} />; }

beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); seen = null; });
afterEach(() => { act(() => root.unmount()); host.remove(); });

const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };

describe('useOptionalRead', () => {
  it('قراءة ناجحة: data موجودة و failed=false', async () => {
    await act(async () => root.render(<Host k="ok" load={async () => 'قيمة'} />));
    await flush();
    expect(seen).toEqual({ data: 'قيمة', failed: false });
  });

  it('قراءة فاشلة: failed=true و data=null — مش قيمة افتراضية', async () => {
    await act(async () => root.render(<Host k="bad" load={async () => { throw new Error('boom'); }} />));
    await flush();
    expect(seen).toEqual({ data: null, failed: true });
  });

  it('key=null معناه «مش محتاجين نقرا» — مفيش فشل ولا نداء', async () => {
    let calls = 0;
    await act(async () => root.render(<Host k={null} load={async () => { calls++; return 'x'; }} />));
    await flush();
    expect(seen).toEqual({ data: null, failed: false });
    expect(calls).toBe(0);
  });
});
