/// <reference types="vite/client" />
// قرار الأب 7 ديسمبر 2026 (بعد مراجعة ٣٩٠): أزرار الشاشات والفورمات والحوارات هدف لمسها ٤٤px،
// شريط كشف حساب الأسرة بيلف بدل ما يطلع بره الشاشة، ومربع التحديد في القوايم مساحة لمسه ٤٤px
// بالحشو مش بتكبير المربع. التست بيحرس القواعد نفسها في لايرها، مش لقطة شاشة.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';

const read = (path: string) => readFileSync(new NodeURL(path, import.meta.url), 'utf8');
const styles = read('../styles.css');
const list = read('../list/list.css');
const billing = read('../../modules/billing/ui/billing.css');
const statusbar = read('../form/statusbar.css');
// الملف فيه أكتر من بلوك ٦٤٠ — بنجيب البلوك اللي جواه القاعدة المطلوبة.
const mobileBlockWith = (css: string, needle: string) => {
  const at = css.indexOf(needle);
  expect(at, needle).toBeGreaterThan(-1);
  const start = css.lastIndexOf('@media (max-width: 640px)', at);
  expect(start, 'block for ' + needle).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf('\n}', at) + 2);
};

it('٤٤px هدف اللمس على الموبايل بييجي من توكن واحد، فقواعد الشاشات ما بتكسره', () => {
  // التوكن: ٣٠ على الديسكتوب، ٤٤ تحت ٦٤٠ — والقواعد بتقراه من غير fallback (٩ ديسمبر ٢٠٢٦)
  // قرار ٧ ديسمبر ٢٠٢٦: الارتفاع على العنصر نفسه (button/summary) — مفيش سيلكتور بيسمّي شاشة.
  expect(styles).toMatch(/^button \{[^}]*min-height:\s*var\(--control-min-h\)/m);
  expect(styles).toMatch(/^summary \{[^}]*min-height:\s*var\(--control-min-h\)/m);
  expect(styles).not.toMatch(/[.-][a-z-]*screen[^{]*\{[^}]*min-height:\s*var\(--control-min-h/);
  expect(statusbar).toMatch(/\.wahy-form-actions-toggle[^{]*\{[^}]*min-height:\s*var\(--control-min-h\)/);
  // والتوكن نفسه معرّف على الكثافتين، فمفيش قيمة تالتة تقدر تتسرّب
  expect(styles).toMatch(/:root\s*\{[^}]*--control-min-h:\s*30px/);
  expect(styles).toMatch(/:root\s*\{\s*--control-min-h:\s*44px/);
  const block = mobileBlockWith(styles, 'main button, main a.link, main [role="tab"]');
  expect(block).toMatch(/:root\s*\{\s*--control-min-h:\s*44px/);
  // وقاعدة اللمس العامة لسه موجودة للأزرار واللينكات والتابات
  expect(block).toMatch(/main button, main a\.link, main \[role="tab"\]/);
});

it('شريط كشف حساب الأسرة بيلف على سطور مش بيمد سطر واحد', () => {
  const rule = billing.slice(billing.indexOf('.family-statement-actions {'));
  const body = rule.slice(0, rule.indexOf('}'));
  expect(body).toMatch(/flex-wrap:\s*wrap/);
  expect(body).toMatch(/min-width:\s*0/);
  expect(billing).toMatch(/\.family-statement-actions label \{[^}]*min-width:\s*0/);
  expect(billing).toMatch(/\.family-statement-actions \[data-date-field\] \{[^}]*max-width:\s*100%/);
});

it('مربع التحديد في القوايم: مساحة اللمس ٤٤px بالحشو، والمربع نفسه ١٥px', () => {
  expect(list).toMatch(/\.lv-table \.lv-check input \{ width: 15px; height: 15px; \}/);
  // (inventory) القاعدة العامة `input, select, textarea { min-height: 40px }` بتخلي المربع ١٥×٤٠.
  expect(list).toMatch(/\.lv-table \.lv-check input\[type="checkbox"\] \{ min-height: 0; \}/);
  // (inventory) الحشو على td/th: `.screen-table-scroll:not(.no-cards) td` (0,2,1) بيغلب الصنف لوحده (0,2,0).
  const block = mobileBlockWith(list, '.lv-table td.lv-check, .lv-table th.lv-check {');
  expect(block).toMatch(/\.lv-table td\.lv-check, \.lv-table th\.lv-check \{[^}]*padding-block: 16px/);
  // (inventory) هدف اللمس ٤٤×٤٤ في بلوك اللمس. الـCSS هو اللي بيضمنه، مش حسبة في التست:
  // jsdom مفيهاش محرك رسم، فـ`getBoundingClientRect()` بترجع صفر وأي تست بيقيس صندوق بيكدب.
  expect(block).toMatch(/\.lv-table td\.lv-check, \.lv-table th\.lv-check \{[^}]*min-block-size: 44px/);
  expect(block).toMatch(/\.lv-table td\.lv-check, \.lv-table th\.lv-check \{[^}]*min-inline-size: 44px/);
  // ومفيش قاعدة تانية على نفس الخلية بتحط `min-block-size` أو `min-height` تنافسها —
  // الخاصية الموجودة ومغلوبة هي نفس العيب القديم (القاعدة كانت موجودة والمتصفح طبّق 4.8px).
  const listRules = list.replace(/\/\*[\s\S]*?\*\//g, ''); // الكومنتات بتتشال قبل الفحص
  const competing = [...listRules.matchAll(/[^{}]*\.lv-check[^{}]*\{[^}]*\}/g)]
    .map(m => m[0])
    .filter(rule => /min-block-size|min-height/.test(rule))
    .filter(rule => !/min-block-size: 44px/.test(rule))
    // القاعدة اللي بتقيس المربع نفسه (`.lv-check input`) مش الخلية — دي مش منافسة.
    .filter(rule => !/\.lv-check\s+(input|>)/.test(rule.split('{')[0]));
  expect(competing).toEqual([]);
  // 15px مربع + 14.5px فوق + 14.5px تحت = 44px
  expect(15 + 16 * 2).toBeGreaterThanOrEqual(44);
});
