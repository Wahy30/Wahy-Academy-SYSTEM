#!/usr/bin/env node
// تقرير طبقات الترتيب (z-index) — دفعة توحيد الكومبوننتس (٩ ديسمبر ٢٠٢٦).
//
// قرار أحمد: «وحد جميع الكمبوننتس على مستوى السيستم كله». سلم الطبقات معرّف مرة واحدة في
// src/web/styles.css (--z-*), وكل ملف بياخد مكانه من الاسم مش من رقم.
//
//   node scripts/z-index-report.mjs           // الأرقام الخام اللي لسه في الملفات + الأسماء المستخدمة
//   node scripts/z-index-report.mjs --strict  // يفشل لو فيه رقم خام بره tokens.css (لما الحزمة تكتمل)
//
// مش بوابة في deploy-gate عن قصد: الأرقام الخام اللي باقية في ملفات موديولات (billing/reports/permissions/
// assistant) مش ملكية الحزمة دي، والسقف بينزل مع كل حزمة بتاعة صاحبها. التقرير ده بيقول لمين.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const strict = process.argv.includes('--strict');

function walk(dir, out = []) {
  for (const name of readdirSync(join(root, dir))) {
    if (name === 'node_modules') continue;
    const rel = join(dir, name);
    if (statSync(join(root, rel)).isDirectory()) walk(rel, out);
    else if (name.endsWith('.css')) out.push(rel);
  }
  return out;
}

const files = walk('src').sort();
const scale = new Map();       // --z-name -> value
const used = new Map();        // --z-name -> [{file,line}]
const raw = [];                // {file,line,value}

for (const file of files) {
  const rel = relative(root, file).split('\\').join('/');
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((text, i) => {
    const line = i + 1;
    for (const m of text.matchAll(/(--z-[a-z-]+)\s*:\s*(-?\d+)/g)) scale.set(m[1], Number(m[2]));
    for (const m of text.matchAll(/z-index\s*:\s*var\((--z-[a-z-]+)/g)) {
      if (!used.has(m[1])) used.set(m[1], []);
      used.get(m[1]).push({ file: rel, line });
    }
    // رقم خام: `z-index: 40` أو `z-index:40` — الـvar مستثنى.
    const rawMatch = /z-index\s*:\s*(-?\d+)/.exec(text);
    if (rawMatch && rel !== 'src/web/styles.css') raw.push({ file: rel, line, value: Number(rawMatch[1]) });
  });
}

const byFile = new Map();
for (const r of raw) {
  if (!byFile.has(r.file)) byFile.set(r.file, []);
  byFile.get(r.file).push(r);
}

console.log(`سلم الطبقات في src/web/styles.css: ${scale.size} بند`);
for (const [name, value] of [...scale.entries()].sort((a, b) => a[1] - b[1])) {
  console.log(`  ${String(value).padStart(3)}  ${name}  (${used.get(name)?.length ?? 0} استخدام)`);
}

const orphan = [...used.keys()].filter((n) => !scale.has(n));
if (orphan.length) console.log(`أسماء مستخدمة ومش معرّفة في السلم: ${orphan.join(', ')}`);

if (!raw.length) {
  console.log('تمام: مفيش رقم z-index خام بره السلم.');
  process.exit(0);
}
console.log(`\nأرقام خام بره السلم: ${raw.length} في ${byFile.size} ملف`);
for (const [file, rows] of [...byFile.entries()].sort()) {
  console.log(`  ${file}: ${rows.map((r) => `${r.line}(${r.value})`).join(' ')}`);
}
process.exit(strict ? 1 : 0);
