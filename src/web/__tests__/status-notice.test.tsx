// StatusNotice: شريط تحذير/ملاحظة جوه شاشة شغالة — من غير سبب وخطوات، ومعاه إجراء اختياري واحد.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StatusNotice } from '../ui/StatusNotice';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const render = (node: ReactNode) => act(async () => root.render(node));

describe('StatusNotice', () => {
  it('بيرسم التحذير باللحن الصح', async () => {
    await render(<StatusNotice tone="warning" text="تاريخ الاستحقاق قبل بداية الفترة." />);
    expect(host.querySelector('.wahy-notice')?.getAttribute('data-tone')).toBe('warning');
    expect(host.textContent).toContain('تاريخ الاستحقاق');
  });
  it('مفيش قايمة خطوات ومفيش زرار إغلاق', async () => {
    await render(<StatusNotice tone="info" text="القيم معروضة من آخر حفظ." />);
    expect(host.querySelectorAll('li').length).toBe(0);
    expect(host.textContent).not.toContain('إغلاق');
  });
  it('الإجراء الاختياري بيشتغل', async () => {
    const onClick = vi.fn();
    await render(<StatusNotice tone="danger" text="سعر بند اتغير." action={{ label: 'راجع البند', onClick }} />);
    const btn = host.querySelector('button')!;
    expect(btn.textContent).toBe('راجع البند');
    await act(async () => btn.click());
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
