// عيب QA 6 ديسمبر 2026 على البناء c9ee080b (390): اسم القسم في شريط المسار بيتقص.
// القياس: .cp-crumb clientWidth 75 / scrollWidth 87 (النص محتاج 87px) جوه .cp-crumbs عرضه 166px،
// بسبب سقف max-width: 45% على البند. الترويسة نفسها (.shell-section-name) مش مقصوصة (204 = 204) —
// العيب في المسار مش في الترويسة.
// القرار: البند ياخد العرض اللي محتاجه (سقف 100%)، والنقاط تفضل ملاذ أخير لاسم أطول من السطر كله.
// قرار أحمد 5 ديسمبر (مستوى المسار يفضل ظاهر على الموبايل) زي ما هو.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';

const panel = readFileSync(new NodeURL('../control-panel.css', import.meta.url), 'utf8');
const narrow = (() => {
  const i = panel.indexOf('@media (max-width: 900px)');
  return i < 0 ? '' : panel.slice(i);
})();

it('بند المسار على الموبايل مش مسقوف بـ45% فاسم القسم مايتقصش', () => {
  const at = narrow.indexOf('.cp-crumbs .cp-crumb { min-height: 20px');
  expect(at).toBeGreaterThan(-1);
  const body = narrow.slice(at, narrow.indexOf('}', at) + 1);
  expect(body).not.toMatch(/max-width:\s*45%/);
  expect(body).toMatch(/max-width:\s*100%/);
  // النقاط لسه موجودة كملاذ أخير لاسم أطول من السطر
  expect(body).toMatch(/text-overflow:\s*ellipsis/);
  expect(body).toMatch(/overflow:\s*hidden/);
});

it('مستوى المسار لسه ظاهر على الموبايل (قرار 5 ديسمبر) — الفواصل ما اتشالتش', () => {
  expect(narrow).toMatch(/\.cp-crumbs \.cp-crumb, \.cp-crumbs \.cp-sep \{ display: inline/);
});
