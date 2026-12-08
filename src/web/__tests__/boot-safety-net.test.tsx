import { readFileSync } from 'node:fs';
import { BOOT_FAIL_LABEL, BOOT_FAIL_TEXT } from '../../shared/error-text';
import { afterEach, expect, it, vi } from 'vitest';
// شبكة الأمان في index.html (٨ ديسمبر ٢٠٢٦): لازم تشتغل من غير الباندل خالص، عشان كده التست بياخد
// السكريبت المضمّن من الملف نفسه وينفّذه في jsdom — مش بيستورد أي حاجة من `src`.
const html = readFileSync('index.html', 'utf8');
const inline = html.match(/<script>([\s\S]*?)<\/script>/)![1]!;
const LOADER = '<div class="boot-loader" role="status"><span>بيحمّل النظام…</span></div>';

function run(rootInner: string) {
  document.documentElement.innerHTML = `<body><div id="root">${rootInner}</div></body>`;
  vi.useFakeTimers();
  new Function(inline)();
  vi.advanceTimersByTime(8000);
  return document.getElementById('root')!;
}
afterEach(() => { vi.useRealTimers(); });

it('باندل مقطوع: بعد ٨ ثواني المؤشر بيتحوّل لرسالة حقيقية وزرار تحديث', () => {
  const root = run(LOADER);
  expect(root.querySelector('.boot-loader')).toBeNull();
  const box = root.querySelector('.boot-failed')!;
  expect(box.textContent).toContain('الصفحة ما حملتش');
  expect(box.getAttribute('role')).toBe('alert');
  expect(box.querySelector('button')!.textContent).toBe('تحديث الصفحة');
});

it('التطبيق ركب: المؤشر بيتشال، ومفيش أي تدخّل', () => {
  const root = run('<div class="shell">التطبيق شغال</div>');
  expect(root.textContent).toBe('التطبيق شغال');
  expect(root.querySelector('.boot-failed')).toBeNull();
});

it('نص index.html مطابق للنص في shared/error-text.ts (مكرر عن قصد، والمطابقة بتتحرس)', () => {
  expect(html).toContain(BOOT_FAIL_TEXT);
  expect(html).toContain(BOOT_FAIL_LABEL);
});
