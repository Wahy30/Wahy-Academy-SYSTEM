#!/usr/bin/env node
// حارس ترقيم الصفوف — سكربت ساكن (٨ ديسمبر ٢٠٢٦).
// كان تست في src/web/__tests__/row-numbering.test.tsx، ومفيش workflow بيشغّل vitest.web.config.ts.
//
// القاعدة (قرار أحمد ٨ ديسمبر): مفيش عمود ترقيم «#» في أي جدول. الترقيم فضل على كروت الموبايل بس
// (بنود الفاتورة وكروت الليست)، لأن الرقم هناك هو رقم البند/البطاقة مش عمود في جدول.
//
//   node scripts/row-numbering-guard.mjs
//   node scripts/row-numbering-guard.mjs --json
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(join(root, p), 'utf8');
const styles = read('src/web/styles.css');
const list = read('src/web/list/list.css');
const billing = read('src/modules/billing/ui/billing.css');

const checks = [
  ['styles.css: مفيش عمود ترقيم في رأس الجدول', !/table > thead > tr::before/.test(styles)],
  ['styles.css: مفيش عمود ترقيم في جسم الجدول', !/table > tbody > tr::before/.test(styles)],
  ['styles.css: مفيش كلاس table.no-number', !/table\.no-number/.test(styles)],
  ['list.css: مفيش كاونتر على جدول الليست', !/table\.lv-table > (thead|tbody) > tr::before/.test(list)],
  ['styles.css: كاونتر الصفوف لسه معرّف', /table \{ counter-reset: row; \}/.test(styles)],
  ['styles.css: كاونتر الصفوف لسه بيتزوّد', /table > tbody > tr \{ counter-increment: row; \}/.test(styles)],
  ['billing.css: كروت بنود الفاتورة لسه بتطبع #', /\.invoice-lines tbody tr::before \{[^}]*content: '#' counter\(row\)/.test(billing)],
  ['list.css: كروت الموبايل لسه بتطبع #', /tbody tr::before \{ display: block;[^}]*content: '#' counter\(row\)/.test(list)],
];

const failed = checks.filter(([, ok]) => !ok).map(([name]) => name);

if (process.argv.includes('--json')) console.log(JSON.stringify({ checks: checks.length, failed }, null, 2));
else {
  console.log(`حارس ترقيم الصفوف — ${checks.length - failed.length}/${checks.length} قاعدة سليمة`);
  for (const f of failed) console.log(`   فشل: ${f}`);
}

if (failed.length) {
  console.error('\nفشل: قاعدة ترقيم صفوف اتكسرت. الترقيم على كروت الموبايل بس، ومفيش عمود «#» في أي جدول.');
  process.exit(1);
}
console.log('\nتمام: قواعد الترقيم زي ما هي.');
