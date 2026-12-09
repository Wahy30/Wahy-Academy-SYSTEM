import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DateField } from '../../ui/components';

/**
 * `DateField` كان بيرسم رسالة الخطأ بإيد الشاشة في `<span>` جنبه. بقى بياخد `error` من عقد الفورم
 * زي أي حقل تاني، ومعاه النجمة من `RequiredMark` — من غير ما نلمس منطق الفتح/القفل أو البوبوفر.
 */
describe('حقل التاريخ ورسالة العقد', () => {
  let host: HTMLDivElement, root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  const render = async (element: React.ReactNode) => { await act(async () => root.render(element)); };
  const trigger = () => host.querySelector<HTMLButtonElement>('[data-date-field]')!;

  it('بيعرض رسالة العقد جنبه، وبيوصّلها بقارئ الشاشة', async () => {
    await render(<DateField label="موعد المتابعة" value="" onChange={() => {}} error="اختار موعد المتابعة من التقويم." />);
    const message = host.querySelector('.field-error')!;
    expect(message.textContent).toBe('اختار موعد المتابعة من التقويم.');
    expect(trigger().getAttribute('aria-invalid')).toBe('true');
    expect(trigger().getAttribute('aria-describedby')).toContain(message.id);
  });

  it('بياخد النجمة من مكان واحد لما يكون إجباري', async () => {
    await render(<DateField label="موعد المتابعة" value="" onChange={() => {}} required />);
    expect(host.textContent).toContain('*');
    expect(trigger().getAttribute('aria-required')).toBe('true');
  });

  it('من غير رسالة مابيرسمش سطر خطأ، والحقل بيفتح زي ما هو', async () => {
    await render(<DateField label="موعد المتابعة" value="" onChange={() => {}} />);
    expect(host.querySelector('.field-error')).toBeNull();
    expect(trigger().getAttribute('aria-invalid')).toBeNull();
    await act(async () => trigger().click());
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('.date-cal')).not.toBeNull();
  });
});
