// حراس هندسة القوايم (عيبا QA 5 ديسمبر 2026): عمود مستحيل الوصول على 701–1239، وزرار بره صندوق الشريط على 390.
// التست بيحرس القاعدة نفسها مش اللقطة: أي حاوية جدول لازم تتسحب أفقيًا، وشريط الأزرار لازم يكون صندوق سحب
// بأثر مرئي، ومفيش عنصر بينضغط أو يطلع بره الصندوق.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';

const styles = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8');
const panel = readFileSync(new NodeURL('../control-panel.css', import.meta.url), 'utf8');
const rule = (css: string, selector: string) => {
  const i = css.indexOf(selector + ' {');
  return i < 0 ? null : css.slice(i, css.indexOf('}', i) + 1);
};

it('حاوية القايمة بتتسحب أفقيًا، فمفيش عمود مقصوص على أي عرض', () => {
  const listView = rule(styles, '.list-view');
  expect(listView).not.toBeNull();
  expect(listView).toMatch(/overflow-x:\s*auto/);
  expect(listView).toMatch(/min-width:\s*0/);
});

it('شريط أزرار القايمة صندوق سحب على العرض الضيّق، بأثر تمرير مرئي وعناصر مش بتنضغط', () => {
  const i = panel.indexOf('@media (max-width: 900px)');
  expect(i).toBeGreaterThan(-1);
  const block = panel.slice(i);
  const actions = block.slice(block.indexOf('.wahy-odoo-panel .wahy-odoo-actions {'));
  const end = actions.indexOf('}');
  const body = actions.slice(0, end + 1);
  expect(body).toMatch(/overflow-x:\s*auto/);
  expect(body).toMatch(/max-width:\s*100%/);
  expect(body).toMatch(/min-width:\s*0/);
  // أثر مرئي للتمرير: فيد على الحافة أو شريط رفيع — مش مخفي
  expect(body).toMatch(/mask-image|scrollbar-width:\s*thin/);
  expect(body).not.toMatch(/scrollbar-width:\s*none/);
  expect(block).toMatch(/\.wahy-odoo-actions > \* \{ flex: 0 0 auto/);
});
