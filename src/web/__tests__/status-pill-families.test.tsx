// قرار أحمد 7 ديسمبر 2026: «طالما عملنا كومبوننت معيّن يبقى أي صفحة تستخدمه».
// الملف ده بيحرس الحاجتين اللي بيتكسروا بصريًا: المقاس الواحد، واللون المحايد الواحد
// (كان الإطار بيج/رمادي حسب باليتة الصفحة)، وإن الاشتراكات «نشط» و«موقوف» شكلهم واحد بالحرف.
import { readFileSync } from 'node:fs';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { StatusPill } from '../status/StatusPill';

let host: HTMLDivElement, root: Root;
afterEach(() => { act(() => root?.unmount()); host?.remove(); vi.unstubAllGlobals(); });
const css = readFileSync('src/web/status/status-pill.css', 'utf8');
const block = (sel: string) => { const i = css.indexOf(sel + ' '); const open = css.indexOf('{', i), close = css.indexOf('}', open); return css.slice(open + 1, close).replace(/\s+/g, ' ').trim(); };

it('مقاس واحد للوسم في كل الشاشات — متغيّر واحد بس', () => {
  expect(css.match(/--status-pill-height:/g)).toHaveLength(1);
  expect(css.match(/--status-pill-font:/g)).toHaveLength(1);
  expect(block('.status-pill')).toContain('height: var(--status-pill-height)');
  expect(block('.status-pill')).toContain('font-size: var(--status-pill-font)');
});

it('اللون المحايد ثابت في الكومبوننت مش من باليتة الصفحة (مفيش إطار بيج في الفواتير)', () => {
  const base = block('.status-pill');
  expect(base).toContain('--status-pill-border: #e2e7e5');
  expect(base).toContain('--status-pill-bg: #f8faf9');
  expect(base).toContain('--status-pill-ink: #33403c');
  expect(base).not.toContain('var(--border)');
});

it('الاشتراكات: التلات حالات مختلفة بصريًا — نشط أخضر · موقوف مؤقتًا أصفر · موقوف أحمر', () => {
  const active = block('.status-pill[data-family=subscription][data-tone=active]');
  const paused = block('.status-pill[data-family=subscription][data-tone=paused]');
  const stopped = block('.status-pill[data-family=subscription][data-tone=stopped]');
  expect(new Set([active, paused, stopped]).size).toBe(3);
  expect(active).toContain('var(--success-soft)');
  expect(paused).toContain('var(--warning-soft)');
  // قرار أحمد: «موقوف نهائي» أحمر زي «ملغاة» في المستندات — نفس النوع.
  expect(stopped).toContain('var(--danger-soft)');
});

it('«صادرة» و«مسددة بالكامل» هما الوحيدين اللي لونهم واحد — أي حالة تانية متفرّقة', () => {
  expect(block('.status-pill[data-family=document][data-tone=posted]')).toBe(block('.status-pill[data-family=settlement][data-tone=success]'));
  expect(block('.status-pill[data-family=document][data-tone=draft]')).not.toBe(block('.status-pill[data-family=settlement][data-tone=info]'));
  expect(block('.status-pill[data-family=document][data-tone=cancel]')).not.toBe(block('.status-pill[data-family=settlement][data-tone=danger]'));
});

it('طلبات الدفع: نفس ألوان الشاشة قبل التوحيد (تحذير/نجاح/خطر)', () => {
  expect(block('.status-pill[data-family=request][data-tone=pending]')).toContain('var(--warning-soft)');
  expect(block('.status-pill[data-family=request][data-tone=confirmed]')).toContain('var(--success-soft)');
  expect(block('.status-pill[data-family=request][data-tone=rejected]')).toContain('var(--danger-soft)');
});

it('كل حالة بتطلع بعيلتها ودرجتها', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  act(() => root.render(<>
    <StatusPill tone="active">نشط</StatusPill>
    <StatusPill tone="stopped">موقوف</StatusPill>
    <StatusPill tone="pending">قيد المراجعة</StatusPill>
    <StatusPill tone="posted">صادرة</StatusPill>
    <StatusPill tone="success">مسددة بالكامل</StatusPill>
  </>));
  const pills = [...host.querySelectorAll('.status-pill')].map(p => [p.getAttribute('data-family'), p.getAttribute('data-tone')]);
  expect(pills).toEqual([['subscription', 'active'], ['subscription', 'stopped'], ['request', 'pending'], ['document', 'posted'], ['settlement', 'success']]);
});
