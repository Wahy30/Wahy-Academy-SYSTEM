// عيب QA 6 ديسمبر 2026 على البناء c9ee080b: على 768 جدول فواتير الأسر 1155px جوه 684px، و4 أعمدة (قيمة الفاتورة،
// الاستحقاق، حالة السداد، المتبقي) بره الشاشة من غير أي إشارة إن فيه محتوى مخفي.
// قرار الأب 6 ديسمبر 2026: التمرير الأفقي هو الحل المعتمد — ممنوع إخفاء أي عمود فلوس في شاشة محاسبة، وممنوع تحويل
// الصفوف لكروت فوق 640 (شكلين لجدول واحد). المطلوب إن التمرير يبان: فيد حقيقي على الحافة + شريط رفيع ظاهر.
// التست بيحرس القاعدة نفسها مش لقطة شاشة.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';

const list = readFileSync(new NodeURL('../../modules/billing/ui/InvoiceList.tsx', import.meta.url), 'utf8');
const css = readFileSync(new NodeURL('../../modules/reports/ui/reports.css', import.meta.url), 'utf8');
const rule = (selector: string) => {
  const i = css.indexOf(selector + ' {');
  return i < 0 ? null : css.slice(i, css.indexOf('}', i) + 1);
};

it('قائمة الفواتير ملفوفة بحاوية بتقيس الـoverflow الفعلي قبل ما تعرض الفيد', () => {
  expect(list).toContain('className="billing-list-scroll"');
  expect(list).toMatch(/scrollWidth - box\.clientWidth > 1/);
  expect(list).toContain('data-testid="billing-list-fade"');
  // الفيد بيتقاس على .list-view نفسه — هو صندوق السحب (list.css:91)
  expect(list).toMatch(/querySelector<HTMLElement>\('\.list-view'\)/);
});

it('الفيد عنصر حقيقي على حافة الحاوية، مش mask-image، ومش بيمنع الكليك', () => {
  const fade = rule('.billing-list-fade');
  expect(fade).not.toBeNull();
  expect(fade).toMatch(/position:\s*absolute/);
  expect(fade).toMatch(/pointer-events:\s*none/);
  expect(fade).toMatch(/linear-gradient/);
  expect(css).not.toMatch(/mask-image\s*:/);
});

it('شريط التمرير الأفقي ظاهر ورفيع بلون مش شفاف (مش مخفي زي عيب 5 ديسمبر)', () => {
  const box = rule('.billing-list-scroll .list-view');
  expect(box).not.toBeNull();
  expect(box).toMatch(/scrollbar-width:\s*thin/);
  expect(box).toMatch(/scrollbar-color:\s*var\(--border-strong/);
  expect(box).not.toMatch(/scrollbar-width:\s*none/);
});

it('مفيش قاعدة بتخفي أعمدة الفواتير على أي عرض (الحل تمرير، مش إخفاء)', () => {
  expect(css).not.toMatch(/\.billing-screen[^{]*nth-child[^{]*\{\s*display:\s*none/);
  expect(css).not.toMatch(/\.billing-list-scroll[^{]*\{\s*display:\s*none/);
});
