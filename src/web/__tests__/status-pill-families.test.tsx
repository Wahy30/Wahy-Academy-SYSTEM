// قرار أحمد 7 ديسمبر 2026: «طالما عملنا كومبوننت معيّن يبقى أي صفحة تستخدمه».
// الملف ده بيحرس الحاجتين اللي بيتكسروا بصريًا: المقاس الواحد، واللون المحايد الواحد
// (كان الإطار بيج/رمادي حسب باليتة الصفحة)، وإن الاشتراكات «نشط» و«موقوف» شكلهم واحد بالحرف.
import { readFileSync } from 'node:fs';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { StatusPill } from '../ui/status/StatusPill';
import { TONE_OF } from '../ui/status/tones';

let host: HTMLDivElement, root: Root;
afterEach(() => { act(() => root?.unmount()); host?.remove(); vi.unstubAllGlobals(); });
const css = readFileSync('src/web/ui/status/status-pill.css', 'utf8');
// كل اللون بقى في tokens.css (قرار ٨ ديسمبر ٢٠٢٦): الشارة بتشاور على `--status-*` واللي بيشاور على `--c-*`.
// الاختبار بيفك السلسلة كلها ويقارن القيمة النهائية، عشان يفضل بيحرس اللون الحقيقي مش اسم المتغير.
const tokensCss = readFileSync('src/web/tokens.css', 'utf8');
const declared = new Map<string, string>();
for (const m of tokensCss.matchAll(/(--[a-zA-Z0-9-]+)\s*:\s*([^;]+);/g)) declared.set(m[1]!, m[2]!.trim());
const resolveVars = (s: string, depth = 0): string => depth > 6 ? s
  : s.replace(/var\((--[a-z0-9-]+)\)/g, (_, n: string) => resolveVars(declared.get(n) ?? `var(${n})`, depth + 1));
const tok = (name: string) => {
  const value = resolveVars(`var(--${name})`).trim();
  if (!/^#[0-9a-f]{3,8}$/i.test(value)) throw new Error('token is not a literal colour: ' + name + ' = ' + value);
  return value.toLowerCase();
};
// بيقبل القاعدة سواء كانت لوحدها أو في قايمة محدّدات (`.status-pill, .screen-badge {`).
const raw = (sel: string) => {
  const m = new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*[,{]').exec(css);
  if (!m) throw new Error('rule not found: ' + sel);
  const open = css.indexOf('{', m.index), close = css.indexOf('}', open);
  return css.slice(open + 1, close).replace(/\s+/g, ' ').trim();
};
const block = (sel: string) => resolveVars(raw(sel));

it('مقاس واحد للوسم في كل الشاشات — تعريف واحد لكل مقاس في tokens.css', () => {
  for (const name of ['--status-h-sm', '--status-h-md', '--status-h-count', '--status-font-sm', '--status-font-md', '--status-font-count'])
    expect(tokensCss.match(new RegExp(`${name}:`, 'g')), name).toHaveLength(1);
  const base = raw('.status-pill');
  expect(base).toContain('--status-h: var(--status-h-sm)');
  expect(base).toContain('--status-font: var(--status-font-sm)');
  expect(base).toContain('min-block-size: var(--status-h)');
  expect(base).toContain('font-size: var(--status-font)');
  // الوسم الموحّد بارتفاع ثابت، والغلاف القديم بيطول لو النص لف على سطرين.
  expect(css).toContain('.status-pill { height: var(--status-h); }');
});

it('اللون المحايد ثابت في الكومبوننت مش من باليتة الصفحة (مفيش إطار بيج في الفواتير)', () => {
  const base = raw('.status-pill');
  expect(base).toContain('--status-bg: var(--status-neutral-bg)');
  expect(base).toContain('--status-line: var(--status-neutral-border)');
  expect(base).toContain('--status-ink: var(--status-neutral-ink)');
  // مش من باليتة الصفحة: مفيش متغيّر بيتقلب من الشاشة.
  expect(base).not.toContain('var(--border)');
  expect(base).not.toContain('var(--warning-soft)');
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

it('«صادرة» و«مسددة بالكامل» درجة واحدة، و«مسودة» محايد مش أزرق', () => {
  expect(block('.status-pill[data-tone=success]')).toBe(block('.screen-badge[data-tone=success]'));
  // قرار 8 ديسمبر 2026: الدرجة بتعني الحالة مش الشاشة — نفس الحالة بنفس القيم في الوسم والشارة.
  expect(block('.status-pill[data-tone=info]')).toBe(block('.screen-badge[data-tone=info]'));
  // قرار ٨ ديسمبر ٢٠٢٦: «مسودة» محايد — السيان #17a2b8 كان لون سادس، والأزرق المعلوماتي مش معناها.
  expect(TONE_OF.draft).toBe('neutral');
  expect(block('.status-pill[data-tone=info]')).not.toBe(block('.status-pill[data-tone=neutral]'));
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
