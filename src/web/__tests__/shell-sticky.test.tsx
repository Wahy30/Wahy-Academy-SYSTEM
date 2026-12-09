/// <reference types="vite/client" />
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';

// QA جيميناي 4 ديسمبر 2026: الصفحة كانت بتتوسّع لـ533px على 390 بسبب الدرج المخفي وأزرار الهيدر،
// وشريط التحكم كان بيختفي مع السكرول. القواعد دي مثبتة هنا.
const css = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8') + readFileSync(new NodeURL('../list/list.css', import.meta.url), 'utf8') + readFileSync(new NodeURL('../control-panel.css', import.meta.url), 'utf8');
const tokensCss = readFileSync(new NodeURL('../tokens.css', import.meta.url), 'utf8');
const rules = (() => {
  const sheet = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return sheet.split('}').map(chunk => {
    const [sel, body] = chunk.split('{');
    return { sel: (sel ?? '').trim(), body: (body ?? '') };
  });
})();
// كل القواعد المطابقة بالترتيب: آخر قيمة موجودة للخاصية هي اللي بتتطبق فعلاً
const decl = (selector: string, prop: string) => {
  let value = '';
  for (const rule of rules.filter(r => r.sel.split(',').map(s => s.trim()).includes(selector))) {
    const m = new RegExp('(?:^|;)\\s*' + prop + '\\s*:\\s*([^;]+)').exec(rule.body);
    if (m) value = m[1]!.trim();
  }
  return value;
};

it('الشل ما بيوسّعش الصفحة على الموبايل: الدرج المخفي بره الـflow ومفيش سكرول أفقي', () => {
  expect(decl('.shell-all-pages', 'display')).toBe('none');
  expect(decl('html', 'overflow-x')).toBe('clip');
  expect(decl('body', 'max-width')).toBe('100%');
});

// QA 5 ديسمبر: رأس الجدول كان بينزل 98px جوه حاويته (إزاحة ثابتة) ويغطي صف. العقد الجديد: الرأس بيلتصق
// بـ0 جوه حاوية الجدول (هي الـscrollport)، والحماية من شريط الصفحة بتفضل scroll-padding على html.
it('شريط التحكم ثابت تحت النافبار، ورأس الجدول بيلتصق جوه حاويته مش بإزاحة', () => {
  expect(decl('.wahy-odoo-panel', 'position')).toBe('sticky');
  // ٩ ديسمبر ٢٠٢٦: القاعدة بتقرا التوكن من غير fallback — والتوكن معرّف في tokens.css،
  // فالقيمة اللي بعد الفاصلة كانت ميتة. التست بيتأكد من الاتنين.
  expect(decl('.wahy-odoo-panel', 'top')).toBe('var(--shell-bar-h)');
  expect(tokensCss).toMatch(/:root\s*\{[^}]*--shell-bar-h:\s*46px/);
  expect(decl('.wahy-odoo-panel', 'z-index')).toBe('25');
  expect(decl('.shell-bar', 'position')).toBe('sticky');
  expect(decl('.shell-bar', 'top')).toBe('0');
  expect(decl('.shell-bar', 'min-height')).toBe('46px');
  expect(css).not.toMatch(/(?:^|\n)\s*\.(?:shell-bar|launcher-bar)\s*\{[^}]*\bheight:\s*var\(--shell-bar-h\)/);
  expect(decl('.lv-table thead th', 'top')).toBe('0');
  expect(decl('html', 'scroll-padding-top')).toBe('calc(var(--shell-bar-h) + var(--cp-h, 71px))');
});

it('اسم الصفحة مش بيتكرر: عنوان الصفحة مخفي بصريًا وبيفضل لقارئ الشاشة', () => {
  expect(decl('.screen-heading > div > h2', 'clip-path')).toBe('inset(50%)');
  expect(decl('.screen-heading > div > h2', 'position')).toBe('absolute');
});

// طلب أحمد 5 ديسمبر 2026 (عن طريق المنسق): أيقونة البيت لازم تفضل في النافبار على الديسكتوب كمان،
// مش على الموبايل بس، وتروح على صفحة الأقسام (#/launcher) مش الداشبورد.
it('زرار «الأقسام» موجود في النافبار على الديسكتوب وفي الموبايل، وبيروح على صفحة الأقسام', () => {
  const src = readFileSync(new NodeURL('../shell/ShellBar.tsx', import.meta.url), 'utf8');
  expect(src).toMatch(/className="shell-home"/);
  expect(src).toMatch(/onNavigate\('launcher'\)/);
  expect(decl('.shell-bar .shell-home', 'align-items')).toBe('center');
});
