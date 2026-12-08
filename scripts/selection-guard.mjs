#!/usr/bin/env node
// حارس «الشكل المختار» — سكربت ساكن (٨ ديسمبر ٢٠٢٦).
// القاعدة (قرار المنسق ٨ ديسمبر): أي عنصر بياخد شكل «مختار» لازم يعلن حالته للقارئ الصوتي.
// يعني `wahy-selected` ممنوع تيجي لوحدها: لازم معاها aria-pressed (أو ariaPressed في ActionButton)،
// والكلاس نفسه معرّف مرة واحدة في styles.css — مش نسخة في كل ملف.
// السبب: الشكل لوحده مش بيقول للقارئ الصوتي إن العنصر مختار؛ aria-pressed هي اللي بتقول.
//
//   node scripts/selection-guard.mjs
//   node scripts/selection-guard.mjs --json
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const asJson = new Set(process.argv.slice(2)).has('--json');
const CLASS = 'wahy-selected';

function walk(dir, out = []) {
  for (const name of readdirSync(join(root, dir))) {
    if (name === 'node_modules' || name === '__tests__') continue;
    const rel = dir + '/' + name;
    if (statSync(join(root, rel)).isDirectory()) walk(rel, out);
    else if (/\.(tsx|ts)$/.test(name)) out.push(rel);
  }
  return out;
}

const failures = [];
let uses = 0;
for (const p of walk('src')) {
  const src = readFileSync(join(root, p), 'utf8');
  const lines = src.split('\n');
  lines.forEach((line, i) => {
    if (!line.includes(CLASS)) return;
    uses++;
    const hasPressed = /aria-pressed=|ariaPressed=/.test(line);
    if (!hasPressed) failures.push(`${p}:${i + 1} — ${CLASS} من غير aria-pressed/ariaPressed (الشكل مش بيعلن حالته للقارئ الصوتي)`);
  });
}

const css = readFileSync(join(root, 'src/web/styles.css'), 'utf8');
const defined = [...css.matchAll(new RegExp('\\.' + CLASS + '\\b', 'g'))].length;
if (defined === 0) failures.push(`.${CLASS} مش معرّف في src/web/styles.css — الشكل المختار مالوش مصدر`);
const otherCss = [];
(function scan(dir) {
  for (const name of readdirSync(join(root, dir))) {
    if (name === 'node_modules') continue;
    const rel = dir + '/' + name;
    if (statSync(join(root, rel)).isDirectory()) scan(rel);
    else if (name.endsWith('.css') && rel !== 'src/web/styles.css' && readFileSync(join(root, rel), 'utf8').includes('.' + CLASS)) otherCss.push(rel);
  }
})('src');
for (const p of otherCss) failures.push(`.${CLASS} معرّف كمان في ${p} — مكان واحد بس (styles.css)`);

if (asJson) console.log(JSON.stringify({ ok: failures.length === 0, uses, defined_in_styles_css: defined, failures }, null, 2));
else {
  console.log(`selection-guard: ${uses} استخدام لـ.${CLASS} · معرّف ${defined} مرة في styles.css${otherCss.length ? ' · نسخ برّه: ' + otherCss.join(', ') : ''}`);
  for (const f of failures) console.log(`✗ ${f}`);
}
process.exit(failures.length ? 1 : 0);
