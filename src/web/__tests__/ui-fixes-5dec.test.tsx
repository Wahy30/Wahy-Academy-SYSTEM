/// <reference types="vite/client" />
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';
import { cairoDateToUtc } from '../format';

// إصلاحات الواجهات (ملاحظة QA 5 ديسمبر).
const css = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8') + readFileSync(new NodeURL('../list/list.css', import.meta.url), 'utf8') + readFileSync(new NodeURL('../control-panel.css', import.meta.url), 'utf8');
const assistantCss = readFileSync(new NodeURL('../../modules/assistant/ui/assistantChat.css', import.meta.url), 'utf8');
const billingCss = readFileSync(new NodeURL('../../modules/billing/ui/billing.css', import.meta.url), 'utf8');

it('keeps the full section name and permits wrapping only when the row does not fit', () => {
  expect(css).toMatch(/@media \(max-width: 900px\)[\s\S]*?\.shell-bar \{ flex-wrap: wrap/);
  expect(css).toMatch(/\.shell-section-name \{[^}]*white-space: normal; overflow-wrap: anywhere;[^}]*max-width: 100%; flex: 0 0 auto/);
  expect(css).toMatch(/@media \(max-width: 900px\)[\s\S]*?\.shell-section-name \{ flex: 1 0 auto/);
  expect(css).not.toMatch(/\.shell-section-name\s*\{[^}]*text-overflow:\s*ellipsis/);
  expect(css).toMatch(/@media \(min-width: 901px\) \{ \.shell-bar\.launcher-bar \{ min-height: 34px; \} \}/);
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

it('keeps the breadcrumb parent level on a phone instead of hiding it', () => {
  // قرار أحمد 5 ديسمبر: «الحسابات › فواتير الأسر» لازم يبان على الموبايل زي الديسكتوب، والاسم بيتقص بنقاط لو ضاقت المساحة
  expect(css).toMatch(/@media \(max-width: 900px\)[\s\S]*?\.cp-crumbs \.cp-crumb, \.cp-crumbs \.cp-sep \{ display: inline/);
  expect(css).not.toMatch(/\.cp-crumbs \.cp-crumb, \.cp-crumbs \.cp-sep \{ display: none/);
});

it('keeps the assistant trigger in the top bar flow and only the dialog in the overlay layer', () => {
  expect(assistantCss).toMatch(/\.assistant-chat \{ display: flex; align-items: center; flex: none/);
  expect(assistantCss).not.toMatch(/\.assistant-(?:chat|fab)\s*\{[^}]*position:\s*(?:fixed|absolute)/);
  expect(assistantCss).toMatch(/\.assistant-fab \{ width: 34px; height: 34px; border-radius: 10px/);
  expect(assistantCss).toMatch(/\.assistant-panel \{ position: fixed; z-index: 70/);
  expect(assistantCss).toContain('@media print { .assistant-chat, .assistant-panel { display: none; } }');
  expect(css).not.toContain('--shell-fab-slot');
  expect(css).toMatch(/\.shell-trailing \{ display: flex; align-items: center; gap: \.5rem/);
  expect(css).toMatch(/@media \(max-width: 480px\)[\s\S]*?\.shell-home-label, \.shell-panel-label \{ display: none/);
  expect(css).toMatch(/@media \(max-width: 480px\)[\s\S]*?\.shell-panel-icon \{ display: grid/);
});

it('gives every available-credit row its own separated line instead of glued rows', () => {
  // ٧ ديسمبر ٢٠٢٦: تعريف واحد — سطور مفصولة بخط (كان كارت هنا وصفحة الفاتورة بتلغيه).
  expect(billingCss).toMatch(/\.invoice-credit-lots ul \{ list-style: none;[^}]*display: grid; gap: 0; border-block: 1px solid var\(--border\)/);
  expect(billingCss).toMatch(/\.invoice-credit-lots li \+ li \{ border-block-start: 1px solid var\(--border\)/);
  expect(billingCss).not.toMatch(/\.invoice-route \.invoice-credit-lots/);
});
