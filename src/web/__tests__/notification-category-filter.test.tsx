/// <reference types="vite/client" />
// فلتر التصنيف في مركز الإشعارات (قرار لجنة 7 ديسمبر 2026): «مالية/أعمال» تصنيف أول-class،
// والفلتر بيتبعت للسيرفر (مش تصفية في الواجهة) عشان الصفحات والعداد يفضلوا صح.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';
import { NOTIFICATION_CATEGORY_FILTERS, NOTIFICATION_CATEGORY_LABELS } from '../../shared/system-notifications';

const bell = readFileSync(new NodeURL('../shell/NotificationBell.tsx', import.meta.url), 'utf8');

it('«مالية/أعمال» أول تصنيف بعد «الكل» في الفلتر', () => {
  expect(NOTIFICATION_CATEGORY_FILTERS[0]).toBe('all');
  expect(NOTIFICATION_CATEGORY_FILTERS[1]).toBe('business');
  expect(NOTIFICATION_CATEGORY_LABELS.business).toBe('مالية/أعمال');
  for (const c of NOTIFICATION_CATEGORY_FILTERS) if (c !== 'all') expect(NOTIFICATION_CATEGORY_LABELS[c]).toBeTruthy();
});

it('الجرس بيبعت التصنيف للسيرفر وبيعرضه كـselect متاح بالكيبورد', () => {
  expect(bell).toMatch(/&category=' \+ cat/);
  // ٨ ديسمبر ٢٠٢٦: الـselect بقى على `LabelSelect` المشترك، فالاسم بينزل كـ`ariaLabel` والكومبوننت بيحطه `aria-label` على الـselect.
  expect(bell).toMatch(/ariaLabel="فلتر تصنيف الإشعارات"/);
  expect(bell).toMatch(/NOTIFICATION_CATEGORY_FILTERS\.map/);
  expect(bell).toMatch(/\[open, n\.filter, n\.category\]/);
  expect(bell).toMatch(/n\.load\(n\.filter, n\.cursor, n\.category\)/);
});
