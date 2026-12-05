// بنود شاشة الفاتورة (1، 2، 5، 6) كلها ليها قواعد CSS خاصة — التست ده بيحرس وجودها وحدودها،
// عشان أي تعديل في الملف مايشيلش قاعدة بالغلط من غير ما حد ياخد باله.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';

const css = readFileSync(new NodeURL('../../modules/billing/ui/billing.css', import.meta.url), 'utf8');
const rule = (selector: string) => {
  const i = css.indexOf(selector + ' {');
  if (i < 0) return null;
  return css.slice(i, css.indexOf('}', i) + 1);
};

it('شريط الحالة: قواعد الحالة النشطة والصف الواحد على الموبايل', () => {
  expect(rule('.invoice-statusbar')).not.toBeNull();
  expect(rule('.inv-states')).not.toBeNull();
  expect(rule('.inv-state.active')).toMatch(/background|color/);
  expect(rule('.inv-state-actions')).not.toBeNull();
  const mobile = css.slice(css.indexOf('@media (max-width: 475px)'));
  expect(mobile).toContain('.invoice-statusbar');
  expect(mobile).toContain('.inv-state-actions');
  expect(mobile).toMatch(/overflow-x:\s*auto/);
  expect(mobile).toMatch(/flex-wrap:\s*nowrap/);
  // عيب QA 5 ديسمبر (390): ممنوع أي زرار ينضغط والنص يطلع بره — الشريط هو اللي بيتحرك.
  expect(mobile).toMatch(/flex:\s*0 0 auto/);
  expect(mobile).toMatch(/white-space:\s*nowrap/);
});

it('الرقم الباهت: شفاف، مش قابل للتحديد، وبيزيد وضوحه لو الجهاز طلب تباين أعلى', () => {
  const ghost = rule('.invoice-ghost-ref');
  expect(ghost).toMatch(/opacity:\s*\.\d+/);
  expect(ghost).toMatch(/pointer-events:\s*none/);
  expect(ghost).toMatch(/user-select:\s*none/);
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
