// بنود شاشة الفاتورة (1، 2، 5، 6) كلها ليها قواعد CSS خاصة — التست ده بيحرس وجودها وحدودها،
// عشان أي تعديل في الملف مايشيلش قاعدة بالغلط من غير ما حد ياخد باله.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';

const css = readFileSync(new NodeURL('../../modules/billing/ui/billing.css', import.meta.url), 'utf8');
const statusCss = readFileSync(new NodeURL('../form/statusbar.css', import.meta.url), 'utf8');
const indicatorCss = readFileSync(new NodeURL('../ui/status-bar/status-bar.css', import.meta.url), 'utf8');
const stylesCss = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8');
const rule = (selector: string, source = css) => {
  const i = source.indexOf(selector + ' {');
  if (i < 0) return null;
  return source.slice(i, source.indexOf('}', i) + 1);
};

it('شريط الحالة: قواعد الحالة النشطة، وإجراءات الموبايل في شيت واحد مش سطر بيتحرك', () => {
  expect(rule('.wahy-form-statusbar', statusCss)).not.toBeNull();
  expect(rule('.wahy-form-states', indicatorCss)).not.toBeNull();
  expect(rule('.wahy-form-state.active', indicatorCss)).toMatch(/background|color/);
  expect(rule('.wahy-form-state-actions', statusCss)).not.toBeNull();
  // زرار «إجراءات» مخفي على الديسكتوب وظاهر على الموبايل بس.
  expect(rule('.wahy-form-actions-toggle', statusCss)).toMatch(/display:\s*none/);
  const mobile = statusCss.slice(statusCss.indexOf('@media (max-width: 475px)'));
  expect(mobile).toContain('.wahy-form-statusbar');
  expect(mobile).toContain('.wahy-form-state-actions');
  expect(mobile).toContain('.wahy-form-actions-toggle');
  // عيب QA الموبايل 5 ديسمبر: 7 أزرار بره الشاشة (1163px جوه 329px). الحل شيت من تحت،
  // ومفيش تمرير أفقي ولا أزرار بتنضغط.
  expect(mobile).not.toMatch(/overflow-x:\s*auto/);
  expect(mobile).toMatch(/\[data-actions="open"\]\s*\.wahy-form-state-actions\s*\{[^}]*position:\s*fixed/);
  expect(mobile).toMatch(/\[data-actions="open"\]\s*\.wahy-form-state-actions\s*\{[^}]*bottom:\s*0/);
  expect(mobile).toMatch(/\[data-actions="open"\]\s*\.wahy-form-state-actions\s*\{[^}]*max-height:\s*70vh/);
  // ٩ ديسمبر ٢٠٢٦: الارتفاع بقى من التوكن مش رقم مكتوب — والتوكن نفسه لازم يبقى معرّف في :root،
  // فلو حد شاله التست بيحمرّ بدل ما يعدّي على قاعدة بتقرا قيمة مش موجودة.
  expect(mobile).toMatch(/\.wahy-form-state-actions\s*>\s*\*\s*\{[^}]*min-height:\s*var\(--control-min-h\)/);
  expect(stylesCss).toMatch(/:root\s*\{[^}]*--control-min-h:\s*30px/);
  expect(stylesCss).toMatch(/:root\s*\{\s*--control-min-h:\s*44px/);
  expect(mobile).toMatch(/white-space:\s*nowrap/);
});

it('العلامة المائية لا تُركّب في فورم الفاتورة أو في المكونات المركزية', () => {
  const source = readFileSync(new NodeURL('../../modules/billing/ui/invoice/InvoicePageScreen.tsx', import.meta.url), 'utf8');
  const layout = readFileSync(new NodeURL('../form/FormViewLayout.tsx', import.meta.url), 'utf8');
  const formCss = readFileSync(new NodeURL('../form/form.css', import.meta.url), 'utf8');
  expect(source).not.toContain('invoice-ghost-ref');
  expect(layout).not.toContain('invoice-ghost-ref');expect(formCss).not.toContain('invoice-ghost-ref');
  expect(source).toContain('فاتورة {ref0 ? <bdi dir="ltr">{ref0}</bdi> : noInvoiceReference}');
});

it('الطباعة: ورقة A4، ومنطقة الطباعة هي الظاهر الوحيد وقت الطباعة', () => {
  const print = css.slice(css.indexOf('@media print'));
  expect(print).toContain('@page');
  expect(print).toContain('size:A4');
  // عيب 6 ديسمبر: مفيش position:fixed ولا visibility:hidden (كانوا بيقصّوا الصورة ويكرروها). باقي الصفحة display:none، وكل جزء صفحة لوحده.
  expect(print).toMatch(/body > :not\(\.invoice-print-area\) \{ display:none !important/);
  expect(print).not.toMatch(/position:fixed/);
  expect(print).not.toMatch(/visibility:hidden/);
  expect(print).toMatch(/\.invoice-print-page \{ width:210mm; height:296mm; overflow:hidden; break-after:page/);
  expect(print).toMatch(/\.invoice-print-page:last-child \{ break-after:auto/);
  expect(print).toMatch(/\.invoice-print-page \+ \.invoice-print-page \{ box-sizing:border-box; padding-top:8mm/);
  expect(rule('.invoice-print-area')).toMatch(/display:none/);
});

it('الشروط والأحكام: بلوك مقروء وبيحافظ على سطور النص', () => {
  expect(rule('.invoice-terms')).not.toBeNull();
  expect(rule('.invoice-terms-text')).toMatch(/white-space:pre-wrap/);
});

it('B-01: بنود الفاتورة مالهاش caption (التبويب هو العنوان)، وكارت البند على الموبايل بيبدأ برقمه «#1»', () => {
  const source = readFileSync(new NodeURL('../../modules/billing/ui/invoice/InvoicePageScreen.tsx', import.meta.url), 'utf8');
  expect(source).not.toContain('<caption>');
  const mobile = css.slice(css.indexOf('@media (max-width: 640px) {\n  .invoice-lines thead'));
  expect(rule('  .invoice-lines tbody tr::before', mobile)).toMatch(/content: '#' counter\(row\)/);
});

// The header composes the status field; it must not fork the widget's state markup or styles.
it('status indicator styling and rendering have a single owner', () => {
  const source = readFileSync(new NodeURL('../form/FormStatusbar.tsx', import.meta.url), 'utf8');
  expect(source).toContain('<StatusBar mode="progress"');
  expect(source).not.toContain('className="wahy-form-states"');
  expect(statusCss).not.toMatch(/\.wahy-form-states?(?=[\s.:\[])/);
  expect(rule('.wahy-form-states', indicatorCss)).not.toBeNull();
  expect(indicatorCss).toContain('.wahy-form-state.active[data-tone=success]');
});
