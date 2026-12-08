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

it('توزيع أعمدة قايمة الفواتير بالمحتوى في الكومبوننت المشترك — ومفيش override على مستوى الشاشة', () => {
  const list = readFileSync(new NodeURL('../list/list.css', import.meta.url), 'utf8');
  const styles = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8');
  // طلب أحمد 7 ديسمبر 2026: كل عمود بعرض محتواه، والزيادة كلها للعمود المعلَّم `.lv-grow`.
  // `table-layout: auto` جزء من القاعدة: مع `fixed` أي `width: 1%` بتطلع ١٪ حرفيًا فالعمود بيتفعّص.
  expect(list).toMatch(/table\[data-sizing="content"\]\s*\{\s*table-layout:\s*auto/);
  expect(list).toMatch(/th:not\(\.lv-grow\):not\(\.lv-check\)\s*\{\s*width:\s*1%/);
  expect(list).toMatch(/thead th\.lv-grow\s*\{\s*width:\s*auto/);
  expect(list).toMatch(/tbody td:not\(\.lv-grow\)\s*\{\s*white-space:\s*nowrap/);
  // ومفيش قاعدة تخطيط/عرض على مستوى شاشة واحدة تغلبها
  expect(styles).not.toMatch(/\.billing-screen[^{}]*\.lv-table[^{}]*\{[^}]*(table-layout|width:)/);
});
it('الجدول ما بيتحوّلش لعرض بالمحتوى غير لما عمود يعلن grow — القوايم التانية زي ما هي', () => {
  const src = readFileSync(new NodeURL('../list/ListView.tsx', import.meta.url), 'utf8');
  expect(src).toMatch(/grow\?:\s*boolean/);
  expect(src).toMatch(/const contentSized = columns\.some\(c => c\.grow\)/);
  // الترحيل على المسار المشترك: ListView بتمرّر العلم للـadapter، و`DataTable` هي اللي بتحط `data-sizing` على الجدول.
  expect(src).toMatch(/contentSized=\{contentSized\}/);
  const comp = readFileSync(new NodeURL('../ui/components.tsx', import.meta.url), 'utf8');
  expect(comp).toMatch(/data-sizing=\{contentSized\?'content':undefined\}/);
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

it('هيدر الليست بيلبس كلاسه من الكومبوننت، ومفيش قاعدة بتحكم شكله من برّاه (8 ديسمبر 2026)', () => {
  const list = readFileSync(new NodeURL('../list/list.css', import.meta.url), 'utf8');
  const comp = readFileSync(new NodeURL('../ui/components.tsx', import.meta.url), 'utf8');
  // PageHeader عارف إنه في ليست من ListLayoutCtx، فبيعلنها بنفسه بدل ما الشل يلغي شكله بـhtml[data-layout="list"].
  expect(comp).toMatch(/listLayout \? 'screen-heading screen-heading--list' : 'screen-heading'/);
  expect(list).toMatch(/\.screen-heading\.screen-heading--list\s*\{\s*margin:\s*0;\s*padding:\s*\.4rem 1rem 0/);
  expect(list).not.toMatch(/main \.screen-heading/);
  // display:none على h2 اتشال: القاعدة العامة .screen-heading > div > h2 بتخفيه بنفس الشكل.
  expect(list).not.toMatch(/main \.screen-heading h2/);
});

it('السطر التانوي في الخلية مقاس واحد، ومفيش استثناء لصفحات الليست (8 ديسمبر 2026)', () => {
  const styles = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8');
  const list = readFileSync(new NodeURL('../list/list.css', import.meta.url), 'utf8');
  expect(styles).toMatch(/\.cell-sub \{ display: block; font-size: \.74rem;/);
  expect(list).not.toMatch(/\.cell-sub/);
});

it('كثافة صفوف الليست ملك الجدول نفسه، مش قاعدة على main (8 ديسمبر 2026)', () => {
  const list = readFileSync(new NodeURL('../list/list.css', import.meta.url), 'utf8');
  const comp = readFileSync(new NodeURL('../ui/components.tsx', import.meta.url), 'utf8');
  const view = readFileSync(new NodeURL('../list/ListView.tsx', import.meta.url), 'utf8');
  expect(list).toMatch(/table\[data-density="list"\] tbody :is\(td, th\) \{ height: var\(--list-row-h\)/);
  expect(list).toMatch(/table\[data-density="list"\] :is\(th, td\):first-child \{ padding-inline-start: 1rem/);
  expect(list).not.toMatch(/data-layout="list"\] main table tbody :is\(td/);
  expect(list).not.toMatch(/data-layout="list"\] main table :is\(thead th\)/);
  expect(comp).toMatch(/data-density=\{listLayout\?'list':undefined\}/);
  expect(view).toMatch(/data-density=\{listLayout\?'list':undefined\}/);
});
it('خلية الجدول بتمنع خروج المحتوى، وقايمة الصف مستثناة — عيب 8 ديسمبر (تداخل «الحصة» في «الأسرة»)', () => {
  const styles = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8');
  expect(styles).toMatch(/\.screen-table-scroll td \{ overflow: hidden; \}/);
  expect(styles).toMatch(/\.screen-table-scroll td:has\(\.row-menu\) \{ overflow: visible; \}/);
  expect(styles).toMatch(/\.screen-table-scroll td button\.link \{[^}]*max-inline-size: 100%;[^}]*overflow: hidden;[^}]*text-overflow: ellipsis;/);
});
it('الشاشات بقت تعلن حاويتها من كومبوننت واحد (8 ديسمبر 2026)', () => {
  const vc = readFileSync(new NodeURL('../ui/ViewContainer.tsx', import.meta.url), 'utf8');
  expect(vc).toMatch(/export function ScreenContainer/);
  expect(vc).toMatch(/data-density=\{list \? 'list' : undefined\}/);
  for (const f of ['../../modules/reports/ui/Reports.tsx', '../../modules/core/ui/Settings.tsx', '../../modules/permissions/ui/Permissions.tsx']) {
    const src = readFileSync(new NodeURL(f, import.meta.url), 'utf8');
    expect(src).toContain('ScreenContainer');
    expect(src).not.toMatch(/<(section|div)[^>]*className="[a-z-]*-screen"/);
  }
});
it('الكونترول المخفي في FileField صفر مساحة (عيب 8 ديسمبر: فراغ أبيض فوق زرار «اختيار ملف»)', () => {
  const ff = rule(styles, '.file-field-input');
  expect(ff).not.toBeNull();
  expect(ff).toMatch(/position: absolute/);
  expect(ff).toMatch(/width: 1px/);
  expect(ff).toMatch(/max-width: 1px/);
  expect(ff).toMatch(/height: 1px/);
  expect(ff).toMatch(/min-height: 0/);
  expect(ff).toMatch(/opacity: 0/);
  expect(rule(styles, '.file-field')).toMatch(/position: relative/);
});
