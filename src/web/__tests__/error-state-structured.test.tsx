// ErrorState بالشكل الجديد: سبب + خطوات إصلاح أفعال. والشكل القديم (رسالة واحدة) لسه شغّال لحد ما الدفعة تخلصه.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorState } from '../ui/components';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const render = (node: ReactNode) => act(async () => root.render(node));

describe('ErrorState', () => {
  it('بيرسم السبب وخطوات الإصلاح كقايمة مرقّمة', async () => {
    await render(<ErrorState cause="السيرفر رجّع خطأ وهو بيجيب الفواتير." fixSteps={['اضغط «تحديث البيانات»', 'لو لسه بيحصل، ابعت للمالك وقت حدوثه']} />);
    expect(host.textContent).toContain('السيرفر رجّع خطأ');
    const items = host.querySelectorAll('.screen-error-steps li');
    expect(items.length).toBe(2);
    expect(items[1].textContent).toContain('ابعت للمالك');
  });

  it('الشكل القديم (رسالة واحدة) لسه بيرسم من غير قايمة خطوات', async () => {
    await render(<ErrorState message="مش قادر أجيب البيانات." />);
    expect(host.textContent).toContain('مش قادر أجيب البيانات');
    expect(host.querySelector('.screen-error-steps')).toBeNull();
  });
});
