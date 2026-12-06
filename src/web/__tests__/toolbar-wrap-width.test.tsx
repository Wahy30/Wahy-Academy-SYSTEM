// عيب QA 6 ديسمبر 2026 على البناء c9ee080b (390، حساب qa_owner): شريط أدوات «فواتير الأسر».
// القياس: .wahy-odoo-actions-wrap عرضه 217.81px جوه .wahy-odoo-action-slot عرضه 353px، والصف جواه 388px
// (clientWidth 218 / scrollWidth 388)، فآخر زرار «تحديث القائمة» بيقع على x=-13. مفيش تداخل بين الأزرار —
// العيب إن الحاوية نفسها أضيق من المساحة المتاحة.
// قرار الأب 6 ديسمبر: الحاوية تاخد عرض السلوت كامل، والأزرار تتزحلق جوه .wahy-odoo-actions بتمرير أفقي واضح —
// مش إعادة بناء للأزرار. التست بيحرس القاعدة مش اللقطة.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';

const panel = readFileSync(new NodeURL('../control-panel.css', import.meta.url), 'utf8');
const rule = (selector: string) => {
  const i = panel.indexOf(selector + ' {');
  return i < 0 ? null : panel.slice(i, panel.indexOf('}', i) + 1);
};

it('حاوية أزرار شريط التحكم بتاخد عرض السلوت كامل، مش عرض المحتوى', () => {
  const wrap = rule('.wahy-odoo-panel .wahy-odoo-actions-wrap');
  expect(wrap).not.toBeNull();
  expect(wrap).toMatch(/inline-size:\s*100%/);
  expect(wrap).toMatch(/flex:\s*1 1 auto/);
  expect(wrap).toMatch(/min-width:\s*0/);
  // الحاوية بتفضل هي المرجع للفيد، مفيش هروب من التخطيط بـfixed
  expect(wrap).toMatch(/position:\s*relative/);
  expect(wrap).not.toMatch(/position:\s*fixed/);
});

it('التمرير الأفقي نفسه لسه على .wahy-odoo-actions (مش على الحاوية) وبيبان', () => {
  const i = panel.indexOf('@media (max-width: 900px)');
  expect(i).toBeGreaterThan(-1);
  const block = panel.slice(i);
  const actions = block.slice(block.indexOf('.wahy-odoo-panel .wahy-odoo-actions {'));
  const body = actions.slice(0, actions.indexOf('}') + 1);
  expect(body).toMatch(/overflow-x:\s*auto/);
  expect(body).toMatch(/max-width:\s*100%/);
  expect(body).toMatch(/min-width:\s*0/);
  expect(body).not.toMatch(/overflow-x:\s*hidden/);
  expect(block).toMatch(/\.wahy-odoo-actions > \* \{ flex: 0 0 auto/);
});
