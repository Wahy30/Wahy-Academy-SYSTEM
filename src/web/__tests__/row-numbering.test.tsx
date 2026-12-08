// قرار أحمد 8 ديسمبر 2026: مفيش عمود ترقيم «#» في أي جدول. الترقيم فضل على كروت الموبايل بس
// (بنود الفاتورة وكروت الليست)، لأن الرقم هناك هو رقم البند/البطاقة مش عمود في جدول.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';

const styles = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8');
const list = readFileSync(new NodeURL('../list/list.css', import.meta.url), 'utf8');
const billing = readFileSync(new NodeURL('../../modules/billing/ui/billing.css', import.meta.url), 'utf8');

it('مفيش pseudo-element بيرسم عمود ترقيم في أي جدول', () => {
  expect(styles).not.toMatch(/table > thead > tr::before/);
  expect(styles).not.toMatch(/table > tbody > tr::before/);
  expect(styles).not.toMatch(/table\.no-number/);
  // ومفيش حاجة بتطفي كاونتر عام تاني — لأن العام نفسه اتشال
  expect(list).not.toMatch(/table\.lv-table > (thead|tbody) > tr::before/);
});

it('كاونتر الصفوف فضل، لأن كروت الموبايل بتطبع «#n»', () => {
  expect(styles).toMatch(/table \{ counter-reset: row; \}/);
  expect(styles).toMatch(/table > tbody > tr \{ counter-increment: row; \}/);
  expect(billing).toMatch(/\.invoice-lines tbody tr::before \{[^}]*content: '#' counter\(row\)/);
  expect(list).toMatch(/tbody tr::before \{ display: block;[^}]*content: '#' counter\(row\)/);
});
