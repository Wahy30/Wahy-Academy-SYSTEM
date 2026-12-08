import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ErrorState } from '../ui/components';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

// QA الموبايل 5 ديسمبر: التنبيه كان بيطلع برة الشاشة مع السكرول، ومفيش زر إغلاق.
it('error notice scrolls itself into view, takes focus, and can be closed', async () => {
  const scroll = vi.fn();
  (HTMLElement.prototype as unknown as { scrollIntoView: () => void }).scrollIntoView = scroll;
  await act(async () => root.render(<ErrorState message="مصدر «الدفعات» مقفول على النظام دلوقتي." />));
  // السكرول والتركيز بيتم بعد فريم واحد (عشان تحقق الحقول يحدد خانته الأول).
  await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
  const alert = host.querySelector<HTMLElement>('[role="alert"]');
  expect(alert).toBeTruthy();
  expect(alert!.getAttribute('tabindex')).toBe('-1');
  expect(scroll).toHaveBeenCalled();
  expect(document.activeElement).toBe(alert);
  const close = Array.from(host.querySelectorAll('button')).find(b => b.getAttribute('aria-label') === 'إغلاق التنبيه');
  expect(close).toBeDefined();
  await act(async () => close!.click());
  expect(host.querySelector('[role="alert"]')).toBeNull();
});

// تحقق الحقول بيحدد الخانة الناقصة — التنبيه مينفعش ياخد التركيز منها (CI 5 ديسمبر).
it('does not steal focus from a field the form already focused', async () => {
  const input = document.createElement('input');
  document.body.append(input);
  input.focus();
  const scroll = vi.fn();
  (HTMLElement.prototype as unknown as { scrollIntoView: () => void }).scrollIntoView = scroll;
  await act(async () => root.render(<ErrorState message="الاسم مطلوب." />));
  await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
  expect(scroll).toHaveBeenCalled();
  expect(document.activeElement).toBe(input);
  input.remove();
});

// فشل الشبكة (7 ديسمبر 2026): الجهاز فاصل عن الإنترنت → التنبيه بيقولها صريح، والرسالة الخاصة
// بالشاشة بتفضل معروضة (بنضيف سطر الشبكة، مش بنستبدل السبب الحقيقي).
it('says the device is offline next to the screen message when the browser is offline', async () => {
  const spy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await act(async () => root.render(<ErrorState message="" />));
  let alert = host.querySelector('[role="alert"]')!;
  expect(alert.textContent).toContain('مفيش اتصال بالإنترنت');
  expect(alert.textContent).toContain('مش قادر أوصل للنظام');
  await act(async () => root.render(<ErrorState message="مصدر «الدفعات» مقفول على النظام دلوقتي." />));
  alert = host.querySelector('[role="alert"]')!;
  expect(alert.textContent).toContain('مفيش اتصال بالإنترنت');
  expect(alert.textContent).toContain('مصدر «الدفعات» مقفول على النظام دلوقتي.');
  spy.mockRestore();
});
