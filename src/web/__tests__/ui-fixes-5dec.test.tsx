/// <reference types="vite/client" />
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';
import { cairoDateToUtc } from '../format';

// إصلاحات الواجهات (ملاحظة QA 5 ديسمبر).
const css = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8');
const assistantCss = readFileSync(new NodeURL('../../modules/assistant/ui/assistantChat.css', import.meta.url), 'utf8');
const billingCss = readFileSync(new NodeURL('../../modules/billing/ui/billing.css', import.meta.url), 'utf8');

it('lays the mobile shell bar on one row instead of clipping the last tab', () => {
  // «حسابي» كان ظاهر «حـ» على 390 — الشريط بقى صف واحد (الأقسام + اسم القسم + زر القايمة) بدل السكرول الأفقي (مواصفة أحمد 5 ديسمبر، بند 2)
  expect(css).toMatch(/@media \(max-width: 900px\)[\s\S]*?\.shell-bar \{ flex-wrap: nowrap/);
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

it('docks the assistant into the top bar on every width and reserves its space', () => {
  // اختيار أحمد (ب): أيقونة في الشريط العلوي بدل الزر الطافي اللي كان بيغطي المحتوى — على كل المقاسات.
  expect(assistantCss).toMatch(/\.assistant-chat \{ position: fixed; top: calc\(\(var\(--shell-bar-h\) - 34px\) \/ 2\); inset-inline-end: 8px/);
  expect(assistantCss).not.toMatch(/\.assistant-chat \{[^}]*bottom: 24px/);
  expect(assistantCss).toMatch(/\.assistant-fab \{ width: 34px; height: 34px; border-radius: 10px/);
  // المساحة المحجوزة بقت ملكية واحدة: متغيّر مشترك، والشريطين بيقروا منه — مش رقم مكرر في كل بار.
  expect(css).toMatch(/:root \{[^}]*--shell-fab-slot: 46px/);
  expect(css).toMatch(/\.shell-bar \{[^}]*padding-inline-end: var\(--shell-fab-slot\)/);
  expect(css).toMatch(/\.launcher-bar \{[^}]*padding-inline-end: var\(--shell-fab-slot\)/);
});

it('gives every available-credit row its own card instead of glued rows', () => {
  expect(billingCss).toMatch(/\.invoice-credit-lots ul \{ list-style: none;[^}]*display: grid; gap: \.45rem/);
  expect(billingCss).toMatch(/\.invoice-credit-lots li \{ display: flex;[^}]*border: 1px solid var\(--border\)/);
});
