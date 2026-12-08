/// <reference types="vite/client" />
// قرار الأب 7 ديسمبر 2026 (خيار أ): «الدور» عمود مثبّت على حافة الجدول و«إجراءات» متزحزح لجوّه بعرض ثابت،
// والاتنين ظاهرين ورا بعض. الآلية عامة: كلاس واحد (.lv-sticky-end) وإزاحة من --lv-sticky-offset.
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { expect, it } from 'vitest';

const list = readFileSync(new NodeURL('../list/list.css', import.meta.url), 'utf8');
const users = readFileSync(new NodeURL('../../modules/core/ui/Users.tsx', import.meta.url), 'utf8');
const rule = (selector: string) => {
  const i = list.indexOf(selector + ' {');
  expect(i, selector).toBeGreaterThan(-1);
  return list.slice(i, list.indexOf('}', i) + 1);
};

it('آلية التثبيت عامة: كلاس واحد وإزاحة من متغير، مش استثناء لشاشة', () => {
  const body = rule('.lv-table .lv-sticky-end');
  expect(body).toMatch(/position:\s*sticky/);
  expect(body).toMatch(/inset-inline-end:\s*var\(--lv-sticky-offset, 0\)/);
  expect(body).toMatch(/background:\s*var\(--surface\)/);
  expect(rule('.lv-table thead th.lv-sticky-end')).toMatch(/z-index:\s*5/);
});

it('«إجراءات» عرضه ثابت من نفس المتغير اللي بيحدد إزاحة «الدور»', () => {
  expect(list).toMatch(/\.users-table \{ --lv-actions-w: 8rem; \}/);
  const actions = rule('.users-table .cell-actions');
  expect(actions).toMatch(/width:\s*var\(--lv-actions-w\)/);
  expect(actions).toMatch(/white-space:\s*normal/);
  expect(rule('.users-table .lv-sticky-end')).toMatch(/--lv-sticky-offset:\s*var\(--lv-actions-w\)/);
});

it('عمود «الدور» هو المثبّت، وعمود «إجراءات» لسه على الحافة عند 0', () => {
  expect(users).toMatch(/\{key:'role',label:'الدور',headerClassName:'lv-sticky-end',cellClassName:'lv-sticky-end'/);
  expect(users).toMatch(/\{key:'actions',label:'إجراءات',width:'var\(--lv-actions-w\)'/);
  // عمود الإجراءات لسه على حافته الأصلية في styles.css
  const styles = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8');
  expect(styles).toMatch(/td\.cell-actions, th\.cell-actions \{ position: sticky; left: 0/);
});

it('على الموبايل (٦٤٠ ونازل) «إجراءات» بس مثبّت و«الدور» تثبيته بيتلغي', () => {
  const i = list.indexOf('@media (max-width: 640px) { .users-table .lv-sticky-end { position: static; box-shadow: none; } }');
  expect(i).toBeGreaterThan(-1);
  // عمود الإجراءات لسه مثبّت على الموبايل (القاعدة العامة في styles.css مش جوه بلوك الموبايل ده)
  const styles = readFileSync(new NodeURL('../styles.css', import.meta.url), 'utf8');
  expect(styles).toMatch(/td\.cell-actions, th\.cell-actions \{ position: sticky; left: 0/);
  expect(list).not.toMatch(/@media \(max-width: 640px\)[^}]*\.cell-actions \{ position: static/);
});

it('في كروت الموبايل التثبيت بيتلغي', () => {
  const i = list.indexOf('.mobile-cards .lv-sticky-end { position: static; box-shadow: none; }');
  expect(i).toBeGreaterThan(-1);
  expect(list.lastIndexOf('@media (max-width: 640px)', i)).toBeGreaterThan(-1);
});
