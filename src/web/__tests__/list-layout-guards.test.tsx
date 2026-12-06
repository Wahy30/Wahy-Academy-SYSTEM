// حراس هندسة القوايم (عيبا QA 5 ديسمبر 2026): عمود مستحيل الوصول على 701–1239، وزرار بره صندوق الشريط على 390.
// التست بيحرس القاعدة نفسها مش اللقطة: أي حاوية جدول لازم تتسحب أفقيًا، وشريط الأزرار لازم يكون صندوق سحب
// بأثر مرئي، ومفيش عنصر بينضغط أو يطلع بره الصندوق.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';

const styles = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8') + readFileSync(new NodeURL('../list/list.css', import.meta.url), 'utf8') + readFileSync(new NodeURL('../control-panel.css', import.meta.url), 'utf8');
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
  // أثر مرئي للتمرير: شريط رفيع ظاهر + عنصر فيد حقيقي في الـDOM (مش mask-image)
  expect(body).toMatch(/scrollbar-width:\s*thin/);
  expect(panel).toMatch(/\.wahy-odoo-actions-fade \{/);
  expect(panel).not.toMatch(/mask-image/);
  expect(body).not.toMatch(/scrollbar-width:\s*none/);
  expect(block).toMatch(/\.wahy-odoo-actions > \* \{ flex: 0 0 auto/);
});

it('من 1024 وطلع جدول قايمة الفواتير بيدخل الحاوية بدون سحب (عيب 1280 وعيب 1024)', () => {
  const styles = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8') + readFileSync(new NodeURL('../list/list.css', import.meta.url), 'utf8') + readFileSync(new NodeURL('../control-panel.css', import.meta.url), 'utf8');
  const i = styles.indexOf('@media (min-width: 1024px) {');
  expect(i).toBeGreaterThan(-1);
  const block = styles.slice(i, styles.indexOf('}', styles.indexOf('nth-child(5)')) + 1);
  expect(block).toMatch(/table-layout:\s*fixed/);
  expect(block).toMatch(/overflow:\s*hidden/);
  expect(block).toMatch(/\.lv-end[^{]*\{\s*width:\s*9rem/);
  expect(block).toMatch(/nth-child\(5\)[^{]*\{\s*width:\s*7\.5rem/);
  expect(block).toMatch(/padding-inline:\s*\.4rem/);
});
it('رقم الفاتورة ما بيتقصّش بنقاط على 1280 و1366 — القص على اسم الأسرة بس (عيب QA 5 ديسمبر)', () => {
  const styles = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8') + readFileSync(new NodeURL('../list/list.css', import.meta.url), 'utf8') + readFileSync(new NodeURL('../control-panel.css', import.meta.url), 'utf8');
  const i = styles.indexOf('@media (min-width: 1024px) {');
  const block = styles.slice(i, styles.indexOf('\n}', i));
  const link = block.slice(block.indexOf('.billing-cell > .billing-invoice-link {'));
  const body = link.slice(0, link.indexOf('}'));
  expect(body).toMatch(/max-width:\s*none/);
  expect(body).toMatch(/overflow:\s*visible/);
  expect(body).toMatch(/text-overflow:\s*clip/);
  const family = block.slice(block.indexOf('.billing-cell > .billing-family {'));
  const fbody = family.slice(0, family.indexOf('}'));
  expect(fbody).toMatch(/flex:\s*1 1 auto/);
  expect(fbody).toMatch(/min-width:\s*0/);
});
it('على 1024–1279 خلية «الأسرة / الفاتورة» بتلف على سطرين وأعمدة الفلوس أضيق (منع تراكب «إرجاع لمسودة»)', () => {
  const styles = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8') + readFileSync(new NodeURL('../list/list.css', import.meta.url), 'utf8') + readFileSync(new NodeURL('../control-panel.css', import.meta.url), 'utf8');
  const i = styles.indexOf('@media (min-width: 1024px) and (max-width: 1279px) {');
  expect(i).toBeGreaterThan(-1);
  const block = styles.slice(i, styles.indexOf('\n}', i));
  expect(block).toMatch(/\.lv-end[^{]*\{\s*width:\s*8rem/);
  expect(block).toMatch(/nth-child\(5\)[^{]*\{\s*width:\s*6\.5rem/);
  expect(block).toMatch(/\.billing-cell \{[^}]*flex-direction:\s*column/);
});
it('رأس الجدول الثابت بيلتصق بـ0 جوه حاويته، مش بإزاحة ثابتة تحت شريط الصفحة (QA 5 ديسمبر)', () => {
  const styles = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8') + readFileSync(new NodeURL('../list/list.css', import.meta.url), 'utf8') + readFileSync(new NodeURL('../control-panel.css', import.meta.url), 'utf8');
  const i = styles.indexOf('.screen-table-scroll thead th,');
  expect(i).toBeGreaterThan(-1);
  const block = styles.slice(i, styles.indexOf('}', i) + 1);
  expect(block).toMatch(/inset-block-start:\s*0/);
  expect(block).not.toMatch(/inset-block-start:\s*calc/);
  const lv = styles.indexOf('.lv-table thead th { position: sticky;');
  expect(styles.slice(lv, styles.indexOf('}', lv))).toMatch(/top:\s*0/);
});
it('اسم الأسرة الطويل بيتقص بنقاط على كل المقاسات من 1024 وطلع', () => {
  const styles = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8') + readFileSync(new NodeURL('../list/list.css', import.meta.url), 'utf8') + readFileSync(new NodeURL('../control-panel.css', import.meta.url), 'utf8');
  const rule = '.billing-cell > * { max-width: 100%; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }';
  expect(styles.split(rule)).toHaveLength(2);
  const at = styles.indexOf(rule), wide = styles.lastIndexOf('@media (min-width: 1024px) {', at);
  expect(wide).toBeGreaterThan(-1);
  expect(styles.slice(wide, at)).not.toContain('@media (min-width: 1024px) and (max-width: 1279px)');
});
it('«تصدير CSV» أول زرار في شريط التحكم (أقصى اليمين في RTL) فبيبان عند الراحة', () => {
  const source = readFileSync(new NodeURL('../ControlPanel.tsx', import.meta.url), 'utf8');
  const actions = source.slice(source.indexOf('const actions = <>'));
  const exportAt = actions.indexOf('className="secondary"');
  const restAt = actions.indexOf('{cfg.actions}');
  expect(exportAt).toBeGreaterThan(-1);
  expect(restAt).toBeGreaterThan(-1);
  expect(exportAt).toBeLessThan(restAt);
  expect(source).toMatch(/data-testid="actions-fade"/);
  // عيب QA: الفيد ماكانش بيترندر لأن الـeffect كان بيقرا ref.current وهو لسه null (الشريط بيتحرّك في slot بعد الـmount).
  // الحل: callback ref بيسمع أول ما العنصر يتعلّق، مش effect بـ[] على ref.
  expect(source).toMatch(/ref=\{attachActions\}/);
  expect(source).toMatch(/const attachActions = useCallback/);
  expect(source).toMatch(/scrollWidth - el\.clientWidth > 1/);
  expect(source).not.toMatch(/const el = actionsRef\.current;\s*\n\s*if \(!el\) return;/);
});
