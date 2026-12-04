// جدول الأسر (QA على 1280، 4 ديسمبر 2026): العمود الأول كان بيتثبت تحت 1100px بس، فظهر مش ثابت على 1280.
// القاعدة بقت على كل المقاسات، والاستثناء الوحيد هو كروت الموبايل تحت 640px.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';

const css = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8').replace(/\s+/g, ' ');

it('عمود الأسرة 240px وثابت على كل المقاسات، مش جوّه media query', () => {
  expect(css).toContain('.families-table th:first-child, .families-table td:first-child { width: 15rem; min-width: 15rem; }');
  expect(css).toContain('.families-table th:first-child, .families-table td:first-child { position: sticky; inset-inline-start: 3rem; z-index: 2;');
  expect(css).toContain('.families-table thead tr::before, .families-table tbody tr::before { position: sticky; inset-inline-start: 0;');
  expect(css).not.toContain('max-width: 1100px');
});

it('كروت الموبايل تحت 640px بتلغي التثبيت', () => {
  expect(css).toContain('.families-table th:first-child, .families-table td:first-child { position: static; width: auto; min-width: 0; }');
});
