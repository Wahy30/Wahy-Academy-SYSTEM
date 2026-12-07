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
// الألوان بقت توكنز في tokens.css (مرحلة الألوان، 7 ديسمبر 2026). الاختبار بيقارن القيم بعد الفك.
const tokensCss = readFileSync('src/web/tokens.css', 'utf8');
const tok = (name: string) => {
  const m = new RegExp(`--${name}:\\s*(#[0-9a-f]{3,8})`, 'i').exec(tokensCss);
  if (!m) throw new Error('token not found: ' + name);
  return m[1]!.toLowerCase();
};
const resolve = (s: string) => s.replace(/var\(--(c-[a-z-]+)\)/g, (_, n: string) => tok(n));
// بيقبل القاعدة سواء كانت لوحدها أو في قايمة محدّدات (`.status-pill, .screen-badge {`).
const raw = (sel: string) => {
  const m = new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*[,{]').exec(css);
  if (!m) throw new Error('rule not found: ' + sel);
  const open = css.indexOf('{', m.index), close = css.indexOf('}', open);
  return css.slice(open + 1, close).replace(/\s+/g, ' ').trim();
};
const block = (sel: string) => resolve(raw(sel));

it('مقاس واحد للوسم في كل الشاشات — متغيّر واحد بس', () => {
  expect(css.match(/--status-pill-height:/g)).toHaveLength(1);
  expect(css.match(/--status-pill-font:/g)).toHaveLength(1);
  const base = block('.status-pill');
  expect(base).toContain('min-block-size: var(--status-pill-height)');
  expect(base).toContain('font-size: var(--status-pill-font)');
  // الوسم الموحّد بارتفاع ثابت، والغلاف القديم بيطول لو النص لف على سطرين.
  expect(css).toContain('.status-pill { height: var(--status-pill-height); }');
});

it('اللون المحايد ثابت في الكومبوننت مش من باليتة الصفحة (مفيش إطار بيج في الفواتير)', () => {
  const base = block('.status-pill');
  expect(raw('.status-pill')).toContain('--status-pill-border: var(--c-border)');
  expect(raw('.status-pill')).toContain('--status-pill-bg: var(--c-canvas)');
  expect(raw('.status-pill')).toContain('--status-pill-ink: var(--c-text)');
  // مش من باليتة الصفحة: مفيش var(--border) ولا أي متغيّر بيتقلب من الشاشة.
  expect(raw('.status-pill')).not.toContain('var(--border)');
});

// قرار مالك محمي (٧ ديسمبر 2026): التلات حالات ليهم تلات درجات مختلفة — متوحّدوش على درجة واحدة.
it('الاشتراكات: التلات حالات مختلفة بصريًا — نشط أخضر · موقوف مؤقتًا أصفر · موقوف أحمر', () => {
  const active = block('.status-pill[data-tone=success]');
  const paused = block('.status-pill[data-tone=warning]');
  const stopped = block('.status-pill[data-tone=danger]');
  expect(new Set([active, paused, stopped]).size).toBe(3);
  // قيم المقياس الواحد (ثابتة، مش توكنز الصفحة): أخضر #e5f4ec · أصفر #fff5d6 · أحمر #ffdad6.
  expect(active).toContain(tok('c-paid-bg'));
  expect(paused).toContain(tok('c-pending-bg'));
  // قرار أحمد: «موقوف نهائي» أحمر زي «ملغاة» في المستندات — نفس النوع.
  expect(stopped).toContain(tok('c-error-container'));
});

it('«صادرة» و«مسددة بالكامل» درجة واحدة، و«مسودة» و«معلوماتي» درجة واحدة', () => {
  expect(block('.status-pill[data-tone=success]')).toBe(block('.screen-badge[data-tone=success]'));
  // قرار 8 ديسمبر 2026: الدرجة بتعني الحالة مش الشاشة — مسودة المستند ومعلوماتي التسوية نفس الأزرق.
  expect(block('.status-pill[data-tone=info]')).toBe(block('.screen-badge[data-tone=info]'));
  // قرار أحمد 7 ديسمبر 2026: «ملغاة» محايدة (مقفولة، مش مشكلة) و«خطر» على Critical — لازم يفضلوا متفرقين.
  expect(block('.status-pill[data-tone=neutral]')).not.toBe(block('.status-pill[data-tone=danger]'));
  expect(block('.status-pill[data-tone=neutral]')).toContain(tok('c-tray'));
  // 7 ديسمبر 2026 (تباين): الرمادي على خلفية #f1f5f9 كان 4.34 — أقل من 4.5. بقى --c-ghost (6.92).
  expect(block('.status-pill[data-tone=neutral]')).toContain(tok('c-ghost'));
});

it('طلبات الدفع: نفس ألوان الشاشة قبل التوحيد (تحذير/نجاح/خطر)', () => {
  expect(block('.status-pill[data-tone=warning]')).toContain(tok('c-pending-bg'));
  expect(block('.status-pill[data-tone=success]')).toContain(tok('c-paid-bg'));
  expect(block('.status-pill[data-tone=danger]')).toContain(tok('c-error-container'));
});

it('وسم الجدول (screen-badge) بياخد نفس الخمس درجات بنفس القيم', () => {
  expect(block('.screen-badge[data-tone=success]')).toContain(tok('c-paid-bg'));
  expect(block('.screen-badge[data-tone=warning]')).toContain(tok('c-pending-bg'));
  expect(block('.screen-badge[data-tone=danger]')).toContain(tok('c-error-container'));
  expect(block('.screen-badge[data-tone=info]')).toContain(tok('c-info-bg'));
  // محايد بقى درجة كاملة في الخريطة (كان من غير قاعدة).
  expect(block('.screen-badge[data-tone=neutral]')).toContain(tok('c-tray'));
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
  expect(pills).toEqual([[null, 'success'], [null, 'danger'], [null, 'warning'], [null, 'success'], [null, 'success']]);
});
