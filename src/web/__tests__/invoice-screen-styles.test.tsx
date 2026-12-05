// بنود شاشة الفاتورة (1، 2، 5، 6) كلها ليها قواعد CSS خاصة — التست ده بيحرس وجودها وحدودها،
// عشان أي تعديل في الملف مايشيلش قاعدة بالغلط من غير ما حد ياخد باله.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';

const css = readFileSync(new NodeURL('../../modules/billing/ui/billing.css', import.meta.url), 'utf8');
const statusCss = readFileSync(new NodeURL('../form/statusbar.css', import.meta.url), 'utf8');
const rule = (selector: string, source = css) => {
  const i = source.indexOf(selector + ' {');
  if (i < 0) return null;
  return source.slice(i, source.indexOf('}', i) + 1);
};

it('شريط الحالة: قواعد الحالة النشطة، وإجراءات الموبايل في شيت واحد مش سطر بيتحرك', () => {
  expect(rule('.wahy-form-statusbar', statusCss)).not.toBeNull();
  expect(rule('.wahy-form-states', statusCss)).not.toBeNull();
  expect(rule('.wahy-form-state.active', statusCss)).toMatch(/background|color/);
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
  expect(mobile).toMatch(/\.wahy-form-state-actions\s*>\s*\*\s*\{[^}]*min-height:\s*44px/);
  expect(mobile).toMatch(/white-space:\s*nowrap/);
});

it('الرقم الباهت: خلفية الكارت مش ورا العنوان، شفاف، ومش قابل للتحديد', () => {
  const ghost = rule('.invoice-ghost-ref');
  expect(ghost).toMatch(/opacity:\s*\.\d+/);
  expect(ghost).toMatch(/pointer-events:\s*none/);
  expect(ghost).toMatch(/user-select:\s*none/);
  // عيب QA الموبايل 5 ديسمبر: العلامة المائية كانت بتراكب عنوان الفاتورة. بقت ملزوقة في ركن الكارت
  // (inset-inline-end + bottom) ومش مربوطة بـ top زي الأول.
  expect(ghost).toMatch(/inset-inline-end:/);
  expect(ghost).toMatch(/bottom:/);
  expect(ghost).not.toMatch(/top:\s*-/);
  expect(rule('.invoice-main-col')).toMatch(/position:\s*relative/);
  expect(css).toContain('prefers-contrast:more');
});

it('الطباعة: ورقة A4، ومنطقة الطباعة هي الظاهر الوحيد وقت الطباعة', () => {
  const print = css.slice(css.indexOf('@media print'));
  expect(print).toContain('@page');
  expect(print).toContain('size:A4');
  expect(print).toMatch(/body \* \{ visibility:hidden/);
  expect(print).toMatch(/\.invoice-print-area img \{ visibility:visible/);
  expect(rule('.invoice-print-area')).toMatch(/display:none/);
});

it('الشروط والأحكام: بلوك مقروء وبيحافظ على سطور النص', () => {
  expect(rule('.invoice-terms')).not.toBeNull();
  expect(rule('.invoice-terms-text')).toMatch(/white-space:pre-wrap/);
});
