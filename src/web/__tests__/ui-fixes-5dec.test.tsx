/// <reference types="vite/client" />
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';
import { cairoDateToUtc } from '../format';

// إصلاحات الواجهات (ملاحظة QA 5 ديسمبر).
const css = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8');

it('lays the mobile shell bar on two rows instead of clipping the last tab', () => {
  // «حسابي» كان ظاهر «حـ» على 390 — الشريط بقى بيلف والمنيو بيلف معاه بدل السكرول الأفقي
  expect(css).toMatch(/@media \(max-width: 900px\)[\s\S]*?\.shell-bar \{ flex-wrap: wrap/);
  expect(css).toMatch(/\.shell-menu \{ flex: 1 0 100%; order: 3; overflow-x: visible; flex-wrap: wrap/);
});

it('wraps the breadcrumb title on a phone instead of cutting it mid-word', () => {
  expect(css).toMatch(/@media \(max-width: 700px\)[\s\S]*?\.cp-crumbs \.topbar-title strong \{ white-space: normal; overflow: visible; text-overflow: clip/);
});

it('turns a Cairo calendar date into midnight Cairo time for the payment date field', () => {
  expect(cairoDateToUtc('2026-12-05')).toBe('2026-12-04T22:00:00.000Z');
  expect(cairoDateToUtc('2026-07-01')).toBe('2026-06-30T21:00:00.000Z');
  expect(cairoDateToUtc('2026-12-05T10:00')).toBeNull();
  expect(cairoDateToUtc('')).toBeNull();
});
